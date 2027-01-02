// The System screen: daemon health, harvest summary, and the canary updater — the
// three "is the system healthy and current?" concerns on one read-mostly screen.
// Pure presentation: it renders from the state the controller hands it and emits
// every intent through `actions`. It never imports data/* or bridge/*; the update
// probe/install all happen in the controller through the daemon seam.
//
// renderSystem(mount, state, actions)
//   state = {
//     status,       // { daemonRunning, reachable, hookActive, hook, api, harvest, error? } | null
//     update,       // { installedVersion, currentCode, latest:{code,tag,name,notes,htmlUrl,commit,assets}|null, updateAvailable } | null
//     probed,       // true once the canary probe has resolved (else "checking")
//     variant,      // "release" | "debug" — the selected asset to flash
//     installing,   // true while a flash is in flight (Install disabled + progress)
//     installError, // string | null — surfaced as a .banner.error
//     notesOpen,    // "What's new" disclosure state
//   }
//   actions = { onInstall(), onSelectVariant(v), onToggleNotes() }

import { el, clear, disclosure, summaryRow } from "./dom.js";
import { renderMarkdown } from "./markdown.js";
import { t } from "./i18n.js";
import { transition } from "./motion.js";
import { badge } from "./shapes.js";
import { healthIssues } from "../domain/health.js";

export function renderSystem(mount, state, actions, slots = {}) {
  const healthMount = slots.healthMount || mount;
  const displayMount = slots.displayMount || mount;
  const harvestMount = slots.harvestMount || mount;
  if (!slots.healthMount && !slots.displayMount && !slots.harvestMount) clear(mount);

  place(healthMount, healthCard(state.status || null, state.keyboxSummary || null, actions), "health");
  place(displayMount, displayCard(state, actions), "display");
  place(harvestMount, harvestCard(state.status || null, actions), "harvest");
}

// Put a card in its slot, keeping it unfolded if the one it replaces was.
function place(slot, card, name) {
  const old = slot.querySelector(`[data-card="${name}"]`);
  tag(card, name).open = !!(old && old.open);
  if (old && old.isEqualNode(card)) return;
  transition(slot, () => { if (old) old.replaceWith(card); else slot.appendChild(card); });
}

export function renderUpdatePanel(mount, state, actions) {
  if (mount) transition(mount, () => drawUpdatePanel(mount, state, actions));
}

function drawUpdatePanel(mount, state, actions) {
  clear(mount);
  // The updater is an actionable notice, not a permanent status card. Keep it
  // completely out of the layout until a completed probe confirms an installable update.
  const available = !!(state && state.probed && state.update &&
    state.update.latest && state.update.updateAvailable === true);
  if (!available) return;
  mount.appendChild(tag(updateCard(state, actions), "update"));
}

// Patch ONLY the health + harvest cards from a fresh status snapshot, leaving the
// interactive Update card (and any open disclosure / variant choice / focus) exactly
// as it is. The 5 s health poll calls this instead of renderSystem so it never tears
// down the updater. The harvest card is skipped while one of its override inputs is
// focused, so a re-render never wipes a value mid-edit. Returns false when the screen
// hasn't been fully rendered yet (e.g. probed on boot before it's shown), so the caller
// can fall back to a full render.
export function refreshHealth(mount, status, actions, slots = {}, keyboxSummary = null) {
  const healthMount = slots.healthMount || mount;
  const harvestMount = slots.harvestMount || mount;
  const oldHealth = healthMount.querySelector('[data-card="health"]');
  const oldHarvest = harvestMount.querySelector('[data-card="harvest"]');
  if (!oldHealth || !oldHarvest) return false;
  const wasHealthOpen = oldHealth.open;
  const nextHealth = tag(healthCard(status, keyboxSummary, actions), "health");
  nextHealth.open = wasHealthOpen;
  if (!oldHealth.isEqualNode(nextHealth)) transition(healthMount, () => oldHealth.replaceWith(nextHealth));
  const active = document.activeElement;
  const editing = active && active.tagName === "INPUT" && oldHarvest.contains(active);
  if (!editing) {
    const wasOpen = oldHarvest.open;
    const nextHarvest = tag(harvestCard(status, actions), "harvest");
    nextHarvest.open = wasOpen;
    if (!oldHarvest.isEqualNode(nextHarvest)) oldHarvest.replaceWith(nextHarvest);
  }
  return true;
}

