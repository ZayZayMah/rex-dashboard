"""
Free AI providers for Rex, tried in order before Cloudflare Workers AI.

Every provider here has a free tier with its own daily/monthly limit. Rex asks them one at a time. When a provider says
"limit reached" (HTTP 429) or its key is wrong, we remember WHEN it will work again and skip it instantly until then, so nobody waits
for an error we already know about. The memory lives in the Hub (the "ai:" prefix), so the Discord bot, the website chat and the
automod all share it. Keys are Worker secrets, never code. A provider with no key is simply skipped.

To add another provider later, add one line to PROVIDERS (any OpenAI-compatible chat API works).
Pure helpers (no Worker imports) are at the top so they can be tested on their own.
"""
import json
import re
import time

# id, secret name, chat endpoint, default model, extra request fields.
# Groq limits are per MODEL, so each model below has its own allowance and its own cooldown.
PROVIDERS = [
    {"id": "groq-gpt-oss-120b", "key": "GROQ_API_KEY", "url": "https://api.groq.com/openai/v1/chat/completions",
     "model": "openai/gpt-oss-120b", "extra": {"reasoning_effort": "low"}, "pad": 700},
    {"id": "groq-qwen", "key": "GROQ_API_KEY", "url": "https://api.groq.com/openai/v1/chat/completions",
     "model": "qwen/qwen3.8-27b", "extra": {}, "pad": 700},
    {"id": "groq-gpt-oss-20b", "key": "GROQ_API_KEY", "url": "https://api.groq.com/openai/v1/chat/completions",
     "model": "openai/gpt-oss-20b", "extra": {"reasoning_effort": "low"}, "pad": 700},
    # Our own model on a free Oracle server (Ollama's OpenAI-compatible API). Slow, so it is tried after the fast ones and given longer.
    # Needs the Worker secrets SELF_AI_URL (https://.../v1/chat/completions) and SELF_AI_KEY; SELF_AI_MODEL is optional.
    {"id": "self-hosted", "key": "SELF_AI_KEY", "url_env": "SELF_AI_URL", "model": "qwen2.5:3b", "model_env": "SELF_AI_MODEL", "extra": {}, "pad": 0, "timeout": 28000},
]
TIMEOUT_MS = 9000
STORE_FACTORY = None            # worker.py sets this to a function(env) -> Store


def day_key(ts=None):
    return time.strftime("%Y-%m-%d", time.gmtime(ts or time.time()))


def secs_to_midnight(ts=None):
    t = ts or time.time()
    return int(86400 - (t % 86400)) + 5


def parse_wait(value):
    """'7s', '1m30s', '2m59.56s', '120' or '1h2m' -> seconds (float) or None."""
    if value is None:
        return None
    s = str(value).strip().lower()
    if not s:
        return None
    if re.fullmatch(r"\d+(\.\d+)?", s):
        return float(s)
    total, found = 0.0, False
    for num, unit in re.findall(r"(\d+(?:\.\d+)?)\s*(ms|h|m|s)", s):
        found = True
        n = float(num)
        total += n * {"h": 3600, "m": 60, "s": 1, "ms": 0.001}[unit]
    return total if found else None


def cooldown_for(status, headers, body, now=None):
    """Decide how long to leave a provider alone after a failed call. Returns (seconds, reason)."""
    now = now or time.time()
    h = {str(k).lower(): v for k, v in (headers or {}).items()}
    text = str(body or "").lower()
    if status in (401, 403):
        return 3600, "key_rejected"
    if status == 402:
        return secs_to_midnight(now), "no_credit"
    if status == 429 or "rate limit" in text or "quota" in text:
        wait = parse_wait(h.get("retry-after"))
        if wait is None:
            for name in ("x-ratelimit-reset-tokens", "x-ratelimit-reset-requests"):
                w = parse_wait(h.get(name))
                if w:
                    wait = w if wait is None else max(wait, w)
        daily = bool(re.search(r"per day|daily|\btpd\b|\brpd\b|per month|monthly", text))
        if wait is None:
            wait = secs_to_midnight(now) if daily else 60
        if daily and wait < 600:
            wait = secs_to_midnight(now)
        return int(min(max(wait, 5), 86400 + 3600)) + 1, ("daily_limit" if wait >= 600 else "busy")
    if status == 413:
        return 5, "too_big"
    if status >= 500 or status == 0:
        return 30, "provider_down"
    return 20, "error"


def pick(text):
    """Pull the answer out of an OpenAI-style chat reply."""
    try:
        d = json.loads(text) if isinstance(text, str) else text
        msg = (d.get("choices") or [{}])[0].get("message") or {}
        out = msg.get("content")
        if isinstance(out, list):
            out = "".join(str(p.get("text", "")) if isinstance(p, dict) else str(p) for p in out)
        usage = d.get("usage") or {}
        return (str(out or "").strip(), int(usage.get("prompt_tokens") or 0), int(usage.get("completion_tokens") or 0))
    except Exception:
        return "", 0, 0


