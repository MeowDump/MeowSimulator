import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Runs the page's own commands in a real shell, with the device paths moved into a scratch folder.
const root = fs.mkdtempSync(path.join(os.tmpdir(), "webui-storage-"));
const data = path.join(root, "teesim");
const shared = path.join(root, "sdcard");
globalThis.window = globalThis;
globalThis.ksu = {
  exec(cmd, _options, callback) {
    const moved = cmd.replaceAll("/data/adb/modules", path.join(root, "modules")).replaceAll("/data/adb/teesim", data).replaceAll("/sdcard", shared);
    execFile("sh", ["-c", moved], { env: { ...process.env, PATH: path.join(root, "bin") + ":" + process.env.PATH } }, (error, stdout, stderr) => window[callback](error ? error.code : 0, stdout, stderr));
  },
};
console.log = () => {};
const configIo = await import("../js/data/config-io.js");
const keyboxIo = await import("../js/data/keybox-io.js");

const XML = "<AndroidAttestation>'quoted' $(id) `id`</AndroidAttestation>\n";
const configOf = (name) => ({ version: 1, profiles: { [name]: { apps: ["com.example"] } } });
const at = (...parts) => path.join(data, ...parts);
const mode = (file) => (fs.statSync(file).mode & 0o777).toString(8);

beforeEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(data, { recursive: true });
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

test("each save keeps the version it replaces, newest first, up to five", async () => {
  for (let i = 0; i < 8; i++) assert.equal((await configIo.save(configOf("p" + i))).ok, true);
  assert.deepEqual((await configIo.load()).config, configOf("p7"));
  const versions = await configIo.listVersions();
  assert.deepEqual(versions.map((v) => Object.keys(v.config.profiles)[0]), ["p6", "p5", "p4", "p3", "p2"]);
  assert.equal(mode(at("backups")), "700");
});

test("saving the same thing again does not push older versions out", async () => {
  await configIo.save(configOf("first"));
  for (let i = 0; i < 6; i++) await configIo.save(configOf("second"));
  const names = (await configIo.listVersions()).map((v) => Object.keys(v.config.profiles)[0]);
  assert.deepEqual(names, ["second", "first"]);
});

test("a first save has nothing to keep, and an unreadable version is skipped", async () => {
  assert.equal((await configIo.save(configOf("only"))).ok, true);
  assert.deepEqual(await configIo.listVersions(), []);
  fs.mkdirSync(at("backups"), { recursive: true });
  fs.writeFileSync(at("backups", "config-1700000000000.json"), "{ broken");
  assert.deepEqual(await configIo.listVersions(), []);
});

test("export reports a path only when the file is really there", async () => {
  const saved = await configIo.exportConfig(configOf("exported"));
  assert.equal(saved.ok, true);
  assert.match(saved.path, /^\/sdcard\/Download\/meowsimulator-config-\d{8}-\d{6}\.json$/);
  assert.deepEqual(JSON.parse(fs.readFileSync(saved.path.replace("/sdcard", shared), "utf8")), configOf("exported"));

  fs.rmSync(shared, { recursive: true });
  fs.writeFileSync(shared, "not a folder");
  assert.equal((await configIo.exportConfig(configOf("exported"))).ok, false);
});

test("a deleted keybox comes back byte for byte, and is unreadable to others meanwhile", async () => {
  fs.writeFileSync(at("keybox.xml"), XML);
  const gone = await keyboxIo.trashKeybox("keybox.xml");
  assert.equal(gone.ok, true);
  assert.equal(fs.existsSync(at("keybox.xml")), false);
  assert.deepEqual(await keyboxIo.listKeyboxes(), []);
  assert.equal(mode(at("trash")), "700");
  assert.equal(mode(at("trash", gone.token)), "600");

  assert.deepEqual(await keyboxIo.untrashKeybox(gone.token), { ok: true, name: "keybox.xml" });
  assert.equal(fs.readFileSync(at("keybox.xml"), "utf8"), XML);
});

test("undo never overwrites a keybox imported under the same name since", async () => {
  fs.writeFileSync(at("keybox.xml"), XML);
  const gone = await keyboxIo.trashKeybox("keybox.xml");
  fs.writeFileSync(at("keybox.xml"), "newer");
  assert.equal((await keyboxIo.untrashKeybox(gone.token)).ok, false);
  assert.equal(fs.readFileSync(at("keybox.xml"), "utf8"), "newer");
  assert.equal(fs.existsSync(at("trash", gone.token)), true);
});

test("trash is erased one file at a time or all at once, and nothing else goes with it", async () => {
  fs.writeFileSync(at("a.xml"), XML);
  fs.writeFileSync(at("b.xml"), XML);
  fs.writeFileSync(at("config.json"), "{}");
  const a = await keyboxIo.trashKeybox("a.xml");
  await keyboxIo.trashKeybox("b.xml");
  await keyboxIo.eraseKeybox(a.token);
  assert.equal(fs.readdirSync(at("trash")).length, 1);
  await keyboxIo.emptyTrash();
  assert.deepEqual(fs.readdirSync(data), ["config.json"]);
});

test("a name can never leave the data directory", async () => {
  fs.writeFileSync(path.join(root, "outside.xml"), XML);
  for (const name of ["../outside.xml", "x/../../outside.xml", "$(id).xml", "a b.xml"]) await keyboxIo.trashKeybox(name);
  await keyboxIo.eraseKeybox("1-../../outside.xml");
  assert.equal(fs.existsSync(path.join(root, "outside.xml")), true);
});