// Stamp a card's slot marker so the health-only patch path can find and swap it.
function tag(card, name) {
  card.setAttribute("data-card", name);
  return card;
}

// --- display preferences -------------------------------------------------
function displayToggle(id, label, help, enabled, onToggle) {
  return el("div", { class: "toggle-row" }, [
    el("label", { class: "toggle-main", for: id }, [
      el("span", { class: "field-label", text: label }),
      el("span", { class: "field-help", text: help }),
    ]),
    el("span", { class: "switch" }, [
      el("input", {
        id, type: "checkbox", class: "switch-input", checked: enabled, role: "switch",
        "aria-checked": enabled ? "true" : "false",
        onchange: (event) => onToggle(event.target.checked, event.target),
      }),
      el("span", { class: "switch-track", "aria-hidden": "true" }, [el("span", { class: "switch-thumb" })]),
    ]),
  ]);
}

function displayCard({ fullScreen, wallpaperColors }, actions) {
  const card = el("details", { class: "card display-disclosure" });
  card.appendChild(summaryRow("display-summary", "fullscreen", "pink", [
    el("span", { class: "summary-title", text: "Display" }),
  ]));
  card.appendChild(el("div", { class: "display-content" }, [
    displayToggle("display-fullscreen-toggle", "Full screen",
      "Hide the Android status and navigation bars while using MeowSimulator.",
      !!fullScreen, (on) => actions.onToggleFullScreen(on)),
    displayToggle("display-wallpaper-toggle", "Monet theme",
      "Use the colors Android picked from your wallpaper instead of violet.",
      !!wallpaperColors, (on, input) => actions.onToggleWallpaperColors(on, input)),
  ]));
  return card;
}

// --- system dashboard -----------------------------------------------------
const UNUSABLE = new Set(["revoked", "expired", "invalid"]);

// What the folded dashboard says about the keyboxes, or null when none has a problem.
function keyboxWarning(files, validity) {
  const bad = files.filter((name) => validity[name] && UNUSABLE.has(validity[name].status));
  if (!bad.length) return null;
  const what = bad.every((name) => validity[name].status === "revoked") ? "revoked" : "not usable";
  return {
    all: bad.length === files.length,
    text: files.length === 1 ? "Keybox " + what : `${bad.length} of ${files.length} keyboxes ${what}`,
  };
}

// One problem is named right on the folded card, more are counted.
function issueHeadline(issues) {
  if (issues.length > 1) return el("span", { text: `${issues.length} problems found` });
  const [{ profile, text }] = issues;
  return el("span", {}, profile ? [el("bdi", {}, [profile]), ": ", t(text)] : [t(text)]);
}

function issueRow({ profile, text, note }) {
  return el("div", { class: "dashboard-service-row" }, [
    el("div", { class: "dashboard-service-copy" }, [
      profile ? el("strong", {}, [profile]) : el("strong", { text }),
      profile ? el("span", { class: "dashboard-issue-text", text }) : null,
      el("span", { class: "dashboard-service-detail", text: note }),
    ]),
  ]);
}

