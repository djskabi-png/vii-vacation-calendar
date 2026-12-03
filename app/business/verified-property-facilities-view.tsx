"use client";

import { useId } from "react";
import { UnifiedAmenityList } from "../components/unified-amenity-list";
import { useSiteLanguage } from "../i18n/locale-provider";
import type { VerifiedFacilitiesData } from "./verified-property-facilities";
import styles from "./verified-property-facilities.module.css";

const copyByLanguage = {
  he: {
    place: "במתחם", villa: "בווילה", all: "בכל היחידות", equipped: "מאובזר ביחידות", units: "יחידות אירוח",
    spaces: "חללי אירועים", rooms: "חדרים", built: "שטח בנוי", builtUnits: "שטח בנוי של היחידות", area: "שטח כללי",
    capacity: "קיבולת", totalCapacity: "תפוסת היחידות יחד", roomCapacity: "קיבולת לחדר",
    bedrooms: "חדרי שינה", bathrooms: "חדרי רחצה", showers: "מקלחות", privateBath: "חדרים עם חדר רחצה פרטי", unitArea: "שטח חדר",
    guests: (n: string) => `עד ${n} אורחים`, square: (n: string) => `${n} מ״ר`, part: (n: number, total: number) => `${n} מתוך ${total}`,
    someArea: (n: string, count: number, total: number) => `${n} מ״ר ב־${count} מתוך ${total} חדרים`, minimum: (n: string) => `לפחות ${n}`,
  },
  en: {
    place: "On site", villa: "In the villa", all: "In all units", equipped: "Equipped in", units: "Accommodation units",
    spaces: "Event spaces", rooms: "Rooms", built: "Indoor area", builtUnits: "Indoor area of the units", area: "Total area",
    capacity: "Capacity", totalCapacity: "Combined unit capacity", roomCapacity: "Capacity per room",
    bedrooms: "Bedrooms", bathrooms: "Bathrooms", showers: "Showers", privateBath: "Rooms with a private bathroom", unitArea: "Room size",
    guests: (n: string) => `Up to ${n} guests`, square: (n: string) => `${n} m²`, part: (n: number, total: number) => `${n} of ${total}`,
    someArea: (n: string, count: number, total: number) => `${n} m² in ${count} of ${total} rooms`, minimum: (n: string) => `At least ${n}`,
  },
  ru: {
    place: "На территории", villa: "На вилле", all: "Во всех номерах", equipped: "Оборудовано в номерах", units: "Единицы размещения",
    spaces: "Залы для мероприятий", rooms: "Номера", built: "Площадь помещений", builtUnits: "Площадь помещений номеров", area: "Общая площадь",
    capacity: "Вместимость", totalCapacity: "Общая вместимость номеров", roomCapacity: "Вместимость номера",
    bedrooms: "Спальни", bathrooms: "Ванные комнаты", showers: "Душевые", privateBath: "Номера с отдельной ванной", unitArea: "Площадь номера",
    guests: (n: string) => `До ${n} гостей`, square: (n: string) => `${n} м²`, part: (n: number, total: number) => `${n} из ${total}`,
    someArea: (n: string, count: number, total: number) => `${n} м² в ${count} из ${total} номеров`, minimum: (n: string) => `Не менее ${n}`,
  },
  fr: {
    place: "Sur place", villa: "Dans la villa", all: "Dans tous les logements", equipped: "Équipé dans", units: "Logements",
    spaces: "Salles de réception", rooms: "Chambres", built: "Surface intérieure", builtUnits: "Surface intérieure des logements", area: "Surface totale",
    capacity: "Capacité", totalCapacity: "Capacité totale des logements", roomCapacity: "Capacité par chambre",
    bedrooms: "Chambres à coucher", bathrooms: "Salles de bain", showers: "Douches", privateBath: "Chambres avec salle de bain privée", unitArea: "Surface de la chambre",
    guests: (n: string) => `Jusqu’à ${n} personnes`, square: (n: string) => `${n} m²`, part: (n: number, total: number) => `${n} sur ${total}`,
    someArea: (n: string, count: number, total: number) => `${n} m² dans ${count} chambres sur ${total}`, minimum: (n: string) => `Au moins ${n}`,
  },
};

export function VerifiedPropertyFacilities({ data }: { data: VerifiedFacilitiesData | null }) {
  const { language, translate } = useSiteLanguage();
  const headingId = useId();
  if (!data) return <p className="feature-section__loading">{translate("פרטי המתקנים אינם זמינים כרגע.")}</p>;
  const copy = copyByLanguage[language];
  const format = new Intl.NumberFormat({ he: "he-IL", en: "en", ru: "ru", fr: "fr" }[language]);
  const hourly = data.world === "rooms";
  const multi = data.world === "vacations" && !data.singleVilla;
  const unitsLabel = hourly ? copy.rooms : data.world === "events" ? copy.spaces : copy.units;
  const areaLabel = multi ? copy.builtUnits : copy.built;
  const capacityLabel = hourly ? copy.roomCapacity : multi ? copy.totalCapacity : copy.capacity;
  const rows = [
    [unitsLabel, data.units && format.format(data.units)],
    [copy.area, data.totalArea && copy.square(format.format(data.totalArea))],
    [areaLabel, data.builtArea && copy.square(format.format(data.builtArea))],
    [capacityLabel, data.guests && copy.guests(format.format(data.guests))],
    [copy.bedrooms, data.bedrooms && format.format(data.bedrooms)],
    [copy.bathrooms, data.bathrooms ? format.format(data.bathrooms) : data.bathroomMinimum && copy.minimum(format.format(data.bathroomMinimum))],
    [copy.showers, data.showers ? format.format(data.showers) : data.showerMinimum && copy.minimum(format.format(data.showerMinimum))],
    [copy.privateBath, hourly && data.units && data.privateBathroomUnits && copy.part(data.privateBathroomUnits, data.units)],
    [copy.unitArea, hourly && data.units && data.sharedRoomArea && copy.someArea(format.format(data.sharedRoomArea), data.areaUnitCount, data.units)],
  ];
  const notes = Object.fromEntries(Object.entries(data.locations).map(([label, location]) => {
    const rooms = location.rooms.map(translate).join(", ");
    const common = location.villa ? copy.villa : location.shared ? copy.place : "";
    const exclusive = location.villa ? "" : location.allUnits ? copy.all : rooms;
    const equipped = location.equipped.length ? `${copy.equipped} ${location.equipped.map(translate).join(", ")}` : "";
    const descriptions = location.details.map(detail => location.villa || detail.rooms.length === location.rooms.length
      ? translate(detail.text) : `${translate(detail.text)} (${detail.rooms.map(translate).join(", ")})`);
    return [label, [location.sharedDescription && translate(location.sharedDescription), ...descriptions, common, exclusive, equipped].filter(Boolean).join(" · ")];
  }));

  return <div className={styles.facilities} data-vii-verified-facilities>
    {rows.some(([, value]) => value) ? <section className={styles.information} aria-labelledby={headingId}>
      <h3 id={headingId}>{translate("מידע")}</h3>
      <dl>{rows.map(([label, value]) => value && typeof label === "string" ? <div key={label}><dt>{label}</dt><dd>{value}</dd></div> : null)}</dl>
    </section> : null}
    <UnifiedAmenityList groups={data.groups} itemNotes={notes} />
  </div>;
}