test("reset reads the config the module ships, installed or waiting for a reboot", async () => {
  assert.equal((await configIo.loadDefault()).ok, false);
  const shipped = fs.readFileSync(new URL("../../config.default.json", import.meta.url), "utf8");
  for (const place of ["modules_update", "modules"]) {
    fs.rmSync(path.join(root, "modules_update"), { recursive: true, force: true });
    fs.mkdirSync(path.join(root, place, "teesim"), { recursive: true });
    fs.writeFileSync(path.join(root, place, "teesim", "config.default.json"), shipped);
    assert.deepEqual(await configIo.loadDefault(), { ok: true, config: JSON.parse(shipped) });
  }
});

test("palette answers are read whatever form Android prints them in", async () => {
  const { lookupColors, secureSetting } = await import("../js/bridge/shell.js");
  fs.mkdirSync(path.join(root, "bin"));
  const answers = 'case $4 in *a_1) echo "#ffb4c5ff";; *a_2) echo "#B4C5FF";; *a_3) echo "@17170495 -> #ff102030";; *) echo "Error: no such color #nope"; exit 1;; esac';
  fs.writeFileSync(path.join(root, "bin", "cmd"), "#!/bin/sh\n" + answers, { mode: 0o755 });
  fs.writeFileSync(path.join(root, "bin", "settings"), "#!/bin/sh\necho null", { mode: 0o755 });
  assert.deepEqual(await lookupColors(["a_1", "a_2", "a_3", "a_4"]), { a_1: "#b4c5ff", a_2: "#b4c5ff", a_3: "#102030" });
  assert.equal(await secureSetting("anything"), "");
});

test("a damaged config is set aside and never takes a good version's place", async () => {
  await configIo.save(configOf("first"));
  await configIo.save(configOf("second"));
  for (const bytes of ["\0".repeat(200), "", '{"version":1,"profi']) {
    fs.writeFileSync(at("config.json"), bytes);
    const damaged = await configIo.load();
    assert.equal(damaged.ok, false);
    assert.equal(damaged.raw.trim() === "", !bytes.startsWith("{"));
    const [good] = await configIo.listVersions();
    assert.deepEqual(Object.keys(good.config.profiles), ["first"]);
    assert.deepEqual(await configIo.save(good.config), { ok: true });
    assert.deepEqual(await configIo.load(), { ok: true, config: configOf("first") });
    assert.equal(fs.readdirSync(at("backups")).length, 1);
  }
  assert.equal(fs.readFileSync(at("config.damaged.json"), "utf8"), '{"version":1,"profi');
});

test("a save that cannot be written leaves the old config and nothing else behind", async () => {
  await configIo.save(configOf("kept"));
  fs.mkdirSync(path.join(root, "bin"));
  for (const tool of ["base64", "fsync"]) {
    fs.writeFileSync(path.join(root, "bin", tool), "#!/bin/sh\nexit 1", { mode: 0o755 });
    assert.equal((await configIo.save(configOf("lost"))).ok, false);
    assert.deepEqual(await configIo.load(), { ok: true, config: configOf("kept") });
    assert.deepEqual(fs.readdirSync(data).filter((name) => name.startsWith(".write")), []);
    fs.rmSync(path.join(root, "bin", tool));
  }
});

test("logs are saved with the daemon's report, or without it when it does not answer", async () => {
  const { saveLogs } = await import("../js/data/logs-io.js");
  const bin = (name, text) => fs.writeFileSync(path.join(root, "bin", name), "#!/bin/sh\n" + text, { mode: 0o755 });
  fs.mkdirSync(path.join(root, "bin"));
  fs.mkdirSync(at("log"));
  fs.mkdirSync(path.join(root, "modules", "other"), { recursive: true });
  fs.writeFileSync(path.join(root, "modules", "other", "disable"), "");
  fs.writeFileSync(at("admin.token"), "tok");
  fs.writeFileSync(at("config.json"), '{\n  "imei": "abc-imei",\n  "serial": "spoofed-serial",\n  "mode": "patch"\n}\n');
  fs.writeFileSync(at("log", "teesim.log"), "id 356938035643809 356938035643810 of R58M12ABCDE\nnot 1234567890123456\n");
  bin("getprop", '[ "$1" = ro.serialno ] && echo R58M12ABCDE || echo value');
  bin("logcat", "echo TEESimulator: hello; echo something else");

  const plain = await saveLogs();
  assert.match(plain.path, /^\/sdcard\/Download\/meowsimulator-logs-\d{8}-\d{6}\.txt$/);
  const text = fs.readFileSync(path.join(shared, "Download", path.basename(plain.path)), "utf8");
  assert.match(text, /id <hidden> <hidden> of <hidden>\nnot 1234567890123456/);
  assert.match(text, /other disable/);
  assert.match(text, /TEESimulator: hello/);
  assert.match(text, /"mode": "patch"/);
  assert.doesNotMatch(text, /imei|spoofed-serial|something else|R58M/);

  fs.writeFileSync(at("teesim-uds"), `#!/bin/sh
case $3 in /status*) echo '{"ok":true}';; /report*) n=\${3##*name=}; echo zip >"${data}/$n"; echo "{\\"ok\\":true,\\"path\\":\\"/data/adb/teesim/$n\\"}";; esac`, { mode: 0o755 });
  const full = await saveLogs();
  assert.match(full.path, /\.zip$/);
  assert.equal(fs.readFileSync(path.join(shared, "Download", path.basename(full.path)), "utf8"), "zip\n");
  assert.deepEqual(fs.readdirSync(data).filter((name) => name.endsWith(".zip")), []);
});