function healthCard(status, keyboxSummary, actions) {
  const reachable = !!(status && status.reachable !== false);
  const files = keyboxSummary && Array.isArray(keyboxSummary.files) ? keyboxSummary.files : [];
  const validity = keyboxSummary && keyboxSummary.validity ? keyboxSummary.validity : {};
  const warning = keyboxWarning(files, validity);
  const issues = reachable ? healthIssues(status.config, keyboxSummary) : [];
  const healthy = !!(status && status.daemonRunning && status.hookActive && reachable) && !issues.length && !(warning && warning.all);
  const overall = !status ? "Checking" : healthy ? "Healthy" : (reachable ? "Attention needed" : "Unavailable");
  const overallClass = !status ? "pending" : healthy ? "ok" : (reachable ? "warn" : "off");
  const card = el("details", { class: "card health-card system-dashboard" });
  card.dataset.tone = overallClass;

  const summary = el("summary", { class: "dashboard-summary" }, [
    badge({ icon: !status || healthy ? "health" : "alert" }, { name: "cookie9", cls: "dashboard-badge" }),
    el("span", { class: "dashboard-summary-copy" }, [
      el("strong", { text: "System dashboard" }),
      issues.length ? issueHeadline(issues) : el("span", { text: warning ? warning.text : "Device and keybox health" }),
    ]),
    el("span", { class: "dashboard-overall " + overallClass, text: overall }),
    el("span", { class: "chevron-down", "aria-hidden": "true" }),
  ]);
  card.appendChild(summary);

  const body = el("div", { class: "dashboard-content" });
  if (issues.length) {
    body.appendChild(el("section", { class: "dashboard-section" }, [
      el("div", { class: "dashboard-section-heading" }, [el("strong", { text: "Problems" })]),
      el("div", { class: "dashboard-service-list" }, issues.map(issueRow)),
    ]));
  }
  const services = el("section", { class: "dashboard-section" }, [
    el("div", { class: "dashboard-section-heading" }, [
      el("strong", { text: "Services" }),
    ]),
  ]);
  const serviceList = el("div", { class: "dashboard-service-list" });
  const addService = (label, value, detail, tone = "ok") => {
    serviceList.appendChild(el("div", { class: "dashboard-service-row" }, [
      el("div", { class: "dashboard-service-copy" }, [
        el("strong", { text: label }),
        el("span", { class: "dashboard-service-detail", text: detail || "" }),
      ]),
      el("span", { class: "dashboard-service-value is-" + tone, text: value }),
    ]));
  };

  if (!status) {
    addService("Daemon", "Checking", "Waiting for device status", "pending");
  } else {
    addService(
      "Daemon",
      status.daemonRunning ? "Running" : "Stopped",
      reachable ? (status.api ? "API " + status.api : "Daemon service") : "Status endpoint unavailable",
      status.daemonRunning && reachable ? "ok" : "off",
    );
    addService(
      "Interceptor",
      status.hookActive ? "Active" : (status.daemonRunning ? "Not attached" : "Inactive"),
      status.hook ? "Hook " + status.hook : "Runtime hook",
      status.hookActive ? "ok" : "off",
    );
    addService(
      "Connection",
      reachable ? "Connected" : "Disconnected",
      reachable ? "Status endpoint responding" : (status.error || "Daemon not responding"),
      reachable ? "ok" : "off",
    );
  }
  services.appendChild(serviceList);
  body.appendChild(services);

  const keyboxSection = el("section", { class: "dashboard-section dashboard-keybox-section" }, [
    el("div", { class: "dashboard-section-heading" }, [
      el("strong", { text: "Keybox status" }),
    ]),
  ]);

  if (!files.length) {
    keyboxSection.appendChild(el("p", {
      class: "dashboard-empty",
      text: keyboxSummary ? "No keyboxes imported" : "Checking keybox inventory…",
    }));
  } else {
    const list = el("div", { class: "dashboard-keybox-table" }, [
      el("div", { class: "dashboard-keybox-row dashboard-keybox-header", role: "row" }, [
        el("span", { role: "columnheader", text: "File" }),
        el("span", { role: "columnheader", text: "Expires" }),
        el("span", { role: "columnheader", text: "Status" }),
      ]),
    ]);
    for (const name of files) {
      const result = validity[name] || null;
      const status = result ? result.status : (keyboxSummary.validityLoading ? "checking" : "unknown");
      const label = status === "revoked" ? "Banned"
        : status === "valid" ? "Valid"
        : status === "expired" ? "Expired"
        : status === "invalid" ? "Invalid"
        : status === "checking" ? "Checking…"
        : "Unverified";
      const expiry = result && result.expiry ? result.expiry : "Unknown";
      list.appendChild(el("div", { class: "dashboard-keybox-row", role: "row" }, [
        el("span", { class: "dashboard-keybox-file", role: "cell", text: name }),
        el("span", { class: "dashboard-keybox-expiry", role: "cell", text: expiry }),
        el("span", { role: "cell" }, [
          el("span", {
            class: "dashboard-keybox-status dashboard-keybox-status--" + status,
            text: label,
          }),
        ]),
      ]));
    }
    keyboxSection.appendChild(list);
  }
  body.appendChild(keyboxSection);

  if (status && !reachable) {
    body.appendChild(el("p", { class: "dashboard-error-text", text: status.error || "The daemon status endpoint is unavailable." }));
  }
  body.appendChild(el("section", { class: "dashboard-section" }, [
    el("div", { class: "dashboard-section-heading" }, [
      el("strong", { text: "Logs" }),
    ]),
    el("div", { class: "dashboard-logs" }, [
      el("span", { text: "Found a problem? Save the logs and send the file to the developer." }),
      el("button", { class: "btn small", type: "button", text: "Save logs", onclick: () => actions.onSaveLogs() }),
    ]),
  ]));
  card.appendChild(body);
  return card;
}

