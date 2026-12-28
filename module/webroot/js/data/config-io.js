// Disk <-> plain-object adapter for config.json. No validation of field values
// (that is domain/validate.js) and no DOM. This is the only module that knows
// the config lives at a path and how it is serialized; everything above it works
// with a plain JS object.

import { BACKUPS, CONFIG, DEFAULT_CONFIGS, DIR, archiveFile, copyFile, exportFile, listDir, listXml, readFile, writeFileAtomic } from "../bridge/shell.js";

const KEEP_VERSIONS = 5;
const DAMAGED = DIR + "/config.damaged.json";
const VERSION_RE = /^config-(\d{13})\.json$/;

// Load and structurally sanity-check config.json.
//   { ok: true,  config }        - a plain object with version 1 and a profiles map
//   { ok: false, error, raw }    - missing, empty, unparseable, or wrong shape
//
// The anti-corruption guarantee lives here: on any ok:false the caller must NOT
// write, so a file we could not understand is never overwritten. `raw` is the
// bytes we saw, handed back so the caller can tell "empty/missing" (offer to
// seed) from "there is content we refuse to clobber".
export async function load() {
  // Storage that lost a write hands back zeros: a file of nothing else is an empty one.
  const raw = ((await readFile(CONFIG)) || "").replace(/\0/g, "");

  if (raw.trim() === "") {
    return { ok: false, error: "No config.json found (or it is empty).", raw };
  }
  return parse(raw);
}

// The configuration the module installs on a new phone.
export async function loadDefault() {
  for (const path of DEFAULT_CONFIGS) {
    const parsed = parse((await readFile(path)) || "");
    if (parsed.ok) return parsed;
  }
  return { ok: false, error: "The default configuration could not be read." };
}

function parse(raw) {
  let config;
  try {
    config = JSON.parse(raw);
  } catch (e) {
    return { ok: false, error: "config.json is not valid JSON: " + e.message, raw };
  }

  if (!config || typeof config !== "object" || Array.isArray(config)) {
    return { ok: false, error: "config.json root must be a JSON object.", raw };
  }
  if (config.version !== 1) {
    return { ok: false, error: "Unsupported config version (expected 1).", raw };
  }
  if (!config.profiles || typeof config.profiles !== "object" || Array.isArray(config.profiles)) {
    return { ok: false, error: "config.json is missing a profiles object.", raw };
  }

  return { ok: true, config };
}

// The time, as part of a file name.
export const fileStamp = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");

const serialize = (config) => JSON.stringify(config, null, 2) + "\n";

// Serialize and atomically write, keeping the version being replaced. Pretty-printed so the file
// stays human-diffable. A failed backup is logged and never blocks the save. A file that cannot be
// read is set aside instead, so it never takes the place of a good version.
//   { ok: true } | { ok: false, error }
export async function save(config) {
  const current = await load();
  let kept = { ok: true };
  if (current.ok) kept = await archiveFile(CONFIG, BACKUPS, "config-" + Date.now() + ".json", KEEP_VERSIONS);
  else if (current.raw.trim()) kept = await copyFile(CONFIG, DAMAGED);
  if (!kept.ok) console.warn("[config] could not keep the previous version:", kept.error);
  return writeFileAtomic(CONFIG, serialize(config));
}

// The kept versions, newest first: [{ savedAt, config }]. Unreadable ones are skipped.
export async function listVersions() {
  const names = (await listDir(BACKUPS)).filter((name) => VERSION_RE.test(name)).sort().reverse();
  const versions = await Promise.all(names.map(async (name) => {
    const parsed = parse((await readFile(BACKUPS + "/" + name)) || "");
    return parsed.ok ? { savedAt: Number(VERSION_RE.exec(name)[1]), config: parsed.config } : null;
  }));
  return versions.filter(Boolean);
}

// Save a copy where the user can find it. { ok: true, path } | { ok: false, error }
export function exportConfig(config) {
  return exportFile("meowsimulator-config-" + fileStamp() + ".json", serialize(config));
}

// The keybox files the picker can choose from: every *.xml under /data/adb/teesim.
export async function listKeyboxes() {
  return listXml(DIR);
}
