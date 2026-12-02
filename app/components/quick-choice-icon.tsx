import { Building2, CalendarDays, Globe, Link2, LocateFixed, Map, Star } from "lucide-react";
import type { QuickChoiceIconName } from "../lib/quick-choices.ts";
import { PinIcon, PlaceIcon } from "./site-icons";

const icons = { nearby: LocateFixed, country: Globe, district: PinIcon, area: Map, city: Building2, place: PlaceIcon, calendar: CalendarDays, star: Star, link: Link2 };

export function QuickChoiceIcon({ name }: { name: QuickChoiceIconName }) {
  const Icon = icons[name];
  return <Icon aria-hidden="true" />;
}
