// Saves the logs for a problem report into Download. The daemon packs and redacts them; when it does
// not answer, which is when logs matter most, a plainer file is collected without it.

import { DIR, moveToDownloads, saveBasicLogs } from "../bridge/shell.js";
import { fileStamp } from "./config-io.js";
import { keyAdmin } from "./keyadmin.js";

const ANSWER_MS = 4000;

async function daemonAnswers() {
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(false), ANSWER_MS); });
  const status = keyAdmin("status").then(() => true, () => false);
  return Promise.race([status, late]).finally(() => clearTimeout(timer));
}

// { ok: true, path } | { ok: false, error }
export async function saveLogs() {
  const name = "meowsimulator-logs-" + fileStamp();
  if (await daemonAnswers()) {
    try {
      const report = await keyAdmin("report", { dir: DIR, name: name + ".zip" });
      const moved = await moveToDownloads(report.path, name + ".zip");
      if (moved.ok) return moved;
      console.warn("[logs] could not move the report:", moved.error);
    } catch (error) {
      console.warn("[logs] the daemon could not write a report:", error);
    }
  }
  return saveBasicLogs(name + ".txt");
}
