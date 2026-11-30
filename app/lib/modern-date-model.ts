export function parseCalendarDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day, 12);
  return year >= 1000 && date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}
export function calendarDateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function calendarMonthOffset(start: Date, value: string | null) {
  const date = value ? parseCalendarDate(value) : null;
  if (!date) return 0;
  return Math.max(0, (date.getFullYear() - start.getFullYear()) * 12 + date.getMonth() - start.getMonth());
}
export function calendarDateValidity(value: string, min?: string, max?: string) {
  if (!value) return 'valid';
  if (!parseCalendarDate(value)) return 'invalid';
  if (min && parseCalendarDate(min) && value < min) return 'min';
  if (max && parseCalendarDate(max) && value > max) return 'max';
  return 'valid';
}
