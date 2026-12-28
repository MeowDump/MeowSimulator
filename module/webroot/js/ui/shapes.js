// Material 3 Expressive shapes, drawn from polar curves: the badge behind an icon or initial, and
// the loading indicator that morphs through several of them.

import { icon } from "./icons.js";
import { reducedMotion } from "./motion.js";

const NS = "http://www.w3.org/2000/svg";
const POINTS = 90;

const wave = (n, depth) => (t) => 1 + depth * Math.cos(n * t);
const SHAPES = {
  cookie4: wave(4, 0.11),
  cookie6: wave(6, 0.07),
  cookie9: wave(9, 0.05),
  cookie12: wave(12, 0.045),
  burst: wave(10, 0.11),
  pentagon: wave(5, 0.06),
  oval: (t) => 1 / Math.hypot(Math.cos(t - 0.8), Math.sin(t - 0.8) / 0.68),
};
const BADGES = ["cookie9", "cookie4", "cookie6", "cookie12"];
const TONES = ["violet", "green", "pink", "blue"];

const paths = {};
function outline(name) {
  if (paths[name]) return paths[name];
  const radii = Array.from({ length: POINTS }, (_, i) => SHAPES[name]((i / POINTS) * 2 * Math.PI - Math.PI / 2));
  const scale = 50 / Math.max(...radii);
  paths[name] = "M" + radii.map((r, i) => {
    const t = (i / POINTS) * 2 * Math.PI - Math.PI / 2;
    return (50 + r * scale * Math.cos(t)).toFixed(1) + " " + (50 + r * scale * Math.sin(t)).toFixed(1);
  }).join("L") + "Z";
  return paths[name];
}

function shape(name, cls) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", cls);
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", outline(name));
  svg.appendChild(path);
  return svg;
}

export function badge(content, { name = "cookie9", tone = "", cls = "" } = {}) {
  const node = document.createElement("span");
  node.className = ["badge-shape", tone, cls].filter(Boolean).join(" ");
  node.setAttribute("aria-hidden", "true");
  const face = content.icon ? icon(content.icon) : document.createElement("span");
  if (content.text) face.textContent = content.text;
  node.append(shape(name, "badge-bg"), face);
  return node;
}

// A stable shape and tone for a named thing, so a list of them is easy to tell apart.
export function monogram(name) {
  const hash = [...String(name)].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 7);
  return badge({ text: ([...String(name)][0] || "?").toUpperCase() }, {
    name: BADGES[hash % BADGES.length], tone: TONES[(hash >>> 6) % TONES.length], cls: "monogram",
  });
}

const MORPH = ["burst", "cookie9", "pentagon", "oval", "cookie4", "cookie12"];

export function loader(cls = "") {
  const svg = shape(MORPH[0], "loader" + (cls ? " " + cls : ""));
  if (reducedMotion()) return svg;
  const anim = document.createElementNS(NS, "animate");
  const stops = [...MORPH, MORPH[0]];
  anim.setAttribute("attributeName", "d");
  anim.setAttribute("dur", MORPH.length * 0.65 + "s");
  anim.setAttribute("repeatCount", "indefinite");
  anim.setAttribute("calcMode", "spline");
  anim.setAttribute("keyTimes", stops.map((_, i) => (i / MORPH.length).toFixed(4)).join(";"));
  anim.setAttribute("keySplines", MORPH.map(() => ".3 0 0 1").join(";"));
  anim.setAttribute("values", stops.map(outline).join(";"));
  svg.firstChild.appendChild(anim);
  return svg;
}
