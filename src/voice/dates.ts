/** Calendar arithmetic uses UTC containers for dates, never the host timezone. */
export function kolkataDate(nowISO: string): string | undefined {
  // Require an explicit offset: Date.parse otherwise depends on the host timezone.
  if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(nowISO)) return undefined;
  const time = Date.parse(nowISO);
  if (!Number.isFinite(time)) return undefined;
  return new Date(time + 330 * 60_000).toISOString().slice(0, 10);
}

export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

const weekdays: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  ಭಾನುವಾರ: 0, ಸೋಮವಾರ: 1, ಮಂಗಳವಾರ: 2, ಬುಧವಾರ: 3, ಗುರುವಾರ: 4, ಶುಕ್ರವಾರ: 5, ಶನಿವಾರ: 6,
};
export const weekdayPattern = Object.keys(weekdays).join("|");

export function resolveFollowUp(expression: string, nowISO: string): { date?: string; issue?: string } {
  const today = kolkataDate(nowISO);
  if (!today) return { issue: "The visit clock needs an ISO timestamp with a timezone offset." };
  const text = expression.trim().toLowerCase();
  let date: string | undefined;
  if (validDate(text)) date = text;
  else {
    let offset: number | undefined;
    if (/^(today|ಇವತ್ತು|ಇಂದು)$/.test(text)) offset = 0;
    if (/^(tomorrow|ನಾಳೆ)$/.test(text)) offset = 1;
    const day = /^(?:(next|this)\s+)?(.+)$/.exec(text);
    const weekday = day && weekdays[day[2]];
    if (weekday !== undefined && weekday !== null) {
      if (day?.[1] === "next") return { issue: "Which date do you mean by next " + day[2] + "? Say YYYY-MM-DD." };
      const current = new Date(`${today}T00:00:00Z`).getUTCDay();
      offset = (weekday - current + 7) % 7;
      if (offset === 0) return { issue: "Do you mean today or next week? Say the exact follow-up date as YYYY-MM-DD." };
    }
    if (offset !== undefined) date = new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
  }
  if (!date) return { issue: "Please say an unambiguous follow-up date, for example YYYY-MM-DD." };
  if (date < today) return { issue: "That follow-up date is in the past. Please repeat the intended date as YYYY-MM-DD." };
  return { date };
}