// --- harvest summary -----------------------------------------------------
// A deliberately honest dump of the device state the daemon harvested, split into two groups.
// "Captured" is ONLY what the real TEE key generation actually reported (raw, never overwritten): the
// verified-boot key/hash — shown even when all-zero — lock/boot state, patch and OS levels, security
// levels, versions, and the device ids the leaf actually carried. A captured value that we do not present
// (it has a fabricated counterpart) is struck + red. "Fabricated" is the layer we present on top: values
// forced for attestation (deviceLocked, Verified), ids read from the OS because the leaf omits them, and,
// on a device with no working hardware, a synthesized level/version.
//
// The fabricated values the user may edit (synthesized level/version, and an all-zero verified-boot
// key/hash) get an inline editor; the rest are read-only. Ids are shown but not editable
// here — spoofing an id is a per-profile concern in the profile editor (that is what "override" means).
//
// The harvest level the user last selected, kept across the status poll so a StrongBox click doesn't snap
// back to TrustedEnvironment a few seconds later.
let harvestMode = "tee";

function harvestCard(status, actions = {}) {
  const h = status && status.harvest;
  const card = el("details", { class: "card harvest-disclosure" });
  card.appendChild(summaryRow("harvest-summary", "harvest", "green", [
    el("h2", { class: "summary-title", text: "Harvest" }),
  ]));
  if (!status) { card.appendChild(el("p", { class: "muted harvest-content", text: "Checking…" })); return card; }
  if (!h) { card.appendChild(el("p", { class: "muted harvest-content", text: "No harvest record yet." })); return card; }

  const failed = !!h.harvestFailed;
  // overrides: { field: { value, source, editable, userEdited } }. `value` is the machine form (level
  // integer, "true", hex); the display formatting per field happens in fmtOverrideValue.
  const overrides = (h.overrides && typeof h.overrides === "object" && !Array.isArray(h.overrides)) ? h.overrides : {};
  const sbAvailable = !!h.strongBoxAvailable;
  const modes = [
    { key: "tee", label: "TrustedEnvironment" },
    { key: "strongbox", label: "StrongBox" },
  ];
  if (failed || !modes.some((m) => m.key === harvestMode)) harvestMode = "tee";
  const chipEls = modes.map((m) =>
    el("button", { class: "seg", type: "button", text: m.label, onclick: () => select(m.key) }),
  );
  const content = el("div", { class: "harvest-content" });
  if (!failed) content.appendChild(el("div", { class: "segmented segmented-block", role: "group" }, chipEls));

  const body = el("div", { class: "harvest-body" });
  // Captured is chip-dependent (StrongBox reads a different level), so it is rebuilt on every chip click.
  // The Overrides group does not depend on the chip and holds the edit inputs, so it is built once and
  // left untouched — a chip click never tears down a value being typed.
  const capturedBox = el("div", { class: "kv-group" });
  if (!failed) body.appendChild(capturedBox);
  content.appendChild(body);
  card.appendChild(content);

  function select(m) {
    harvestMode = m;
    modes.forEach((mode, i) => {
      chipEls[i].classList.toggle("on", mode.key === m);
      chipEls[i].setAttribute("aria-pressed", mode.key === m ? "true" : "false");
    });
    renderCaptured();
  }

  function renderCaptured() {
    capturedBox.replaceChildren();
    const sb = harvestMode === "strongbox";
    capturedBox.appendChild(el("h3", { text: "Captured" }));
    const rows = el("div", { class: "kv-list" });
    // Show ONLY genuinely captured values. A field the leaf did not carry (null/undefined/empty) gets no
    // row at all — never a placeholder. Every value passed here is the raw capture. A
    // value that has a fabricated counterpart (it is what the device reported but NOT what we present) is
    // struck + red; the value we present for it shows in the Fabricated group below.
    const add = (label, val, presentedAs = label) => {
      if (val != null && val !== "") rows.appendChild(kvRow(label, String(val), overrides[presentedAs] != null));
    };

    add("verifiedBootState", h.verifiedBootState == null ? null : named(h.verifiedBootState) + " (" + h.verifiedBootState + ")");
    add("deviceLocked", h.deviceLocked == null ? null : String(h.deviceLocked));
    if (h.verifiedBootKey) hexRow(rows, "verifiedBootKey", h.verifiedBootKey, overrides["verifiedBootKey"] != null);
    if (h.verifiedBootHash) hexRow(rows, "verifiedBootHash", h.verifiedBootHash, overrides["verifiedBootHash"] != null);
    add("osVersion", h.osVersion);
    add("osPatchLevel", h.osPatchLevel);
    add("vendorPatchLevel", h.vendorPatchLevel);
    add("bootPatchLevel", h.bootPatchLevel);
    // The device has one real captured level. StrongBox reads level 2 only when it actually works;
    // otherwise it shows the captured level. Only render when the level was actually captured.
    const sbReal = sb && sbAvailable;
    add("attestationSecurityLevel", h.attestationSecurityLevel == null ? null : secLevel(sbReal ? 2 : h.attestationSecurityLevel));
    add("keymasterSecurityLevel", h.keymasterSecurityLevel == null ? null : secLevel(sbReal ? 2 : h.keymasterSecurityLevel));
    if (sbReal) add("attestationVersion", h.strongBoxAttestationVersion, "strongBoxAttestationVersion");
    else add("attestationVersion", h.attestationVersion);
    add("keymasterVersion", h.keymasterVersion);
    if (h.moduleHash) hexRow(rows, "moduleHash", h.moduleHash, overrides["moduleHash"] != null);
    // Device identity — only the ids the TEE actually attested (serial/imei are usually absent, and now
    // shown under Overrides as supplements rather than falsely claimed here).
    for (const key of ["brand", "device", "product", "manufacturer", "model", "serial", "imei", "meid", "imei2"]) {
      if (h[key]) add(key, h[key]);
    }
    if (h.harvestedAt) add("harvestedAt", fmtTime(h.harvestedAt));
    capturedBox.appendChild(rows);
  }

  if (!failed) select(harvestMode);
  const ov = overridesGroup(overrides, actions);
  if (ov) body.appendChild(ov);
  return card;
}

