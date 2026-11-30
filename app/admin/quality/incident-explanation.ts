type Finding = { checkId: string; route: string; lastObserved: string };

const checks: Record<string, { title: string; action: string }> = {
  "place.hourly.semantic": {
    title: "פרטי המקום לא הופיעו כמצופה",
    action: "לפתוח את דף המקום ולבדוק ששם היישוב ואזור המקום מוצגים. אם הם מופיעים, צוות האתר יבדוק אם הבדיקה מחפשת ניסוח ישן.",
  },
  "place.vacation.sleeping-fallback": {
    title: "תצוגת סידורי השינה לא עברה את הבדיקה",
    action: "לבדוק בעמוד את האזור ״איפה תשנו?״ ולהשוות לפרטי היחידה בקטלוג. אם הפרטים קיימים בקטלוג וחסרים בעמוד, להעביר לצוות האתר.",
  },
  "place.vacation.legacy-parity": {
    title: "תוכן צפוי לא נמצא בדף הנופש",
    action: "להשוות את פרטי החדרים והמתקנים בעמוד מול מקור הנתונים. אם כל המידע מוצג בניסוח אחר, לעדכן את בדיקת הטקסט.",
  },
  "api.vacation.amenity-groups": {
    title: "טעינת מאפייני מקום הנופש נכשלה בבדיקה",
    action: "צוות האתר יבדוק למה שירות המאפיינים לא החזיר תשובה תקינה ויאמת שהמאפיינים נטענים בעמוד.",
  },
};

export function explainQualityIncident(incident: Finding, family: string) {
  const evidence = incident.lastObserved;
  const status = Number(evidence.match(/^(?:HTTP\s+)?([1-5]\d\d)\b/i)?.[1]);
  const missing = evidence.split(/\bmissing:/, 2)[1]?.split('|')
    .map(value => value.trim()).filter(value => value && /[\u0590-\u05FF]/.test(value) && !/[<>]/.test(value)) || [];
  const known = checks[incident.checkId];
  const apiPlace = incident.route.match(/^\/api\/vii\/business-amenities\?id=([1-9]\d*)(?:&|$)/)?.[1];
  const safeRoute = /^\/(?![\/\\])[^\\\s]*$/.test(incident.route) ? incident.route : null;
  const href = apiPlace ? `/business?id=vacation-${apiPlace}` : safeRoute;
  const statusText = status >= 500 ? `השרת החזיר שגיאה ${status} בזמן הבדיקה.`
    : status === 404 ? "הכתובת החזירה ״העמוד לא נמצא״ בזמן הבדיקה."
      : status === 401 || status === 403 ? "הגישה לכתובת נדחתה בזמן הבדיקה."
        : missing.length ? "הבדיקה לא זיהתה את התוכן שחיפשה."
          : /timed?[_ -]?out|deadline|timeout/i.test(evidence) ? "הבדיקה המתינה לתשובה עד תום הזמן שהוקצב לה."
            : "הבדיקה לא השלימה את האימות. הסיבה הטכנית מופיעה בפרטי הבדיקה.";
  return {
    title: known?.title || (status >= 500 ? `שגיאת שרת בבדיקת ${family}` : `בדיקת ${family} דורשת בירור`),
    statusText,
    missing: status >= 400 ? [] : missing,
    action: known?.action || "לפתוח את הכתובת, להשוות בין מה שמוצג לבין תוצאת הבדיקה ולהעביר לצוות האתר אם התקלה עדיין מופיעה.",
    href,
    placeId: apiPlace || incident.route.match(/(?:id=vacation-|\/hourly-)([1-9]\d*)(?:[&#/]|$)/)?.[1] || null,
  };
}
