"use client";

import { useId, useMemo, useState } from "react";
import { FeatureIcon } from "./feature-icon";
import { useSiteLanguage } from "../i18n/locale-provider";

type UnifiedAmenityListProps = {
  items?: readonly string[];
  groups?: readonly { title: string; items: readonly string[] }[];
  className?: string;
  groupHeading?: "h3" | "h4";
  preserveGroupMembership?: boolean;
  showAll?: boolean;
  itemNotes?: Readonly<Record<string, string>>;
};

const COLLAPSED_AMENITY_COUNT = 5;

function normalizedKey(value: string) {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase("he-IL");
}

export function UnifiedAmenityList({ items = [], groups = [], className = "", groupHeading: GroupHeading = "h3", preserveGroupMembership = false, showAll = false, itemNotes }: UnifiedAmenityListProps) {
  const { translate } = useSiteLanguage();
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const normalizedGroups = useMemo(() => {
    const seen = new Set<string>();
    const untitledItems: string[] = [];
    const accepted = groups.flatMap((group) => {
      const title = group.title.trim();
      if (!title) {
        untitledItems.push(...group.items);
        return [];
      }
      const groupSeen = preserveGroupMembership ? new Set<string>() : seen;
      const acceptedItems = group.items.flatMap((item) => {
        const value = item.trim().replace(/\s+/g, " ");
        const key = normalizedKey(value);
        if (!key || groupSeen.has(key)) return [];
        groupSeen.add(key);
        seen.add(key);
        return [value];
      });
      return acceptedItems.length ? [{ title, items: acceptedItems }] : [];
    });
    const ungrouped = [...items, ...untitledItems].flatMap((item) => {
      const value = item.trim().replace(/\s+/g, " ");
      const key = normalizedKey(value);
      if (!key || seen.has(key)) return [];
      seen.add(key);
      return [value];
    });
    return ungrouped.length ? [...accepted, { title: "מאפיינים נוספים", items: ungrouped }] : accepted;
  }, [groups, items, preserveGroupMembership]);
  const uniqueItems = useMemo(() => normalizedGroups.flatMap((group) => group.items), [normalizedGroups]);
  const canExpand = !showAll && uniqueItems.length > COLLAPSED_AMENITY_COUNT;
  let remaining = COLLAPSED_AMENITY_COUNT;
  const previewGroups = [...normalizedGroups].sort((a, b) => {
    const summary = (title: string) => Number(["מידע", "כללי", "קהל יעד"].includes(title));
    return summary(a.title) - summary(b.title);
  });
  const visibleGroups = expanded || !canExpand ? normalizedGroups : previewGroups.flatMap(group => {
    const items = group.items.slice(0, remaining);
    remaining -= items.length;
    return items.length ? [{ ...group, items }] : [];
  });

  return <div className={`unified-amenities${className ? ` ${className}` : ""}`}>
    <div id={listId}>
      <div className="unified-amenities__groups">
        {visibleGroups.map((group) => <section className="unified-amenities__group" key={group.title}>
          <GroupHeading>{translate(group.title)}</GroupHeading>
          <ul className="unified-amenities__list">
            {group.items.map((item) => <li key={item}><FeatureIcon label={item} className="unified-amenities__icon" /><span>{translate(item)}{itemNotes?.[item] ? <small className="unified-amenities__note">{itemNotes[item]}</small> : null}</span></li>)}
          </ul>
        </section>)}
      </div>
    </div>
    {canExpand ? <button
      type="button"
      className="unified-amenities__toggle"
      aria-controls={listId}
      aria-expanded={expanded}
      onClick={() => setExpanded((value) => !value)}
    >{expanded ? translate("סגירה") : <>{translate("הצגת כל")} {uniqueItems.length} {translate("המאפיינים")}</>}</button> : null}
  </div>;
}

export { COLLAPSED_AMENITY_COUNT };
