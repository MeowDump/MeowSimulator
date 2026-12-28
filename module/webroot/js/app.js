// Composition root: the existing Home and Keyboxes features share one scrollable page.
// Their controllers and feature behavior remain separate; only the page navigation is removed.

import { create as createConfig } from "./controllers/config-controller.js";
import { create as createKeyboxes } from "./controllers/keybox-controller.js";
import { create as createSystem } from "./controllers/system-controller.js";
import { fetchPalette, savedPalette, setWantsPalette, wantsPalette } from "./data/palette-io.js";
import { paletteTokens } from "./domain/palette.js";
import { getLanguage, getLocales, loadLanguage, setLanguage, translateStatic, t } from "./ui/i18n.js";
import { icon } from "./ui/icons.js";
import { enter, reducedMotion, reveal, timing } from "./ui/motion.js";
import "./ui/ripple.js";

console.log("[app] boot ua=%o href=%o", navigator.userAgent, location.href);
window.addEventListener("error", (e) => {
  console.error("[app] uncaught error: %o at %s:%d:%d", e.message, e.filename, e.lineno, e.colno, e.error);
});
window.addEventListener("unhandledrejection", (e) => {
  console.error("[app] unhandled promise rejection:", e.reason);
});

// Language selection is local and works without network access.
const languagePicker = document.getElementById("language-picker");
const languageTrigger = document.getElementById("language-trigger");
const languageMenu = document.getElementById("language-menu");
const languageIcon = document.getElementById("language-icon");
const localeItems = getLocales();

// Follow Android's theme until the user chooses an explicit override.
const THEME_STORAGE_KEY = "teesim-theme";
const themeToggle = document.getElementById("theme-toggle");
const themeIcon = document.getElementById("theme-icon");
function systemTheme() {
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
function savedTheme() {
  try { const value = localStorage.getItem(THEME_STORAGE_KEY); return value === "dark" || value === "light" ? value : null; }
  catch (_) { return null; }
}
let paletteApplied = [];
function paintPalette(dark) {
  const { style } = document.documentElement;
  for (const name of paletteApplied) style.removeProperty(name);
  const colors = wantsPalette() ? savedPalette() : null;
  const tokens = colors ? paletteTokens(colors, dark) : {};
  paletteApplied = Object.keys(tokens);
  for (const name of paletteApplied) style.setProperty(name, tokens[name]);
}

const wallpaper = {
  on: wantsPalette,
  async set(on, origin) {
    if (on && !(await fetchPalette())) return false;
    setWantsPalette(on);
    reveal(origin, paintTheme);
    return true;
  },
};
const refreshPalette = () => { if (wantsPalette()) fetchPalette().then(paintTheme); };
refreshPalette();
document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshPalette(); });

function paintTheme() {
  const preference = savedTheme();
  if (preference) document.documentElement.dataset.theme = preference;
  else delete document.documentElement.dataset.theme;
  const effective = preference || systemTheme();
  paintPalette(effective === "dark");
  themeIcon.replaceChildren(icon(effective === "dark" ? "lightMode" : "darkMode"));
  themeToggle.setAttribute("aria-pressed", effective === "dark" ? "true" : "false");
  themeToggle.setAttribute("aria-label", t("Switch between light and dark theme"));
  themeToggle.title = t("Switch between light and dark theme");
}
themeToggle.addEventListener("click", () => {
  const nextTheme = (savedTheme() || systemTheme()) === "dark" ? "light" : "dark";
  try { localStorage.setItem(THEME_STORAGE_KEY, nextTheme); } catch (_) {}
  reveal(themeToggle, paintTheme);
});
if (window.matchMedia) {
  const systemPreference = window.matchMedia("(prefers-color-scheme: dark)");
  systemPreference.addEventListener?.("change", () => { if (!savedTheme()) paintTheme(); });
}
paintTheme();

function paintLanguageMenu() {
  const active = getLanguage();
  const activeLocale = (localeItems.find((item) => item.code === active) || localeItems[0]).name;
  languageIcon.replaceChildren(icon("language"));
  languageTrigger.setAttribute("aria-label", t("Language") + ": " + activeLocale);
  languageTrigger.title = t("Language") + ": " + activeLocale;
  languageMenu.replaceChildren();
  for (const locale of localeItems) {
    const option = document.createElement("button");
    option.type = "button";
    option.className = "language-option" + (locale.code === active ? " active" : "");
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", locale.code === active ? "true" : "false");
    option.textContent = locale.name;
    option.addEventListener("click", () => {
      closeLanguageMenu();
      setLanguage(locale.code);
    });
    languageMenu.appendChild(option);
  }
}

function closeLanguageMenu() {
  if (languageMenu.hidden || languageMenu.closing) return;
  languageTrigger.setAttribute("aria-expanded", "false");
  if (reducedMotion()) { languageMenu.hidden = true; return; }
  const leaving = languageMenu.animate([{}, { opacity: 0, transform: "scale(.92)" }], timing("exit"));
  languageMenu.closing = leaving;
  leaving.finished.finally(() => { languageMenu.hidden = true; languageMenu.closing = null; });
}

languageTrigger.addEventListener("click", () => {
  if (!languageMenu.hidden) { closeLanguageMenu(); return; }
  languageMenu.hidden = false;
  languageTrigger.setAttribute("aria-expanded", "true");
});
document.addEventListener("pointerdown", (event) => {
  if (!languagePicker.contains(event.target)) closeLanguageMenu();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeLanguageMenu();
});
// Mount only the features that already exist: Home (profiles + device status) and Keyboxes.
const configController = createConfig(document.getElementById("profile-content"), {
  backupMount: document.getElementById("config-backup-slot"),
});
let systemController = null;
const keyboxesController = createKeyboxes(document.getElementById("keyboxes-content"), {
  rkpMount: document.getElementById("rkp-content"),
  onValidityUpdate: (summary) => systemController?.setKeyboxSummary(summary),
});
systemController = createSystem(document.createElement("div"), {
  updateMount: document.getElementById("profile-update-slot"),
  wallpaper,
  slots: {
    healthMount: document.getElementById("daemon-health-slot"),
    displayMount: document.getElementById("display-slot"),
    harvestMount: document.getElementById("harvest-slot"),
  },
});

function loadAll() {
  configController.load();
  keyboxesController.load();
  systemController.load();
}

loadLanguage().finally(() => {
  paintLanguageMenu();
  paintTheme();
  translateStatic();
  loadAll();
  enter(document.getElementById("home-screen"), { page: true });
});

const topbar = document.querySelector(".topbar");
window.addEventListener("scroll", () => topbar.classList.toggle("scrolled", window.scrollY > 4), { passive: true });

// Existing views can request an in-page jump without depending on this composition root.
document.addEventListener("teesim:navigate", (event) => {
  const focusId = event.detail && event.detail.focusId;
  if (focusId) requestAnimationFrame(() => {
    document.getElementById(focusId)?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
});

// Repaint dynamic text after a language change while retaining the same one-page layout.
document.addEventListener("teesim:languagechange", () => {
  paintLanguageMenu();
  paintTheme();
  translateStatic();
  loadAll();
  systemController.refreshUpdateView();
});
