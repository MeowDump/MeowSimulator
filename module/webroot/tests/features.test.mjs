import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { moveApps } from "../js/domain/routing.js";
import { PALETTE_COLORS, isPalette, paletteFromColor, paletteMatches, paletteTokens } from "../js/domain/palette.js";

const pick = (entry, ...more) => ({ entry, aliases: [entry, ...more] });

test("moving apps takes them from every other profile and gives them to one", () => {
  const before = { a: ["x", "y"], b: ["z"], c: ["w"] };
  const after = moveApps(before, [pick("x"), pick("z"), pick("new")], "b");
  assert.deepEqual(after, { a: ["y"], b: ["z", "x", "new"], c: ["w"] });
  assert.equal(after.c, before.c);
  assert.deepEqual(before, { a: ["x", "y"], b: ["z"], c: ["w"] });
});

test("an app already targeted by uid is neither duplicated nor left behind", () => {
  assert.deepEqual(moveApps({ a: ["uid:10050"], b: [] }, [pick("x", "uid:10050")], "a"), { a: ["uid:10050"], b: [] });
  assert.deepEqual(moveApps({ a: ["uid:10050"], b: [] }, [pick("x", "uid:10050")], "b"), { a: [], b: ["x"] });
});

test("moving to no profile only removes, and a work-profile copy is a different app", () => {
  assert.deepEqual(moveApps({ a: ["x", "x@10"], b: ["y"] }, [pick("x"), pick("y")], null), { a: ["x@10"], b: [] });
});

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// A palette with the tones Android guarantees (L* = 100 - shade / 10), tinted per hue.
function paletteFor(tint) {
  const colors = {};
  for (const name of PALETTE_COLORS) {
    const tone = 100 - Number(name.split("_")[2]) / 10;
    const y = tone > 8 ? ((tone + 16) / 116) ** 3 : tone / 903.3;
    const strength = /accent1/.test(name) ? 1 : /accent2/.test(name) ? 0.4 : 0.1;
    let lo = 0, hi = 2;
    let hex = "#000000";
    for (let i = 0; i < 30; i++) {
      const scale = (lo + hi) / 2;
      hex = "#" + tint.map((t) => {
        const linear = Math.min(1, scale * (1 - strength + strength * t));
        const v = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
        return Math.round(Math.max(0, v) * 255).toString(16).padStart(2, "0");
      }).join("");
      if (luminance(hex) < y) lo = scale; else hi = scale;
    }
    colors[name] = hex;
  }
  return colors;
}

test("every wallpaper palette stays readable in light and dark", () => {
  const TEXT = [["--on-primary", "--primary"], ["--on-primary-container", "--primary-container"], ["--on-tonal", "--tonal"],
    ["--fg", "--page"], ["--fg", "--card"], ["--fg", "--well"], ["--fg", "--well-strong"], ["--fg", "--bar"], ["--fg", "--raised"],
    ["--fg-muted", "--page"], ["--fg-muted", "--card"], ["--fg-muted", "--well"], ["--fg-muted", "--bar"],
    ["--primary", "--card"], ["--primary", "--page"], ["--on-inverse", "--inverse"]];
  const built = ["#ff0000", "#ffee00", "#00ff00", "#00ffff", "#0000ff", "#ff00ff", "#8a5a2b", "#808080", "#000000", "#ffffff"].map(paletteFromColor);
  const published = [[1, 0.35, 0.3], [0.3, 0.9, 0.4], [0.3, 0.45, 1], [1, 0.85, 0.2], [0.9, 0.3, 0.9], [1, 1, 1]].map(paletteFor);
  for (const colors of [...built, ...published]) {
    assert.ok(isPalette(colors));
    for (const dark of [false, true]) {
      const tokens = paletteTokens(colors, dark);
      for (const [ink, ground] of TEXT) {
        const ratio = contrast(tokens[ink], tokens[ground]);
        assert.ok(ratio >= 4.5, `${ink} on ${ground} is ${ratio.toFixed(2)} (dark ${dark}, primary ${tokens["--primary"]})`);
      }
    }
  }
});

test("a stock palette is told apart from one made for the wallpaper", () => {
  const blue = paletteFromColor("#3366cc");
  assert.equal(paletteMatches(blue, "#2050d0"), true);
  assert.equal(paletteMatches(blue, "#cc3322"), false);
  assert.equal(paletteMatches(blue, "#777777"), true);
});

test("the wallpaper palette replaces only colors the theme defines, and is refused when incomplete", () => {
  const theme = fs.readFileSync(new URL("../css/theme.css", import.meta.url), "utf8");
  const colors = paletteFor([0.3, 0.45, 1]);
  for (const name of Object.keys(paletteTokens(colors, false))) assert.ok(theme.includes(name + ":"), name);
  assert.deepEqual(Object.keys(paletteTokens(colors, false)).sort(), Object.keys(paletteTokens(colors, true)).sort());
  assert.equal(isPalette({}), false);
  assert.equal(isPalette({ ...colors, [PALETTE_COLORS[0]]: "red" }), false);
});

test("updates are read from the branch releases are made from", () => {
  const prop = fs.readFileSync(new URL("../../module.prop", import.meta.url), "utf8");
  const update = JSON.parse(fs.readFileSync(new URL("../../update.json", import.meta.url), "utf8"));
  assert.match(prop, /^updateJson=.*\/MeowSimulator\/meow\/module\/update\.json$/m);
  assert.match(update.changelog, /\/MeowSimulator\/meow\//);
  assert.match(update.zipUrl, /\/MeowSimulator\/releases\//);
});
