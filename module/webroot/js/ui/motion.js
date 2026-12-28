// Motion for views that rebuild their DOM on every state change. Timings and springs live in
// css/theme.css; this module replays them across a rebuild.

const REPLAY_MS = 500;
const ENTER_MS = 500;
const STAGGER_MS = 28;
const MAX_STAGGER = 9;

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
export const reducedMotion = () => reduced.matches;

const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function timing(name, extra) {
  return { duration: parseFloat(token(`--dur-${name}`)) || 300, easing: token(`--ease-${name}`) || "ease", ...extra };
}

// ---- state changes across a rebuild ------------------------------------
const isCheck = (n) => n.type === "checkbox";
const stateOf = (n) => (isCheck(n) ? n.checked : n.getAttribute("class"));
const setState = (n, s) => { if (isCheck(n)) n.checked = s; else n.setAttribute("class", s); };
const keyOf = (n) => n.dataset.key || n.id;

// A native checkbox flips before its change handler rebuilds the view, so note where it came from.
document.addEventListener("change", (e) => {
  if (isCheck(e.target)) e.target._from = { state: !e.target.checked, at: performance.now() };
}, true);

const scrollOffset = (host) => {
  const inner = host.querySelector(".drill-body");
  return inner ? inner.scrollTop : document.scrollingElement.scrollTop;
};

// Run `draw`, which replaces host's children, and animate what differs. Nodes are matched by
// data-key or id: a changed class or checked state transitions from its old value, and nodes that
// also carry data-flip glide to their new position or fade in when they are new.
export function transition(host, draw) {
  const live = host.isConnected && host.getClientRects().length > 0;
  if (!live || !host.childElementCount || reducedMotion() || host.querySelector(".loader")) {
    draw();
    if (!host.querySelector(".loader, .drill-body")) enter(host);
    return;
  }

  const now = performance.now();
  const offset = scrollOffset(host);
  const before = new Map();
  for (const n of host.querySelectorAll("[data-key], [id]")) {
    before.set(keyOf(n), {
      state: stateOf(n), from: n._from, ripple: n.querySelector(":scope > .ripple-host"),
      top: "flip" in n.dataset ? n.getBoundingClientRect().top + offset : null,
    });
  }

  draw();

  const replays = [];
  const flips = [];
  const newOffset = scrollOffset(host);
  for (const n of host.querySelectorAll("[data-key], [id]")) {
    const old = before.get(keyOf(n));
    if ("flip" in n.dataset) flips.push([n, old && old.top, n.getBoundingClientRect().top + newOffset]);
    if (!old) continue;
    if (old.ripple) n.appendChild(old.ripple);
    const from = old.state !== stateOf(n) ? { state: old.state, at: now }
      : old.from && now - old.from.at < REPLAY_MS && old.from.state !== old.state ? old.from : null;
    if (from) replays.push([n, from, stateOf(n)]);
  }
  if (replays.length) replay(host, replays, now);

  const near = (y) => y > offset - innerHeight && y < offset + innerHeight * 2;
  for (const [n, was, is] of flips) {
    if (was == null) n.animate([{ opacity: 0, transform: "scale(.94)" }, {}], timing("default"));
    else if (Math.abs(was - is) > 1 && (near(was) || near(is))) {
      const zIndex = n._from && n._from.at === now ? 2 : 0;
      n.animate([{ transform: `translateY(${was - is}px)`, zIndex }, { zIndex }], timing("default"));
    }
  }

  if (host._enter && now - host._enter < ENTER_MS) playEnter(host);
}

// Put the old states back with transitions off, let the browser take that in, then set the new ones.
function replay(host, replays, now) {
  host.dataset.still = "";
  for (const [n, from] of replays) setState(n, from.state);
  for (const n of host.querySelectorAll("*")) getComputedStyle(n).opacity;
  delete host.dataset.still;
  for (const [n, from, to] of replays) { setState(n, to); n._from = from; }
  for (const [n, from] of replays) {
    if (now - from.at < 1) continue;
    for (const a of n.parentNode.getAnimations({ subtree: true })) {
      if (a instanceof CSSTransition) a.currentTime = now - from.at;
    }
  }
}

// ---- entrances ----------------------------------------------------------
let quietUntil = 0;

// The staggered entrance of a view. It survives a rebuild that lands while it is running, and a
// view that first paints while its whole page is entering stays quiet.
export function enter(host, { page = false } = {}) {
  const now = performance.now();
  if (reducedMotion() || !host.isConnected || (!page && now < quietUntil)) return;
  if (page) quietUntil = now + ENTER_MS;
  if (!host._enter || now - host._enter > ENTER_MS) host._enter = now;
  playEnter(host);
}

