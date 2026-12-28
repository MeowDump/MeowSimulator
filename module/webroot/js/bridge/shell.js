// The single command-assembly boundary — the shell-injection choke point.
//
// RULE FOR CONTRIBUTORS: this is the ONLY module in the app permitted to build a
// shell command string. Every privileged operation is expressed either as an
// argv passed to run() (which POSIX-quotes each element) or as a helper built on
// the base64 heredoc pattern in writeFileAtomic(). Never interpolate a value
// into a command anywhere else, and never add a second file that imports
// bridge/ksu.js. If a value can reach a command, it goes through the quoting
// here — so even a string that somehow slipped past a domain whitelist stays
// inert data, not code.

import { exec } from "./ksu.js";

// Module-owned paths. Never assembled from user input.
export const DIR = "/data/adb/teesim";
export const CONFIG = DIR + "/config.json";
export const HARVEST = DIR + "/harvested.json";
export const OVERRIDES = DIR + "/overrides.json";
export const BACKUPS = DIR + "/backups";
export const TRASH = DIR + "/trash";
export const DOWNLOADS = "/sdcard/Download";
const MODULES = "/data/adb/modules";
// The config this build ships. A module installed but not yet booted is still in the update folder.
export const DEFAULT_CONFIGS = ["/data/adb/modules/teesim", "/data/adb/modules_update/teesim"].map((dir) => dir + "/config.default.json");

// POSIX single-quote one token. Everything between single quotes is literal in
// the shell except a single quote itself, which we close-escape-reopen as '\''.
// Newlines and every metacharacter survive as data.
const q = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

// Run an argv array. Each element is quoted independently, so argv[0] is the
// program and the rest are inert arguments no matter what they contain.
export function run(argv) {
  return exec(argv.map(q).join(" "));
}

// Read a file's bytes as text. Absent file => empty string (cat writes nothing).
export async function readFile(path) {
  return (await run(["cat", path])).stdout;
}

// List the *.xml basenames in a directory (used for the keybox picker). The glob
// has to be expanded by the shell, so dir is quoted and dropped into an sh -c;
// the glob itself is a fixed literal, never user input.
export async function listXml(dir) {
  const r = await run(["sh", "-c", "ls -1 " + q(dir) + "/*.xml 2>/dev/null"]);
  return r.stdout
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((p) => p.split("/").pop());
}

// Run a fixed script. Values only ever arrive as positional parameters ($1, $2, ...), never as
// part of the script's own text.
async function script(text, ...args) {
  const r = await run(["sh", "-c", text, "sh", ...args]);
  return r.errno === 0 ? { ok: true, stdout: r.stdout || "" } : { ok: false, error: r.stderr || "exit " + r.errno, stdout: "" };
}

// Force a written file to storage before it is renamed into place. Without this, a phone that loses
// power right after a save can come back with the new name on a file full of zeros.
const FLUSH = `flush() { if command -v fsync >/dev/null; then fsync "$1"; else sync; fi; }
`;

const listOf = (r) => r.stdout.split("\n").map((s) => s.trim()).filter(Boolean);

// Copy a file into `dir` as `name`, unless it already matches the newest copy there, and keep only
// the newest `keep`. Names must sort by age.
export function archiveFile(path, dir, name, keep) {
  return script(
    FLUSH + `[ -s "$1" ] || exit 0
mkdir -p "$2" && chmod 0700 "$2" || exit 1
last=$(ls -1 "$2" | sort | tail -n 1)
[ -n "$last" ] && cmp -s "$1" "$2/$last" && exit 0
cp "$1" "$2/.new" && chmod 0600 "$2/.new" && flush "$2/.new" && mv -f "$2/.new" "$2/$3" || exit 1
ls -1 "$2" | sort -r | tail -n "+$4" | while read -r old; do rm -f "$2/$old"; done`,
    path, dir, name, String(keep + 1));
}