// The Fabricated group: every field we present in place of (or absent from) the raw capture.
// Editable ones (synthesized level/version, all-zero boot key/hash) get an inline editor.
function overridesGroup(overrides, actions) {
  const fields = ORDER.filter((f) => overrides[f]).concat(
    Object.keys(overrides).filter((f) => !ORDER.includes(f)),
  );
  if (!fields.length) return null;
  const box = el("div", { class: "kv-group" });
  box.appendChild(el("h3", { text: "Fabricated" }));
  const rows = el("div", { class: "kv-list" });
  for (const field of fields) rows.appendChild(overrideRow(field, overrides[field], actions));
  box.appendChild(rows);
  return box;
}

// A stable, readable order for the override rows (unknown fields fall to the end).
const ORDER = [
  "deviceLocked", "verifiedBootState", "verifiedBootKey", "verifiedBootHash",
  "attestationSecurityLevel", "keymasterSecurityLevel", "attestationVersion", "keymasterVersion",
  "strongBoxAttestationVersion",
  "moduleHash", "osVersion", "osPatchLevel", "vendorPatchLevel", "bootPatchLevel",
  // The identity tail, in the order the Captured group lists it, so a supplemented id (one read
  // from a system property because the leaf carried none) sits with the other ids instead of
  // dangling past the end of the list.
  "brand", "device", "product", "manufacturer", "model",
  "serial", "imei", "imei2", "meid",
];

