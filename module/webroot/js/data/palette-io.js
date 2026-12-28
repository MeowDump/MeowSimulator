// The phone's wallpaper palette, and whether the user wants it. Remembered locally so the page opens
// in the right colors before Android has been asked again.

import { lookupColors, secureSetting } from "../bridge/shell.js";
import { PALETTE_COLORS, isPalette, paletteFromColor, paletteMatches } from "../domain/palette.js";
import { keyAdmin } from "./keyadmin.js";

const USE_KEY = "teesim-wallpaper-colors";
const PALETTE_KEY = "teesim-palette";

const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* lasts for this visit */ } };

export function savedPalette() {
  try {
    const colors = JSON.parse(read(PALETTE_KEY));
    return isPalette(colors) ? colors : null;
  } catch {
    return null;
  }
}

export const wantsPalette = () => read(USE_KEY) === "true";
export const setWantsPalette = (on) => write(USE_KEY, on ? "true" : "false");

// The color Android's own theming started from; only written by phones that theme from the wallpaper.
async function themeColor() {
  try {
    const theme = JSON.parse(await secureSetting("theme_customization_overlay_packages"));
    const m = /^#?(?:[0-9a-f]{2})?([0-9a-f]{6})$/i.exec(theme["android.theme.customization.system_palette"]);
    return m ? "#" + m[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

// The wallpaper's main color, which every Android version can answer.
async function wallpaperColor() {
  try {
    const { color } = await keyAdmin("wallpaper");
    return /^#[0-9a-f]{6}$/.test(color) ? color : null;
  } catch {
    return null;
  }
}

// The palette for the current wallpaper: Android's own where the phone really themes from the
// wallpaper, otherwise one built from the main color. Null when the phone offers neither.
export async function fetchPalette() {
  const [published, theme, wallpaper] = await Promise.all([
    lookupColors(PALETTE_COLORS).catch(() => ({})), themeColor(), wallpaperColor(),
  ]);
  const color = theme || wallpaper;
  const usable = isPalette(published) && (theme || !wallpaper || paletteMatches(published, wallpaper));
  const colors = usable ? published : color ? paletteFromColor(color) : null;
  console.log("[palette] android=%o theme=%s wallpaper=%s -> %s",
    Object.keys(published).length, theme, wallpaper, usable ? "android" : color ? "built" : "none");
  if (!colors) return null;
  write(PALETTE_KEY, JSON.stringify(colors));
  return colors;
}
