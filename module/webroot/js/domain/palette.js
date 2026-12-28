// Design tokens derived from Android's wallpaper palette (system_accent1/2, system_neutral1/2).
// The numeric suffix is 1000 minus ten times the tone: 0 is white, 1000 is black.

const ROLES = {
  accent1: [0, 100, 200, 600, 700, 800],
  accent2: [100, 700],
  neutral1: [10, 50, 100, 800, 900],
  neutral2: [100, 200, 400, 500, 700],
};

const id = (group, shade) => `system_${group}_${shade}`;

export const PALETTE_COLORS = Object.entries(ROLES).flatMap(([group, shades]) => shades.map((s) => id(group, s)));

export const isPalette = (colors) => !!colors && PALETTE_COLORS.every((name) => /^#[0-9a-f]{6}$/.test(colors[name]));

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

function mix(a, b, amount) {
  const to = channels(b);
  return "#" + channels(a).map((v, i) => Math.round(v + (to[i] - v) * amount).toString(16).padStart(2, "0")).join("");
}

export function paletteTokens(colors, dark) {
  const c = (group, shade) => colors[id(group, shade)];
  if (dark) {
    const ground = c("neutral1", 900);
    return {
      "--primary": c("accent1", 200), "--on-primary": c("accent1", 800),
      "--primary-container": c("accent1", 700), "--on-primary-container": c("accent1", 100),
      "--tonal": c("accent2", 700), "--on-tonal": c("accent2", 100),
      "--fg": c("neutral1", 100), "--fg-muted": c("neutral2", 200),
      "--outline": c("neutral2", 400), "--line": c("neutral2", 700),
      "--inverse": c("neutral1", 100), "--on-inverse": c("neutral1", 800),
      "--page": mix(ground, "#000000", 0.32), "--card": mix(ground, c("neutral1", 800), 0.2),
      "--well": mix(ground, c("neutral1", 800), 0.75), "--well-strong": mix(c("neutral1", 800), c("neutral2", 700), 0.5),
      "--bar": mix(ground, c("neutral1", 800), 0.3), "--raised": mix(ground, c("neutral1", 800), 0.75),
    };
  }
  const page = mix(mix(c("neutral1", 50), c("neutral1", 10), 0.3), c("accent1", 100), 0.12);
  return {
    "--primary": c("accent1", 600), "--on-primary": c("accent1", 0),
    "--primary-container": c("accent1", 100), "--on-primary-container": c("accent1", 700),
    "--tonal": c("accent2", 100), "--on-tonal": c("accent2", 700),
    "--fg": c("neutral1", 900), "--fg-muted": c("neutral2", 700),
    "--outline": c("neutral2", 500), "--line": c("neutral2", 200),
    "--inverse": c("neutral1", 800), "--on-inverse": c("neutral1", 50),
    "--page": page, "--card": "#ffffff", "--well": page,
    "--well-strong": c("neutral2", 100), "--bar": mix(page, c("neutral2", 100), 0.6), "--raised": c("neutral1", 10),
  };
}

// --- a palette from one color, for phones that do not publish a full one ---
const CHROMA = { accent1: 0.115, accent2: 0.045, neutral1: 0.011, neutral2: 0.02 };
const GREY = 0.02;

const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gamma = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function hueAndChroma(hex) {
  const [r, g, b] = channels(hex).map((v) => linear(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { hue: Math.atan2(y, a), chroma: Math.hypot(a, y) };
}

function oklch(light, chroma, hue) {
  const a = chroma * Math.cos(hue), b = chroma * Math.sin(hue);
  const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

// The color of this hue whose brightness is exactly `tone`, giving up chroma where the screen
// cannot show it. Holding the tone is what keeps text readable whatever the hue.
function atTone(tone, chroma, hue) {
  const target = tone > 8 ? ((tone + 16) / 116) ** 3 : tone / 903.3;
  for (let c = chroma; ; c = c > 0.002 ? c * 0.9 : 0) {
    let low = 0, high = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (low + high) / 2;
      if (luminance(oklch(mid, c, hue)) < target) low = mid; else high = mid;
    }
    const rgb = oklch(high, c, hue);
    if (c === 0 || rgb.every((v) => v > -0.0005 && v < 1.0005)) {
      return "#" + rgb.map((v) => Math.round(gamma(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, "0")).join("");
    }
  }
}

export function paletteFromColor(hex) {
  const { hue, chroma } = hueAndChroma(hex);
  const strength = chroma < GREY ? 0.1 : 1;
  const colors = {};
  for (const [group, shades] of Object.entries(ROLES)) {
    for (const shade of shades) colors[id(group, shade)] = atTone(100 - shade / 10, CHROMA[group] * strength, hue);
  }
  return colors;
}

// Whether a palette could have come from this color. Some phones publish Android's stock palette
// and never update it for the wallpaper.
export function paletteMatches(colors, hex) {
  const seed = hueAndChroma(hex);
  if (seed.chroma < GREY) return true;
  const apart = Math.abs(hueAndChroma(colors[id("accent1", 600)]).hue - seed.hue);
  return Math.min(apart, 2 * Math.PI - apart) < Math.PI / 4;
}
