'use strict';
/* Image cropper for every avatar / banner upload.
   rexCrop.open(file, width, height) -> Promise<dataURL | null>. The result is exactly width x height. Anything the picture does not cover
   (zoomed out, or a picture that is too small) stays transparent. */
window.rexCrop = (function () {
  function load(file) {
    return new Promise((resolve, reject) => {
      const rd = new FileReader();
      rd.onerror = () => reject(new Error('Could not read that file.'));
      rd.onload = () => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error('That is not an image Rex can open.')); img.src = rd.result; };
      rd.readAsDataURL(file);
    });
  }
  /* draw the final picture: the picture on a transparent canvas at the chosen zoom/offset (offsets are in output pixels) */
  function render(img, W, H, zoom, ox, oy) {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d');
    const cover = Math.max(W / img.width, H / img.height);
    const bw = img.width * cover, bh = img.height * cover;
    x.clearRect(0, 0, W, H);                                   // plain: empty space stays transparent, nothing is added behind the picture
    const s = cover * zoom;
    x.drawImage(img, (W - img.width * s) / 2 + ox, (H - img.height * s) / 2 + oy, img.width * s, img.height * s);
    return c;
  }
  function encode(c) {
    /* webp (or png where the browser can't make webp) so transparent pictures stay transparent; jpeg would turn it black */
    const make = (cv) => { let o = cv.toDataURL('image/webp', 0.9); if (!o.startsWith('data:image/webp')) o = cv.toDataURL('image/png'); return o; };
    let out = make(c), k = 1;
    while (out.length * 0.75 > 400 * 1024 && k > 0.4) {
      k *= 0.85;
      const t = document.createElement('canvas'); t.width = Math.round(c.width * k); t.height = Math.round(c.height * k);
      t.getContext('2d').drawImage(c, 0, 0, t.width, t.height); out = make(t);
    }
    if (out.length * 0.75 > 400 * 1024) throw new Error('That image is too big even after shrinking.');
    return out;
  }
  async function open(file, W, H) {
    const img = await load(file);
    return new Promise((resolve) => {
      const prevW = Math.min(480, window.innerWidth - 48), prevH = Math.round(prevW * H / W);
      const k = prevW / W;                       // preview pixels per output pixel
      let zoom = 1, ox = 0, oy = 0;
      const view = document.createElement('canvas'); view.width = prevW; view.height = prevH;
      view.style.cssText = 'width:' + prevW + 'px;height:' + prevH + 'px;border-radius:12px;touch-action:none;cursor:grab;display:block;background:#000';
      const draw = () => {
        const c = render(img, Math.round(W * k), Math.round(H * k), zoom, ox * k, oy * k);
        view.getContext('2d').drawImage(c, 0, 0, prevW, prevH);
      };
      const range = document.createElement('input'); range.type = 'range'; range.min = '0.3'; range.max = '4'; range.step = '0.01'; range.value = '1'; range.setAttribute('aria-label', 'Zoom'); range.style.width = '100%';
      range.addEventListener('input', () => { zoom = parseFloat(range.value); draw(); });
      let drag = null;
      view.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, ox, oy }; view.setPointerCapture(e.pointerId); view.style.cursor = 'grabbing'; });
      view.addEventListener('pointermove', (e) => { if (!drag) return; ox = drag.ox + (e.clientX - drag.x) / k; oy = drag.oy + (e.clientY - drag.y) / k; draw(); });
      const end = () => { drag = null; view.style.cursor = 'grab'; };
      view.addEventListener('pointerup', end); view.addEventListener('pointercancel', end);
      view.addEventListener('wheel', (e) => { e.preventDefault(); zoom = Math.max(0.3, Math.min(4, zoom * (e.deltaY < 0 ? 1.06 : 0.94))); range.value = String(zoom); draw(); }, { passive: false });
      const back = document.createElement('div');
      back.style.cssText = 'position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.7);display:grid;place-items:center;padding:16px';
      const card = document.createElement('div'); card.className = 'well'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-label', 'Crop picture');
      card.style.cssText = 'background:#14171d;max-width:100%;display:grid;gap:12px;justify-items:center';
      const title = document.createElement('b'); title.textContent = 'Crop to ' + W + ' x ' + H;
      const hint = document.createElement('div'); hint.className = 'muted small'; hint.textContent = 'Drag to move, zoom with the slider. Empty space stays transparent.';
      const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;width:100%';
      const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'btn ghost'; cancel.textContent = 'Cancel';
      const ok = document.createElement('button'); ok.type = 'button'; ok.className = 'btn'; ok.textContent = 'Use this crop';
      const done = (v) => { document.removeEventListener('keydown', onKey); back.remove(); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') done(null); };
      document.addEventListener('keydown', onKey);
      cancel.addEventListener('click', () => done(null));
      ok.addEventListener('click', () => { try { done(encode(render(img, W, H, zoom, ox, oy))); } catch (e) { hint.textContent = e.message; hint.style.color = '#ff8b8b'; } });
      row.append(cancel, ok); card.append(title, view, range, hint, row); back.append(card); document.body.append(back);
      draw(); ok.focus();
    });
  }
  return { open, render };
})();