export async function copyFile(from, to) {
  const r = await run(["cp", "-f", from, to]);
  return r.errno === 0 ? { ok: true } : { ok: false, error: r.stderr || "copy failed" };
}

export async function listDir(dir) {
  return listOf(await script(`ls -1 "$1" 2>/dev/null || true`, dir));
}

// Copy then remove, rather than move: the daemon watches the data directory for deletions, and a
// file moved out of it is not reported as one.
export function moveOut(path, dir, name) {
  return script(`mkdir -p "$2" && chmod 0700 "$2" && cp "$1" "$2/$3" && chmod 0600 "$2/$3" && rm -f "$1"`, path, dir, name);
}

export function moveBack(from, to) {
  return script(`[ ! -e "$2" ] || { echo "a file with that name already exists" >&2; exit 1; }
mv "$1" "$2" && chmod 0644 "$2"`, from, to);
}

export function emptyTrash() {
  return run(["rm", "-rf", TRASH]);
}

// Write a file for the user into shared storage, then read it back: the caller reports the path as
// saved, so it has to be there.
export async function exportFile(name, text) {
  const path = DOWNLOADS + "/" + name;
  const marker = "TEESIM_EOF_" + Math.random().toString(36).slice(2);
  const b64 = btoa(unescape(encodeURIComponent(text)));
  const r = await exec(
    "mkdir -p " + q(DOWNLOADS) + " && base64 -d > " + q(path) + " <<'" + marker + "'\n" + b64 + "\n" + marker + "\n");
  if (r.errno !== 0) return { ok: false, error: r.stderr || "write failed" };
  if ((await readFile(path)).trimEnd() !== text.trimEnd()) return { ok: false, error: "the file could not be verified" };
  return { ok: true, path };
}

// Move a file into shared storage, checking the copy before the original goes.
export async function moveToDownloads(from, name) {
  const r = await script(`mkdir -p "$2" && cp "$1" "$2/$3" && cmp -s "$1" "$2/$3"
result=$?
rm -f "$1"
exit $result`, from, DOWNLOADS, name);
  return r.ok ? { ok: true, path: DOWNLOADS + "/" + name } : r;
}

// What can be collected with no daemon to ask: its last logs, what Android logged about it, and
// the config, all without the lines and values that name this device.
export async function saveBasicLogs(name) {
  const r = await script(`mkdir -p "$3" || exit 1
serial=$(getprop ro.serialno | grep -xE '[A-Za-z0-9]{6,}' | grep -vix unknown)
{
echo "== The daemon did not answer, so this was collected without it"
for p in ro.product.manufacturer ro.product.model ro.build.version.release ro.build.version.sdk ro.build.version.security_patch ro.product.cpu.abi; do echo "$p=$(getprop $p)"; done
for m in "$2"/teesim "$2"_update/teesim; do [ -f "$m/module.prop" ] && echo "== $m" && cat "$m/module.prop" && ls "$m"; done
echo "== files"; ls -la "$1" "$1/log"
echo "== modules"; for m in "$2"/*; do echo "\${m##*/} $(ls "$m" | grep -xE 'disable|remove' | tr '\\n' ' ')"; done
echo "== config"; grep -vE '"(serial|meid|imei2?)"' "$1/config.json"
echo "== system log"; logcat -d -b main,system,crash | grep -iE 'teesim' | tail -n 3000
echo "== module log"; cat "$1/log/teesim.1.log" "$1/log/teesim.log"
} 2>&1 | sed -E -e 's/(^|[^0-9A-Za-z])[0-9]{15}([^0-9A-Za-z]|$)/\\1<hidden>\\2/g' -e 's/(^|[^0-9A-Za-z])[0-9]{15}([^0-9A-Za-z]|$)/\\1<hidden>\\2/g' -e "s/\${serial:-<no serial>}/<hidden>/g" >"$3/$4"
[ -s "$3/$4" ]`, DIR, MODULES, DOWNLOADS, name);
  return r.ok ? { ok: true, path: DOWNLOADS + "/" + name } : r;
}

