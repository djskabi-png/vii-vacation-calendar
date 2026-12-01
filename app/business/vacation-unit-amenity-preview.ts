type AmenityGroup = { items: readonly string[] };

export function vacationUnitAmenityPreview(
  groups: readonly AmenityGroup[] | undefined,
  features: readonly string[] | undefined,
  sleepingGroups: readonly AmenityGroup[],
): string[] {
  const key = (label: string) => label.trim().replace(/\s+/g, " ").toLowerCase();
  const seen = new Set(["", ...sleepingGroups.flatMap(group => group.items.map(key))]);
  return [...(groups || []).flatMap(group => group.items), ...(features || [])].filter(label => {
    const identity = key(label);
    if (seen.has(identity)) return false;
    seen.add(identity);
    return true;
  }).map(label => label.trim());
}
