// Moving apps between profiles. An app entry belongs to at most one profile, so giving it to one
// takes it from every other.
//
//   appsByProfile  { profileName: [entry, ...] }
//   picks          [{ entry, aliases }] where aliases are all the entries that select the same app
//   target         the profile that gets them, or null to leave them unassigned
// Returns a new map; lists that did not change keep their identity.
export function moveApps(appsByProfile, picks, target) {
  const next = {};
  for (const [name, apps] of Object.entries(appsByProfile)) {
    const taken = new Set(picks.flatMap((p) => p.aliases));
    if (name !== target) {
      next[name] = apps.some((e) => taken.has(e)) ? apps.filter((e) => !taken.has(e)) : apps;
      continue;
    }
    const add = picks.filter((p) => !p.aliases.some((e) => apps.includes(e))).map((p) => p.entry);
    next[name] = add.length ? apps.concat(add) : apps;
  }
  return next;
}
