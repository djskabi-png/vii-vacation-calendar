type Language = "he" | "en" | "ru" | "fr";
type State = { requestedDate: string; checkingDate: boolean; status: "idle" | "loading" | "ready" | "unavailable"; dateCovered: boolean; browseWithoutDateCheck?: boolean };

const copy = {
  he: { loading: "בודקים זמינות...", unconfirmed: "הזמינות לתאריך שבחרתם לא אושרה. בדקו מול המקום." },
  en: { loading: "Checking availability...", unconfirmed: "Availability for your date is not confirmed. Please check with the venue." },
  ru: { loading: "Проверяем наличие мест...", unconfirmed: "Наличие мест на выбранную дату не подтверждено. Уточните у администрации." },
  fr: { loading: "Vérification des disponibilités...", unconfirmed: "La disponibilité à cette date n’est pas confirmée. Renseignez-vous auprès de l’établissement." },
} as const;

const confirmAtBooking = {
  he: "הזמינות לתאריך שבחרתם תיבדק בהזמנה.",
  en: "Availability for your date will be checked when you book.",
  ru: "Наличие мест на выбранную дату проверят при бронировании.",
  fr: "La disponibilité à cette date sera vérifiée lors de la réservation.",
} as const;

export function publicAvailabilityNotice(state: State, language: Language) {
  if (!state.requestedDate) return null;
  if (state.browseWithoutDateCheck) return { kind: "unconfirmed", text: confirmAtBooking[language] } as const;
  if (state.checkingDate || state.status === "idle" || state.status === "loading") return { kind: "loading", text: copy[language].loading } as const;
  if (state.status === "unavailable" || !state.dateCovered) return { kind: "unconfirmed", text: copy[language].unconfirmed } as const;
  return null;
}