// Current values of the framework color resources, as { name: "#rrggbb" }. Android 12 and later
// answer with the wallpaper palette; older releases have no such resources and answer nothing.
export async function lookupColors(names) {
  const r = await script(`for n in "$@"; do echo "$n $(cmd overlay lookup android "android:color/$n" 2>/dev/null)"; done`, ...names);
  const colors = {};
  for (const line of listOf(r)) {
    // A color that points at another prints as "@... -> #aarrggbb"; the last value is the real one.
    const m = /^(\w+) .*#(?:[0-9a-f]{2})?([0-9a-f]{6})\b[^#]*$/i.exec(line);
    if (m) colors[m[1]] = "#" + m[2].toLowerCase();
  }
  return colors;
}

// One secure system setting, or "" when it is not set.
export async function secureSetting(name) {
  const value = (await run(["settings", "get", "secure", name])).stdout.trim();
  return value === "null" ? "" : value;
}

// The mandated injection-safe write.
//
// The content is base64-encoded in JS and delivered through a quoted heredoc
// whose EOF marker contains underscores. base64's alphabet is [A-Za-z0-9+/=]
// plus newlines, so the body can never contain the marker and can never close
// the heredoc early or inject a command — the payload is never itself on the
// command line and is never an argv element. The temp file lives in the same
// directory as the target and is flushed before the final mv, a true atomic
// rename, so the existing file is only ever replaced wholesale (never
// half-written), even when the phone loses power.
export async function writeFileAtomic(path, text) {
  const b64 = btoa(unescape(encodeURIComponent(text))); // UTF-8 safe
  const rand = Math.random().toString(36).slice(2);
  const marker = "TEESIM_EOF_" + rand; // underscores => impossible in base64
  const tmp = DIR + "/.write.tmp." + rand;
  const r = await exec(
    FLUSH + "base64 -d > " + q(tmp) + " <<'" + marker + "' && chmod 0644 " + q(tmp) + " && flush " + q(tmp) + " && " +
    "mv -f " + q(tmp) + " " + q(path) + " || { rm -f " + q(tmp) + "; false; }\n" +
    b64 + "\n" + marker + "\n");
  return r.errno === 0 ? { ok: true } : { ok: false, error: r.stderr || "write failed" };
}

// Rename a file. Both paths are argv elements, so run() quotes them and mv only
// ever sees two inert operands — a name can never become a flag or a command.
export async function renameFile(from, to) {
  const r = await run(["mv", from, to]);
  return r.errno === 0 ? { ok: true } : { ok: false, error: r.stderr || "rename failed" };
}

// Remove a file. -f so a missing target is not an error; the path is a quoted
// argv element, never interpolated.
export async function deleteFile(path) {
  const r = await run(["rm", "-f", path]);
  return r.errno === 0 ? { ok: true } : { ok: false, error: r.stderr || "delete failed" };
}

// Read a system property's current value. An absent/unset property yields an empty string (getprop
// prints nothing). The name is a quoted argv element, never interpolated, and getprop is read-only.
export async function getProp(name) {
  return (await run(["getprop", name])).stdout.trim();
}

// Set a system property. We go through resetprop (KernelSU/APatch/Magisk all ship it) so a
// system-owned or persist.* property can be written where a plain setprop would be rejected by
// SELinux; we do NOT pass -n, so property_service re-triggers and live readers (keystore2, rkpd)
// observe the change. Falls back to `magisk resetprop` then `setprop`. Each token is a quoted argv
// element — a name or value can never become a flag or a second command. Returns { ok } / { ok:false, error }.
export async function setProp(name, value) {
  const attempts = [
    ["resetprop", name, value],
    ["magisk", "resetprop", name, value],
    ["setprop", name, value],
  ];
  let last = "";
  for (const argv of attempts) {
    const r = await run(argv);
    if (r.errno === 0) return { ok: true };
    last = r.stderr || ("exit " + r.errno);
  }
  return { ok: false, error: last || "no working resetprop/setprop" };
}
