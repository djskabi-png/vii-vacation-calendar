type AmenityGroup = { title?: string; items: readonly string[] };

const generalTopics = new Set(["מידע", "כללי", "קהל יעד"]);

export function vacationUnitAmenityPreview(
  groups: readonly AmenityGroup[] | undefined,
  features: readonly string[] | undefined,
  sleepingGroups: readonly AmenityGroup[],
): string[] {
  const key = (label: string) => label.trim().replace(/\s+/g, " ").toLowerCase();
  const seen = new Set(["", ...sleepingGroups.flatMap(group => group.items.map(key))]);
  const specificGroups = (groups || []).filter(group => !generalTopics.has(group.title?.trim() || ""));
  const highlights = specificGroups.flatMap(group => group.items.slice(0, 1));
  const labels = [...highlights, ...specificGroups.flatMap(group => group.items),
    ...(groups || []).flatMap(group => group.items), ...(features || [])];
  return labels.filter(label => {
    const identity = key(label);
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  }).map(label => label.trim());
}
