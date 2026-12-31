// GFS-COEX-LABEL-LOCK-001: the delivery estimate added to the two existing customer notices. It never causes a message.
// Before a confirmed dispatch only the working-day range is stated. After it, calendar dates are stated only when every
// day up to the later date is inside the holiday calendar the owner has confirmed; otherwise the working-day range stays.
import { normalizeProvince } from "./quote";

type Locale = "en" | "ur";

// Owner-approved ranges. Balochistan has none until the owner confirms one, so it gets no line at all.
const WORKING_DAYS: Record<string, readonly [number, number]> = {
  punjab: [2, 3], islamabad: [2, 3], sindh: [3, 4], kpk: [3, 5], ajk: [3, 5], "gilgit baltistan": [3, 5]
};

// Holidays with the same date every year. Moon-sighting and newly announced days come from the configured list.
const FIXED_HOLIDAYS = new Set(["02-05", "03-23", "05-01", "05-28", "08-14", "11-09", "12-25"]);

const MONTHS: Record<Locale, string[]> = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  ur: ["جنوری", "فروری", "مارچ", "اپریل", "مئی", "جون", "جولائی", "اگست", "ستمبر", "اکتوبر", "نومبر", "دسمبر"]
};

export type HolidayCalendar = { holidays: ReadonlySet<string>; confirmedThrough?: string };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** `extra` is a comma list of YYYY-MM-DD days; `through` is the last day for which that list is complete. */
export function holidayCalendar(extra?: string, through?: string): HolidayCalendar {
  return {
    holidays: new Set((extra ?? "").split(",").map((day) => day.trim()).filter((day) => ISO_DAY.test(day))),
    ...(through && ISO_DAY.test(through.trim()) ? { confirmedThrough: through.trim() } : {})
  };
}

/** Sunday is the weekly day off. `from` is a Pakistan calendar day; counting starts on the next one. */
function workingDayAfter(from: Date, count: number, calendar: HolidayCalendar): string {
  const day = new Date(from);
  for (let left = count; left > 0;) {
    day.setUTCDate(day.getUTCDate() + 1);
    const iso = day.toISOString().slice(0, 10);
    if (day.getUTCDay() !== 0 && !FIXED_HOLIDAYS.has(iso.slice(5)) && !calendar.holidays.has(iso)) left -= 1;
  }
  return day.toISOString().slice(0, 10);
}

const dayLabel = (iso: string, locale: Locale) => `${Number(iso.slice(8))} ${MONTHS[locale][Number(iso.slice(5, 7)) - 1]}`;

export function deliveryEstimateLine(locale: Locale, province: string | null | undefined, dispatch?: { at: string; calendar: HolidayCalendar }): string | null {
  const range = WORKING_DAYS[normalizeProvince(province ?? "").toLowerCase()];
  if (!range) return null;
  const [low, high] = range;
  const at = dispatch ? Date.parse(dispatch.at) : Number.NaN;
  if (dispatch && Number.isFinite(at)) {
    // Pakistan is UTC+5 all year.
    const local = new Date(new Date(at + 5 * 3_600_000).toISOString().slice(0, 10));
    const first = workingDayAfter(local, low, dispatch.calendar), last = workingDayAfter(local, high, dispatch.calendar);
    if (dispatch.calendar.confirmedThrough && last <= dispatch.calendar.confirmedThrough) {
      return locale === "ur"
        ? `متوقع ترسیل: ${dayLabel(first, "ur")} سے ${dayLabel(last, "ur")}۔`
        : `Estimated delivery: ${dayLabel(first, "en")} – ${dayLabel(last, "en")}.`;
    }
  }
  return locale === "ur"
    ? `متوقع ترسیل: روانگی کے بعد ${low} سے ${high} کام کے دن۔`
    : `Estimated delivery: ${low}–${high} working days after dispatch.`;
}