const HEX_FIELDS = new Set(["verifiedBootKey", "verifiedBootHash", "moduleHash"]);

function overrideRow(field, o, actions) {
  const label = el("span", { class: "kv-label" }, [field]);

  if (!o.editable) {
    const val = el("span", { class: "kv-val" + (HEX_FIELDS.has(field) ? " mono kv-hex" : ""), text: fmtOverrideValue(field, o.value) });
    return el("div", { class: "kv" + (HEX_FIELDS.has(field) ? " kv-stack" : "") }, [label, val]);
  }

  // Editable: an inline editor + Save, and Reset (revert to the computed default) when user-edited.
  const input = editorFor(field, o.value);
  const save = el("button", {
    class: "btn small", type: "button",
    text: "Save",
    onclick: () => actions.onSaveOverride && actions.onSaveOverride(field, String(input.value).trim()),
  });
  const reset = o.userEdited
    ? el("button", { class: "linklike small", type: "button", text: "reset", onclick: () => actions.onResetOverride && actions.onResetOverride(field) })
    : null;
  return el("div", { class: "kv kv-stack" }, [label, el("div", { class: "ov-edit" }, [input, save, reset])]);
}

// The right input for an editable field: a level picker, a version number, or a 64-hex boot value.
function editorFor(field, value) {
  if (field === "attestationSecurityLevel" || field === "keymasterSecurityLevel") {
    const sel = el("select", { class: "ov-input" });
    for (const [n, name] of [[0, "Software"], [1, "TrustedEnvironment"], [2, "StrongBox"]]) {
      const opt = el("option", { value: String(n), text: name + " (" + n + ")" });
      if (String(n) === String(value)) opt.selected = true;
      sel.appendChild(opt);
    }
    return sel;
  }
  if (HEX_FIELDS.has(field)) {
    return el("input", { class: "ov-input mono", type: "text", value: value || "", maxlength: "64",
      spellcheck: "false", autocapitalize: "none", placeholder: "64 hex chars" });
  }
  return el("input", { class: "ov-input", type: "number", inputmode: "numeric", value: value || "" });
}

// Display formatting for an override's machine value, by field.
function fmtOverrideValue(field, value) {
  if (value == null || value === "") return "Unknown";
  if (field === "verifiedBootState") return named(Number(value)) + " (" + value + ")";
  if (field === "attestationSecurityLevel" || field === "keymasterSecurityLevel") return secLevel(Number(value));
  return String(value);
}

function secLevel(n) {
  if (n == null || Number.isNaN(n)) return "Unknown";
  const names = ["Software", "TrustedEnvironment", "StrongBox"];
  return (typeof n === "number" && names[n] ? names[n] : String(n)) + " (" + n + ")";
}

function kvRow(label, val, replaced) {
  return el("div", { class: "kv" + (replaced ? " kv-replaced" : "") }, [
    el("span", { class: "kv-label", text: label }),
    el("span", { class: "kv-val", text: val }),
  ]);
}

// A verified-boot key / hash / module hash: hex in the record already, shown wrapping so the raw
// bytes are visible. An all-zero value is flagged (it is what an unlocked device reports, and worth
// spotting). `replaced` struck + red when it has a fabricated counterpart.
function hexRow(rows, label, hex, replaced) {
  const allZero = hex && /^0+$/i.test(hex);
  const flag = allZero ? el("span", { class: "chip warn small", text: "all zero" }) : null;
  rows.appendChild(el("div", { class: "kv kv-stack" + (replaced ? " kv-replaced" : "") }, [
    el("span", { class: "kv-label" }, [label, flag]),
    el("span", { class: "mono kv-hex", text: hex || "Unknown" }),
  ]));
}

function fmtTime(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return "Unknown";
  try { return new Date(n).toLocaleString(); } catch { return String(ms); }
}

