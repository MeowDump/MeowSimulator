// Press and hold, delegated from a host whose children are rebuilt.

const HOLD_MS = 420;
const SLOP = 10;

export function onLongPress(host, selector, run) {
  let timer = null, x = 0, y = 0, held = false;
  const cancel = () => { clearTimeout(timer); timer = null; };

  host.addEventListener("pointerdown", (e) => {
    cancel();
    held = false;
    const target = e.target.closest(selector);
    if (!target || e.button) return;
    x = e.clientX; y = e.clientY;
    timer = setTimeout(() => { held = true; run(target); }, HOLD_MS);
  });
  host.addEventListener("pointermove", (e) => {
    if (timer && Math.hypot(e.clientX - x, e.clientY - y) > SLOP) cancel();
  });
  for (const type of ["pointerup", "pointercancel"]) host.addEventListener(type, cancel);
  host.addEventListener("scroll", cancel, { capture: true, passive: true });
  host.addEventListener("contextmenu", (e) => { if (e.target.closest(selector)) e.preventDefault(); });
  // The release that ends a hold also produces a click; it is not a tap.
  host.addEventListener("click", (e) => {
    if (!held) return;
    held = false;
    e.preventDefault();
    e.stopPropagation();
  }, true);
}
