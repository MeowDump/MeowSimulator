// The "Remote Key Provisioning (RKP)" section on the Keyboxes screen. It sits at the same title level as
// "Keyboxes": a panel-head with an h1.panel-title, then one card of rows, one per property the device
// defines (or that the user has deleted). Stateless — it renders from the rows the controller passes.
// Pure DOM through el(); all text is textContent, never innerHTML. It imports only ./dom.
//
// Each row is one of three kinds:
//   "active"  an rkp_only prop that is present  -> a trash button that deletes it (actions.del)
//   "deleted" an rkp_only prop the user deleted -> a Restore button that puts it back (actions.restore)
//   "toggle"  enable_rkpd                       -> an on/off switch (actions.toggle)
//
// renderRkpSection(host, state, actions)
//   state   = { rows }   rows = [{ key, name, label, help, kind, value?, on? }]
//   actions = { del(name), restore(name), toggle(name, on) }

import { el, clear, iconButton } from "./dom.js";
import { icon } from "./icons.js";
import { transition } from "./motion.js";

export function renderRkpSection(host, state, actions) {
  transition(host, () => drawRkp(host, state, actions));
}

function drawRkp(host, state, actions) {
  clear(host);
  const rows = (state && state.rows) || [];
  if (!rows.length) return; // no RKP properties on this device => no section

  // These knobs almost never need touching: the module already handles remote provisioning so the
  // keybox stays in effect. Deleting them is an escape hatch for the rare device where keybox
  // attestation explicitly fails — hence the calm, informational tone. Only shown while there is a
  // still-present rkp_only prop left to delete.
  const card = el("div", { class: "rkp-card rows" });
  if (rows.some((r) => r.kind === "active")) {
    card.appendChild(el("div", { class: "banner" }, [
      icon("info"),
      el("div", { class: "banner-text" }, [
        el("strong", { text: "Usually no changes are needed." }),
        el("div", { class: "small", text:
          "Remove these only if keybox attestation fails. Removed properties are reapplied on every boot until restored." }),
      ]),
    ]));
  }
  for (const r of rows) card.appendChild(rkpRow(r, actions));
  host.appendChild(card);
}

function rkpRow(r, actions) {
  if (r.kind === "toggle") return toggleRow(r, actions);
  if (r.kind === "deleted") return deletedRow(r, actions);
  return activeRow(r, actions);
}

// enable_rkpd — an iOS-style on/off switch.
function toggleRow(r, actions) {
  const id = "rkp-" + r.key;
  const input = el("input", {
    id, class: "switch-input", type: "checkbox", checked: r.on,
    role: "switch", "aria-checked": r.on ? "true" : "false",
    onchange: (e) => actions.toggle(r.name, e.target.checked),
  });
  const sw = el("span", { class: "switch" + (r.on ? " on" : "") }, [
    input,
    el("span", { class: "switch-track", "aria-hidden": "true" }, [el("span", { class: "switch-thumb" })]),
  ]);
  return el("div", { class: "field toggle-field" }, [
    el("div", { class: "toggle-row" }, [
      el("label", { class: "toggle-main", for: id }, [
        el("span", { class: "field-label", text: r.label }),
      ]),
      sw,
    ]),
  ]);
}

// A present rkp_only prop — a square trash button that deletes it.
function activeRow(r, actions) {
  const btn = iconButton("delete", "Delete " + r.name, () => actions.del(r.name), { cls: "danger" });
  return el("div", { class: "field toggle-field rkp-row" }, [
    el("div", { class: "toggle-row" }, [
      el("div", { class: "toggle-main" }, [
        el("span", { class: "field-label", text: r.label }),
        el("span", { class: "field-help", text: r.help }),
        el("span", { class: "field-help mono", text: r.name + " = " + r.value }),
      ]),
      btn,
    ]),
  ]);
}

// An rkp_only prop the user deleted — dimmed, with a "removed" chip and a Restore button. Restore
// puts back the value remembered at deletion; when the prop was already unset then (r.value is
// empty) there is no value to put back, so it only stops the re-removal.
function deletedRow(r, actions) {
  const help = r.value
    ? "Re-removed on every boot. Restore to set " + r.name + " back to \"" + r.value + "\"."
    : "Re-removed on every boot. It was already unset when removed, so Restore just stops that.";
  const btn = el("button", {
    class: "btn small ghost", type: "button",
    title: "Restore " + r.name, "aria-label": "Restore " + r.name,
    onclick: () => actions.restore(r.name),
    text: "Restore",
  });
  return el("div", { class: "field toggle-field rkp-row deleted" }, [
    el("div", { class: "toggle-row" }, [
      el("div", { class: "toggle-main" }, [
        el("span", { class: "field-label", text: r.label }),
        el("span", { class: "field-help", text: help }),
        el("span", { class: "chip warn small", text: "removed" }),
      ]),
      btn,
    ]),
  ]);
}