// --- canary updater ------------------------------------------------------
function updateCard(s, actions) {
  const { update, variant, installing, installError, notesOpen } = s;
  const latest = update && update.latest;
  const card = el("section", { class: "card update-card update-card-minimal" });
  const installButton = el("button", {
    class: "btn primary update-install-btn", type: "button",
    text: installing ? "Installing…" : "Install", disabled: installing,
    onclick: () => actions.onInstall(),
  });

  card.appendChild(el("div", { class: "update-minimal-head" }, [
    badge({ icon: "update" }, { name: "cookie12", cls: "update-badge" }),
    el("div", { class: "update-minimal-copy" }, [
      el("strong", { class: "update-minimal-title", text: "Update available" }),
      el("span", { class: "update-minimal-version mono", text: "canary-" + ((latest && latest.code) || "?") }),
      latest && latest.name ? el("span", { class: "update-minimal-name", text: latest.name }) : null,
    ]),
    installButton,
  ]));

  card.appendChild(disclosure(el("span", { text: "Release details" }), el("div", { class: "update-details" }, [
    el("div", { class: "field" }, [
      el("span", { class: "field-label", text: "Build variant" }),
      segmented(variant, ["release", "debug"], actions.onSelectVariant, installing),
    ]),
    ...whatsNew(latest || {}),
    el("p", { class: "muted small update-flash-note", text: installing
      ? "Downloading and flashing…"
      : "The selected build will replace the current module." }),
  ]), { open: notesOpen, onToggle: actions.onToggleNotes, id: "sys-update-details" }));

  if (installError) {
    card.appendChild(el("div", { class: "banner error" }, [
      el("strong", { text: "Install failed" }),
      el("div", { class: "muted small", text: installError }),
    ]));
  }
  return card;
}

const REPO_URL = "https://github.com/MeowDump/MeowSimulator";

function whatsNew(latest) {
  const nodes = [];
  if (latest.tag) nodes.push(el("div", { class: "muted small mono", text: latest.tag }));
  // Links to inspect the build on GitHub: the exact commit and the release page.
  const links = [];
  if (latest.commit) {
    links.push(el("a", { class: "linklike mono small", href: REPO_URL + "/commit/" + latest.commit,
      target: "_blank", rel: "noreferrer", text: "commit " + String(latest.commit).slice(0, 7) }));
  }
  if (latest.htmlUrl) {
    links.push(el("a", { class: "linklike small", href: latest.htmlUrl, target: "_blank", rel: "noreferrer", text: "release page ↗" }));
  }
  if (links.length) nodes.push(el("div", { class: "update-links" }, links));
  if (latest.notes) nodes.push(el("div", { class: "notes small md" }, renderMarkdown(latest.notes)));
  const assets = Array.isArray(latest.assets) ? latest.assets : [];
  if (assets.length) {
    nodes.push(el("div", { class: "muted small", text: "Assets" }));
    nodes.push(el("ul", { class: "asset-list" }, assets.map((a) =>
      el("li", { class: "asset-row" }, [
        el("span", { class: "mono small", text: a.name || "(unnamed)" }),
        el("span", { class: "muted small", text: humanSize(a.size) }),
      ]))));
  }
  if (!nodes.length) nodes.push(el("p", { class: "muted small", text: "No release notes." }));
  return nodes;
}

// --- small shared bits ---------------------------------------------------
function segmented(value, options, onSelect, disabled) {
  return el("div", { class: "segmented", role: "group", "aria-label": "Build variant" },
    options.map((opt) => el("button", {
      "data-key": "variant:" + opt, type: "button", class: "seg" + (opt === value ? " on" : ""),
      "aria-pressed": opt === value ? "true" : "false", disabled: !!disabled,
      text: opt.charAt(0).toUpperCase() + opt.slice(1),
      onclick: () => onSelect(opt),
    })));
}

function humanSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let v = n, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return (i === 0 ? v : v.toFixed(1)) + " " + units[i];
}

// verifiedBootState is 0 Verified, 1 SelfSigned, 2 Unverified, 3 Failed.
function named(state) {
  const names = ["Verified", "SelfSigned", "Unverified", "Failed"];
  if (state == null) return null;
  return typeof state === "number" && names[state] ? names[state] : String(state);
}
