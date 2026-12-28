import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

globalThis.document = { documentElement: {}, dispatchEvent() {} };
globalThis.CustomEvent ??= class {};
const { getLocales, setLanguage, t } = await import("../js/ui/i18n.js");
const codes = getLocales().map((l) => l.code).filter((code) => code !== "en");
const tables = Object.fromEntries(await Promise.all(codes.map(async (code) => [code, (await import(`../js/ui/locales/${code}.js`)).default])));
const slots = (text) => (text.match(/\{\w+\}/g) || []).sort();

test("every language has a file, and every file a language", () => {
  const files = fs.readdirSync(new URL("../js/ui/locales/", import.meta.url)).map((name) => name.replace(".js", ""));
  assert.deepEqual(files.sort(), [...codes].sort());
});

test("every language translates the same phrases and keeps their placeholders", () => {
  const phrases = Object.keys(tables.es);
  assert.ok(phrases.length > 300);
  for (const code of codes) {
    assert.deepEqual(Object.keys(tables[code]), phrases, code);
    for (const phrase of phrases) {
      const text = tables[code][phrase];
      assert.ok(text.trim(), `${code}: ${phrase}`);
      assert.deepEqual(slots(text), slots(phrase), `${code}: ${phrase}`);
    }
  }
});

test("phrases are joined with commas, not dashes", () => {
  for (const code of codes) {
    for (const [phrase, text] of Object.entries(tables[code])) assert.doesNotMatch(phrase + text, /—| – /, `${code}: ${phrase}`);
  }
});

test("a question stays one, so dialogs can split it from its explanation", () => {
  for (const code of codes) {
    for (const [phrase, text] of Object.entries(tables[code])) {
      if (/\? |\?\n/.test(phrase)) assert.match(text, /[?？؟]/, `${code}: ${phrase}`);
    }
  }
});

test("values are kept as they are, and nested phrases are translated too", async () => {
  await setLanguage("de");
  assert.equal(t("Remove profile \"$& {n} .*\"?"), "Profil „$& {n} .*“ entfernen?");
  assert.equal(t("Save failed: unknown error"), "Speichern fehlgeschlagen: unbekannter Fehler");
  assert.equal(t("Save failed: EACCES"), "Speichern fehlgeschlagen: EACCES");
  assert.equal(t("2 of 3 keyboxes revoked"), "2 von 3 Keyboxen widerrufen");
  assert.equal(t("1 app selected"), "1 App ausgewählt");
  assert.equal(t("something never listed"), "something never listed");
  await setLanguage("tr");
  assert.equal(t("2 of 3 keyboxes revoked"), "3 anahtar kutusundan 2 tanesi iptal edildi");
  await setLanguage("ar");
  assert.ok(t("Default · 2026-11").endsWith("\u20682026-11\u2069"));
  await setLanguage("en");
  assert.equal(t("2 of 3 keyboxes revoked"), "2 of 3 keyboxes revoked");
  assert.equal(await setLanguage("nope"), false);
});
