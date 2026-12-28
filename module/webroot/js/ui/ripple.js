// Touch ripples, delegated from the document so no view has to know about them. The last tapped
// element doubles as the origin a page expands from.

import { reducedMotion } from "./motion.js";

const TAPPABLE = "button:not(:disabled, .linklike, [aria-disabled='true']), summary, .toggle-row:has(> .switch)";

let last = null;

export function lastTap() {
  return last && performance.now() - last.at < 1500 ? last.node : null;
}

function surfaceOf(target) {
  return target.closest(TAPPABLE);
}

document.addEventListener("pointerdown", (e) => {
  const node = e.target.closest && surfaceOf(e.target);
  if (!node) return;
  if (reducedMotion() || e.button) return;

  const box = node.getBoundingClientRect();
  const x = e.clientX - box.left;
  const y = e.clientY - box.top;
  const size = 2 * Math.hypot(Math.max(x, box.width - x), Math.max(y, box.height - y));

  const ink = document.createElement("span");
  ink.className = "ripple";
  Object.assign(ink.style, {
    width: size + "px", height: size + "px", left: x - size / 2 + "px", top: y - size / 2 + "px",
  });
  const host = document.createElement("span");
  host.className = "ripple-host";
  host.appendChild(ink);
  node.appendChild(host);

  ink.animate([{ transform: "scale(.12)" }, { transform: "scale(1)" }],
    { duration: 420, easing: "cubic-bezier(.2, 0, 0, 1)", fill: "forwards" });
  ink.animate([{ opacity: 0 }, { opacity: 0.12 }], { duration: 90, fill: "forwards" });

  const started = performance.now();
  const release = (up) => {
    removeEventListener("pointerup", release, true);
    removeEventListener("pointercancel", release, true);
    const delay = up.type === "pointercancel" ? 0 : Math.max(0, 200 - (performance.now() - started));
    ink.animate([{ opacity: 0.12 }, { opacity: 0 }], { duration: 260, delay, fill: "forwards" })
      .finished.finally(() => host.remove());
  };
  addEventListener("pointerup", release, true);
  addEventListener("pointercancel", release, true);
}, { passive: true });

document.addEventListener("click", (e) => {
  const node = e.target.closest && e.target.closest("button");
  if (node) last = { node, at: performance.now() };
}, true);
