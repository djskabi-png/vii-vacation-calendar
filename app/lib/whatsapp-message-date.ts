/** Plain-text WhatsApp messages need directional isolation even without HTML. */
export function whatsappMessageDate(date: string) {
  const display = date.replace(/^(\d{4})-(\d{2})-(\d{2})$/, "$3.$2.$1");
  return `\u2066${display}\u2069`;
}
