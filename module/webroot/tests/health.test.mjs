import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { healthIssues } from "../js/domain/health.js";

globalThis.document = { documentElement: {}, dispatchEvent() {} };
globalThis.CustomEvent ??= class {};
const { getLocales, setLanguage, t } = await import("../js/ui/i18n.js");

const problem = (profile, code, effect, detail = "", other = "") => ({ profile, code, effect, detail, other });
const running = (profile, keybox) => ({ profile, keybox });
const lines = (...args) => healthIssues(...args).map((i) => `${i.profile}: ${i.text}`);
const boxes = (status) => ({ files: ["a.xml"], validity: { "a.xml": { status } } });

test("nothing is reported while all is well, or before anything is known", () => {
  assert.deepEqual(healthIssues(null, null), []);
  assert.deepEqual(healthIssues({ error: "", problems: [], active: [running("main", "a.xml")] }, boxes("valid")), []);
});

test("each problem names its profile, and those that stop one come first", () => {
  const config = { error: "", active: [], problems: [
    problem("main", "app-taken", "part", "com.bank", "work"),
    problem("old", "keybox-missing", "old", "b.xml"),
    problem("bank", "keybox-missing", "off", "a.xml"),
  ] };
  assert.deepEqual(lines(config, null), [
    "bank: a.xml is missing", "old: b.xml is missing", "main: com.bank already belongs to profile work",
  ]);
  const notes = healthIssues(config, null).map((i) => i.note);
  assert.equal(new Set(notes).size, 3);
});

test("a keybox in use that is revoked or unusable is a problem, an expired or unused one is not", () => {
  const config = { active: [running("main", "a.xml")] };
  assert.deepEqual(lines(config, boxes("revoked")), ["main: a.xml is revoked"]);
  assert.deepEqual(lines(config, boxes("invalid")), ["main: a.xml is not a valid keybox"]);
  for (const status of ["expired", "unknown", "checking"]) assert.deepEqual(lines(config, boxes(status)), []);
  assert.deepEqual(lines({ active: [running("main", "b.xml")] }, boxes("revoked")), []);
});

test("one keybox is not reported twice for a profile", () => {
  const config = { problems: [problem("main", "keybox-damaged", "off", "a.xml")], active: [running("main", "a.xml")] };
  assert.deepEqual(lines(config, boxes("invalid")), ["main: a.xml can't be read"]);
});

test("a config that cannot be read says whether anything still runs", () => {
  const [idle] = healthIssues({ error: "config-damaged", active: [] }, null);
  const [busy] = healthIssues({ error: "config-damaged", active: [running("main", "a.xml")] }, null);
  assert.equal(idle.note, "No profile is running.");
  assert.notEqual(idle.note, busy.note);
});

test("having no keybox at all is a problem once the list has been read", () => {
  assert.deepEqual(lines({}, { files: [], validity: {} }), ["null: No keyboxes imported"]);
  assert.deepEqual(lines({ problems: [problem("main", "keybox-missing", "off", "a.xml")] }, { files: [], validity: {} }), ["main: a.xml is missing"]);
});

test("every fault the daemon reports has its own words, in every language", async () => {
  const daemon = fs.readFileSync(new URL("../../../app/src/main/java/org/matrix/teesim/ConfigStore.kt", import.meta.url), "utf8");
  const faults = [...daemon.matchAll(/Fault\("([a-z-]+)"/g)].map((m) => m[1]);
  const files = [...daemon.matchAll(/"(config-[a-z]+)"/g)].map((m) => m[1]);
  assert.ok(faults.length > 8 && files.length > 2);
  const generic = healthIssues({ problems: [problem("p", "entry", "off")] }, null)[0].text;
  const issues = [
    ...faults.flatMap((code) => healthIssues({ problems: [problem("p", code, "off", code === "value" ? "mode" : "x.y", "q")] }, null)),
    ...files.flatMap((error) => healthIssues({ error }, null)),
    ...["old", "part"].flatMap((effect) => healthIssues({ problems: [problem("p", "apps-none", effect)] }, null)),
    ...["revoked", "invalid"].flatMap((status) => healthIssues({ active: [running("p", "a.xml")] }, boxes(status))),
  ];
  for (const code of faults.filter((c) => c !== "entry" && c !== "new-apps-taken")) {
    assert.notEqual(healthIssues({ problems: [problem("p", code, "off")] }, null)[0].text, generic, code);
  }
  for (const { code } of getLocales().filter((l) => l.code !== "en")) {
    await setLanguage(code);
    for (const { text, note } of issues) for (const phrase of [text, note]) assert.notEqual(t(phrase), phrase, `${code}: ${phrase}`);
  }
  await setLanguage("en");
});
