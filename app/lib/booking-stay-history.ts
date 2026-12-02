function isDateKey(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(`${value}T`);
}

export function bookingStayDates(from = "", till = "") {
  const arrival = isDateKey(from) ? from : "";
  const departure = arrival && isDateKey(till) && till > arrival ? till : "";
  return { arrival, departure };
}

export function bookingStayHistoryUrl(href: string, from: string, till: string, supplierQuote: boolean) {
  if (!bookingStayDates(from, till).departure) return null;
  const url = new URL(href);
  if (url.searchParams.get("from") === from && url.searchParams.get("till") === till) return null;
  url.searchParams.set("from", from);
  url.searchParams.set("till", till);
  if (supplierQuote) url.searchParams.delete("price");
  return `${url.pathname}${url.search}${url.hash}`;
}
