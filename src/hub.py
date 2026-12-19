"""Hub - one small Durable Object that holds the website <-> bot queue.

Why: Workers KV is eventually consistent (a write made in one city can take up to a minute to show in another), so a change saved on the
website could sit unseen for a long time before the bot's next poll reached the same copy. A Durable Object is one single, strongly
consistent place, so the bot sees a new change the moment it is saved, and a "wait" call lets the bot hear about it instantly
instead of asking again and again.

Hot keys (the queue, results, live server snapshots) live here; everything else stays in KV. The Worker falls back to KV by itself if the
binding is missing, so deploying this can never take the site down.
"""
import asyncio
import json
import time

from workers import DurableObject, Response


def _j(data, status=200):
    return Response(json.dumps(data, separators=(",", ":")), status=status, headers={"Content-Type": "application/json"})


class Hub(DurableObject):
    def __init__(self, ctx, env):
        super().__init__(ctx, env)
        self.ctx = ctx
        self.env = env
        self.waiters = []          # futures waiting for the next change
        self.use = {}              # requests handled today by kind, kept in memory and saved to storage now and then
        self.use_day = ""
        self.use_saved = 0

    # --- storage helpers (SQLite-backed Durable Object key/value) -------------------------------------------
    def _get(self, key):
        raw = self.ctx.storage.kv.get(key)
        if raw is None:
            return None
        try:
            rec = json.loads(str(raw))
        except ValueError:
            return None
        exp = rec.get("e")
        if exp and exp < time.time():
            self.ctx.storage.kv.delete(key)
            return None
        return rec

    def _put(self, key, value, ttl=None):
        rec = {"v": value}
        if ttl:
            rec["e"] = int(time.time()) + int(ttl)
        self.ctx.storage.kv.put(key, json.dumps(rec, separators=(",", ":")))

    def _version(self):
        raw = self.ctx.storage.kv.get("_ver")
        try:
            return int(raw) if raw is not None else 0
        except (TypeError, ValueError):
            return 0

    def _bump(self):
        ver = self._version() + 1
        self.ctx.storage.kv.put("_ver", ver)
        waiting, self.waiters = self.waiters, []
        for fut in waiting:
            if not fut.done():
                fut.set_result(ver)
        return ver

    # --- usage counter: Durable Object requests per day (the free plan allows 100,000 a day) ---------------------
    def _count(self, op):
        day = time.strftime("%Y-%m-%d", time.gmtime())
        if day != self.use_day:
            if self.use_day:
                self._flush()
            raw = self.ctx.storage.kv.get("_use:" + day)
            try:
                self.use = json.loads(str(raw)) if raw else {}
            except ValueError:
                self.use = {}
            self.use_day = day
        self.use[str(op)] = self.use.get(str(op), 0) + 1
        if time.time() - self.use_saved > 60:
            self._flush()

    def _flush(self):
        if self.use_day:
            self.ctx.storage.kv.put("_use:" + self.use_day, json.dumps(self.use))
            self.use_saved = time.time()

    def _history(self):
        out = []
        for i in range(1, 8):
            d = time.strftime("%Y-%m-%d", time.gmtime(time.time() - i * 86400))
            raw = self.ctx.storage.kv.get("_use:" + d)
            try:
                out.append([d, sum(json.loads(str(raw)).values()) if raw else 0])
            except ValueError:
                out.append([d, 0])
        return out

    # --- one endpoint: POST {op, key, value, ttl, since, timeout} -------------------------------------------
    async def fetch(self, request):
        try:
            msg = json.loads(await request.text())
        except ValueError:
            return _j({"ok": False}, status=400)
        op = msg.get("op")
        key = str(msg.get("key") or "")
        self._count(op)
        if op == "usage":
            self._flush()
            return _j({"ok": True, "day": self.use_day, "use": self.use, "history": self._history()})
        if op == "get":
            rec = self._get(key)
            return _j({"ok": True, "found": rec is not None, "value": rec["v"] if rec else None, "ver": self._version()})
        if op == "put":
            self._put(key, msg.get("value"), msg.get("ttl"))
            ver = self._bump() if key in ("q:all", "xpq", "rbx:ev", "adv:gq") else self._version()
            return _j({"ok": True, "ver": ver})
        if op == "putnx":
            # put only if the key is free. The Durable Object runs one request at a time, so two claims can never both win.
            cur = self._get(key)
            if cur is not None and cur.get("v") is not None:       # a deleted key is stored as a blank note; that counts as free
                return _j({"ok": True, "created": False})
            self._put(key, msg.get("value"), msg.get("ttl"))
            return _j({"ok": True, "created": True})
        if op == "delete":
            self.ctx.storage.kv.delete(key)
            return _j({"ok": True})
        if op == "wait":
            since = int(msg.get("since") or 0)
            timeout = max(0.0, min(float(msg.get("timeout") or 0), 25.0))
            if self._version() == since and timeout:
                fut = asyncio.get_event_loop().create_future()
                self.waiters.append(fut)
                try:
                    await asyncio.wait_for(fut, timeout)
                except asyncio.TimeoutError:
                    pass
                finally:
                    if fut in self.waiters:
                        self.waiters.remove(fut)
            return _j({"ok": True, "ver": self._version()})
        return _j({"ok": False}, status=400)
