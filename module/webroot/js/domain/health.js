// What stops the module from doing its job, worked out from the daemon's /status and the keybox
// checks. No UI or transport dependencies.

const VALUE_LABELS = { mode: "Operation mode", verifiedBootHash: "Verified boot hash" };

const TEXT = {
  "keybox-none": () => "No keybox selected",
  "keybox-missing": (p) => `${p.detail} is missing`,
  "keybox-damaged": (p) => `${p.detail} can't be read`,
  "value": (p) => `${VALUE_LABELS[p.detail] || p.detail} has a wrong value`,
  "apps-none": () => "No apps selected",
  "app-invalid": (p) => `${p.detail} is not a valid app`,
  "app-taken": (p) => `${p.detail} already belongs to profile ${p.other}`,
  "properties-taken": (p) => `System properties are already set by profile ${p.other}`,
};

const CONFIG_TEXT = {
  "config-missing": "config.json is missing",
  "config-damaged": "config.json can't be read",
  "config-empty": "config.json has no profiles",
};

const NOTE = {
  off: "This profile is off until you fix it.",
  old: "Still running with its last working settings until you restart your phone.",
  part: "The rest of this profile still works.",
};

const KEYBOX_TEXT = {
  revoked: (name) => `${name} is revoked`,
  invalid: (name) => `${name} is not a valid keybox`,
};

// [{ profile, text, note }], worst first. `profile` is null for what concerns them all.
//   config   the daemon's { error, problems, active }, or null when it has not said
//   keyboxes { files, validity } from the keybox checks, or null before they ran
export function healthIssues(config, keyboxes) {
  const { error = "", problems = [], active = [] } = config || {};
  const { files = null, validity = {} } = keyboxes || {};
  const issues = [];
  if (error) {
    issues.push({
      profile: null,
      text: CONFIG_TEXT[error] || CONFIG_TEXT["config-damaged"],
      note: active.length ? "The last working configuration stays in use until you restart your phone." : "No profile is running.",
    });
  }
  const order = Object.keys(NOTE);
  for (const p of [...problems].sort((a, b) => order.indexOf(a.effect) - order.indexOf(b.effect))) {
    const text = TEXT[p.code] ? TEXT[p.code](p) : "This profile has an error in config.json";
    issues.push({ profile: p.profile, text, note: NOTE[p.effect] || NOTE.off });
  }
  const reported = new Set(problems.filter((p) => p.effect !== "part").map((p) => p.profile));
  for (const { profile, keybox } of active) {
    const result = validity[keybox];
    if (reported.has(profile) || !result || !KEYBOX_TEXT[result.status]) continue;
    issues.push({ profile, text: KEYBOX_TEXT[result.status](keybox), note: "Choose another keybox for this profile." });
  }
  if (!issues.length && files && !files.length) {
    issues.push({ profile: null, text: "No keyboxes imported", note: "Import an XML keybox to inspect and manage it here." });
  }
  return issues;
}