def build_body(p, msgs, max_tokens, temperature, json_mode):
    body = {"model": p["model"], "messages": msgs, "max_tokens": int(max_tokens) + int(p.get("pad", 0)), "temperature": temperature}
    body.update(p.get("extra") or {})
    if json_mode:
        body["response_format"] = {"type": "json_object"}
    return body


# =========================================================== Worker-facing part
def _secret(env, name):
    v = getattr(env, name, None)
    v = str(v).strip() if v is not None else ""
    return v if v and v != "undefined" else ""


def _key(env, p):
    if p.get("url_env") and not _secret(env, p["url_env"]):
        return ""                      # a self-hosted provider needs its address as well as its key
    return _secret(env, p["key"])


def _url(env, p):
    return _secret(env, p["url_env"]) if p.get("url_env") else p["url"]


def _model(env, p):
    return (_secret(env, p["model_env"]) if p.get("model_env") else "") or p["model"]


def _store(env):
    return STORE_FACTORY(env) if STORE_FACTORY else None


async def _http(url, key, body, timeout=None):
    """POST JSON. Returns (status, headers_dict, text). status 0 = network failure or timeout."""
    from js import AbortSignal, Object, fetch
    from pyodide.ffi import to_js
    init = {"method": "POST", "headers": {"Authorization": "Bearer " + key, "Content-Type": "application/json"},
            "body": json.dumps(body), "signal": AbortSignal.timeout(timeout or TIMEOUT_MS)}
    try:
        r = await fetch(url, to_js(init, dict_converter=Object.fromEntries))
        hd = {}
        for name in ("retry-after", "x-ratelimit-reset-tokens", "x-ratelimit-reset-requests"):
            v = r.headers.get(name)
            if v:
                hd[name] = str(v)
        return int(r.status), hd, await r.text()
    except Exception as e:
        return 0, {}, str(e)[:200]


async def chat(env, msgs, max_tokens=450, temperature=0.6, json_mode=False, http=None, now=None, store=None):
    """Try each free provider that has a key and is not cooling down. Returns a dict (text, id, model, tin, tout) or None.
    `http` and `store` can be swapped for tests."""
    http = http or _http
    store = store or _store(env)
    now = now or time.time()
    today = day_key(now)
    last = ""
    for p in PROVIDERS:
        key = _key(env, p)
        if not key:
            continue
        sk = "ai:prov:" + p["id"]
        st = (await store.get(sk) if store else None) or {}
        if float(st.get("until", 0)) > now:
            continue
        pm = dict(p, model=_model(env, p))
        status, hd, text = await http(_url(env, p), key, build_body(pm, msgs, max_tokens, temperature, json_mode), **({"timeout": p["timeout"]} if p.get("timeout") else {}))
        st = dict(st)
        if st.get("day") != today:
            st["day"], st["ok"] = today, 0
        if status == 200:
            out, tin, tout = pick(text)
            if out:
                st["ok"] = int(st.get("ok", 0)) + 1
                st["until"], st["why"] = 0, ""
                if store:
                    await store.put(sk, st, 200000)
                return {"text": out, "id": p["id"], "model": pm["model"], "tin": tin, "tout": tout}
            wait, why = 20, "empty_answer"
        else:
            wait, why = cooldown_for(status, hd, text, now)
        st["until"], st["why"], st["last"] = now + wait, why, str(text)[:120]
        last = f"{p['id']}: {why}"
        if store:
            await store.put(sk, st, 200000)
    return None


async def any_ready(env, store=None, now=None):
    """True if at least one provider has a key and is not cooling down."""
    store = store or _store(env)
    now = now or time.time()
    for p in PROVIDERS:
        if not _key(env, p):
            continue
        st = (await store.get("ai:prov:" + p["id"]) if store else None) or {}
        if float(st.get("until", 0)) <= now:
            return True
    return False


async def status(env, store=None, now=None):
    store = store or _store(env)
    now = now or time.time()
    today = day_key(now)
    rows = []
    for p in PROVIDERS:
        has = bool(_key(env, p))
        st = (await store.get("ai:prov:" + p["id"]) if (store and has) else None) or {}
        wait = max(0, int(float(st.get("until", 0)) - now))
        rows.append({"id": p["id"], "model": p["model"], "key": has, "ready": has and wait == 0, "wait": wait, "why": st.get("why") or "",
                     "ok_today": int(st.get("ok", 0)) if st.get("day") == today else 0})
    return rows