function playEnter(host) {
  const elapsed = performance.now() - host._enter;
  [...host.children].filter((n) => n.childElementCount || n.textContent).forEach((n, i) => {
    const delay = Math.min(i, MAX_STAGGER) * STAGGER_MS;
    n.animate([{ transform: "translateY(24px)" }, {}], timing("slow", { delay, fill: "backwards" })).currentTime = elapsed;
    n.animate([{ opacity: 0 }, {}], { duration: 180, delay, fill: "backwards" }).currentTime = elapsed;
  });
}

// ---- folds --------------------------------------------------------------
function slide(node, from, to) {
  node.classList.add("folding");
  if (node._slide) node._slide.cancel();
  const a = node.animate([{ height: from + "px" }, { height: to + "px" }], timing("collapse"));
  node._slide = a;
  return a.finished.then(() => { node.classList.remove("folding"); node._slide = null; }, () => {});
}

export function unfold(node) {
  if (!node || reducedMotion()) return Promise.resolve();
  const height = node.offsetHeight;
  node.firstElementChild?.animate([{ opacity: 0 }, {}], { duration: 220, easing: "ease-out" });
  return slide(node, 0, height);
}

export function fold(node) {
  return !node || reducedMotion() ? Promise.resolve() : slide(node, node.offsetHeight, 0);
}

// <details> opens and closes in one step on its own; animate the ones that hold page content.
document.addEventListener("click", (e) => {
  const summary = e.target.closest && e.target.closest("summary");
  const details = summary && summary.parentNode;
  if (!details || e.defaultPrevented || details.matches(".select-menu") || reducedMotion()) return;
  e.preventDefault();
  const from = details.offsetHeight;
  const opening = !details.open || "closing" in details.dataset;
  if (details._slide) { details._slide.cancel(); details._slide = null; }
  delete details.dataset.closing;
  details.open = opening;
  const to = details.offsetHeight;
  if (!opening) { details.open = true; details.dataset.closing = ""; }
  slide(details, from, to).then(() => {
    if (details._slide || !("closing" in details.dataset)) return;
    delete details.dataset.closing;
    details.open = false;
  });
});

// ---- pages --------------------------------------------------------------
const clip = (r, radius) =>
  `inset(${r.top}px ${innerWidth - r.right}px ${innerHeight - r.bottom}px ${r.left}px round ${radius}px)`;
const FULL = "inset(0px 0px 0px 0px round 0px)";
const onScreen = (r) => r && r.width > 0 && r.bottom > 0 && r.top < innerHeight;

// A page growing out of the element that opened it, or sliding in when there is none.
export function openPanel(panel, origin) {
  if (reducedMotion()) return;
  const r = origin && origin.isConnected && origin.getBoundingClientRect();
  if (!onScreen(r)) {
    panel.animate([{ opacity: 0, transform: "translateY(64px)" }, {}], timing("emphasized"));
    return;
  }
  const { backgroundColor, borderTopLeftRadius } = getComputedStyle(origin);
  panel.animate([{ clipPath: clip(r, parseFloat(borderTopLeftRadius) || 20), backgroundColor }, { clipPath: FULL }], timing("emphasized"));
  for (const child of panel.children) {
    child.animate([{ opacity: 0, transform: `translateY(${Math.round(r.top * 0.2)}px)` }, {}],
      timing("emphasized", { delay: 40, fill: "backwards" }));
  }
}

export function closePanel(panel, origin) {
  const r = origin && origin.getBoundingClientRect();
  if (!onScreen(r)) {
    return panel.animate([{}, { opacity: 0, transform: "translateY(64px)" }], timing("exit", { fill: "forwards" }));
  }
  const backgroundColor = getComputedStyle(origin).backgroundColor;
  for (const child of panel.children) child.animate([{}, { opacity: 0 }], { duration: 140, fill: "forwards" });
  return panel.animate([
    { clipPath: FULL },
    { opacity: 1, offset: 0.7 },
    { clipPath: clip(r, 20), backgroundColor, opacity: 0 },
  ], timing("collapse", { fill: "forwards" }));
}

// Repaint the whole page as a circle spreading from `origin`.
export function reveal(origin, paint) {
  if (!document.startViewTransition || reducedMotion()) return paint();
  const root = document.documentElement;
  const r = origin.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const view = document.startViewTransition(() => { root.dataset.still = ""; paint(); });
  view.ready.then(() => root.animate(
    { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
    { duration: 520, easing: token("--ease-emphasized"), pseudoElement: "::view-transition-new(root)" },
  ), () => {});
  view.finished.finally(() => { delete root.dataset.still; });
}
