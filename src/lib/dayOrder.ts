import { DAY_NAMES } from '../data/timetable';
import {
  isCalendarEventHolidayOrBreak,
  type SavedAcademicCalendar,
} from './academicCalendar';

export type DayOrderNumber = 1 | 2 | 3 | 4 | 5;
export type HolidaySource = 'manual' | 'academic_calendar';

export interface HolidayEntry {
  id: string;
  date: string; // YYYY-MM-DD (inclusive start)
  endDate?: string; // YYYY-MM-DD (inclusive end, optional)
  name: string;
  source?: HolidaySource;
  sourceCalendarId?: string;
  sourceCalendarTitle?: string;
}

export interface SpecialWorkingDayEntry {
  id: string;
  date: string; // YYYY-MM-DD
  label: string;
  dayOrderOverride?: DayOrderNumber;
}

export interface DayOrderOverrideEntry {
  id: string;
  date: string; // YYYY-MM-DD
  dayOrder: DayOrderNumber;
  reason: string;
}

export interface DayOrderConfig {
  enabled: boolean;
  semesterName: string;
  semesterStartDate: string; // YYYY-MM-DD
  semesterEndDate: string; // YYYY-MM-DD
  startDayOrder: DayOrderNumber;
  saturdayDefaultWorking: boolean;
  sundayDefaultWorking: boolean;
  holidays: HolidayEntry[];
  specialWorkingDays: SpecialWorkingDayEntry[];
  overrides: DayOrderOverrideEntry[];
}

export type DayOrderResolutionStatus =
  | 'disabled'
  | 'working'
  | 'special_working'
  | 'override'
  | 'holiday'
  | 'weekend'
  | 'before_semester'
  | 'after_semester';

export interface DayOrderResolution {
  dateKey: string;
  status: DayOrderResolutionStatus;
  isWorkingDay: boolean;
  dayOrder: DayOrderNumber | null;
  lastCompletedDayOrder: DayOrderNumber | null;
  nextDayOrder: DayOrderNumber | null;
  timetableDayIndex: number | null; // 0 = Monday ... 4 = Friday
  timetableDayName: string | null; // 'Monday' ... 'Friday'
  holidayName?: string;
  holidayStartDate?: string;
  holidayEndDate?: string;
  specialLabel?: string;
  overrideReason?: string;
  isSpecialWorkingDay: boolean;
  isOverridden: boolean;
}

// Validation constants synchronized verbatim with firebase-blueprint.json & firestore.rules
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_SEMESTER_NAME_LENGTH = 120;
export const MAX_ENTRY_ID_LENGTH = 80;
export const MAX_HOLIDAY_NAME_LENGTH = 120;
export const MAX_SPECIAL_LABEL_LENGTH = 120;
export const MAX_OVERRIDE_REASON_LENGTH = 160;
export const MAX_HOLIDAYS = 120;
export const MAX_SPECIAL_WORKING_DAYS = 100;
export const MAX_OVERRIDES = 100;
export const MAX_CALENDAR_TITLE_LENGTH = 120;

/**
 * Legacy seed IDs previously hardcoded before automatic academic calendar detection.
 * Stripped automatically during load/sync so Admin Panel always reflects real data.
 */
export const LEGACY_HARDCODED_HOLIDAY_IDS = new Set([
  'hol-christmas-2026',
  'hol-new-year-2027',
  'hol-pongal-2027',
  'hol-republic-2027',
  'hol-good-friday-2027',
  'hol-tamil-new-year-2027',
  'hol-may-day-2027',
]);

export const DAY_ORDER_STORAGE_KEY = '24s20-day-order-config';

export const DEFAULT_DAY_ORDER_CONFIG: DayOrderConfig = {
  enabled: true,
  semesterName: 'Even Semester 2026–27',
  semesterStartDate: '2026-12-21',
  semesterEndDate: '2027-05-31',
  startDayOrder: 1,
  saturdayDefaultWorking: false,
  sundayDefaultWorking: false,
  holidays: [],
  specialWorkingDays: [],
  overrides: [],
};

const ONE_DAY_MS = 86_400_000;

function parseIsoDateToUtcMs(iso: string): number | null {
  if (!ISO_DATE_REGEX.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return dt.getTime();
}

function utcMsToIsoDate(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Returns 0 = Monday ... 6 = Sunday for a YYYY-MM-DD key, independent of timezone. */
export function getWeekdayIndexFromDateKey(dateKey: string): number {
  const ms = parseIsoDateToUtcMs(dateKey);
  if (ms === null) return 0;
  return (new Date(ms).getUTCDay() + 6) % 7;
}

export function isIsoDateValid(iso: string): boolean {
  return parseIsoDateToUtcMs(iso) !== null;
}

export function isDayOrderNumber(value: unknown): value is DayOrderNumber {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

export function getNextDayOrder(order: DayOrderNumber): DayOrderNumber {
  return ((order % 5) + 1) as DayOrderNumber;
}

export function getTimetableDayNameForOrder(order: DayOrderNumber): string {
  return DAY_NAMES[order - 1];
}

export function isDefaultWeekdayWorking(weekdayIndex: number, config: DayOrderConfig): boolean {
  if (weekdayIndex === 5) return Boolean(config.saturdayDefaultWorking);
  if (weekdayIndex === 6) return Boolean(config.sundayDefaultWorking);
  return weekdayIndex >= 0 && weekdayIndex <= 4;
}

function findHolidayForDate(holidays: HolidayEntry[], dateKey: string): HolidayEntry | undefined {
  return holidays.find((h) => {
    const start = h.date;
    const end = h.endDate && h.endDate >= h.date ? h.endDate : h.date;
    return dateKey >= start && dateKey <= end;
  });
}

export function generateDayOrderEntryId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}-${Date.now().toString(36)}-${rand}`.slice(0, MAX_ENTRY_ID_LENGTH);
}

/**
 * Sanitizes and bounds a DayOrderConfig so every outgoing Firestore payload
 * matches firebase-blueprint.json and firestore.rules verbatim.
 */
export function sanitizeDayOrderConfig(raw: Partial<DayOrderConfig> | null | undefined): DayOrderConfig {
  const base = DEFAULT_DAY_ORDER_CONFIG;
  if (!raw || typeof raw !== 'object') {
    return cloneDayOrderConfig(base);
  }

  const semesterName =
    typeof raw.semesterName === 'string' && raw.semesterName.trim().length > 0
      ? raw.semesterName.trim().slice(0, MAX_SEMESTER_NAME_LENGTH)
      : base.semesterName;

  const semesterStartDate =
    typeof raw.semesterStartDate === 'string' && isIsoDateValid(raw.semesterStartDate)
      ? raw.semesterStartDate
      : base.semesterStartDate;

  const rawEnd =
    typeof raw.semesterEndDate === 'string' && isIsoDateValid(raw.semesterEndDate)
      ? raw.semesterEndDate
      : base.semesterEndDate;

  const semesterEndDate = rawEnd >= semesterStartDate ? rawEnd : semesterStartDate;
  const startDayOrder: DayOrderNumber = isDayOrderNumber(raw.startDayOrder)
    ? raw.startDayOrder
    : base.startDayOrder;

  const holidays: HolidayEntry[] = Array.isArray(raw.holidays)
    ? raw.holidays
        .filter((h): h is HolidayEntry => Boolean(h) && typeof h === 'object')
        .filter((h) => !LEGACY_HARDCODED_HOLIDAY_IDS.has(h.id))
        .map((h) => {
          const date = typeof h.date === 'string' && isIsoDateValid(h.date) ? h.date : '';
          const name =
            typeof h.name === 'string' ? h.name.trim().slice(0, MAX_HOLIDAY_NAME_LENGTH) : '';
          const id =
            typeof h.id === 'string' && h.id.trim().length > 0
              ? h.id.trim().slice(0, MAX_ENTRY_ID_LENGTH)
              : generateDayOrderEntryId('hol');
          const cleanEnd =
            typeof h.endDate === 'string' && isIsoDateValid(h.endDate) && h.endDate > date
              ? h.endDate
              : undefined;
          const source: HolidaySource =
            h.source === 'academic_calendar' ? 'academic_calendar' : 'manual';
          const sourceCalendarId =
            typeof h.sourceCalendarId === 'string' && h.sourceCalendarId.trim().length > 0
              ? h.sourceCalendarId.trim().slice(0, MAX_ENTRY_ID_LENGTH)
              : undefined;
          const sourceCalendarTitle =
            typeof h.sourceCalendarTitle === 'string' && h.sourceCalendarTitle.trim().length > 0
              ? h.sourceCalendarTitle.trim().slice(0, MAX_CALENDAR_TITLE_LENGTH)
              : undefined;
          const entry: HolidayEntry = { id, date, name, source };
          if (cleanEnd) entry.endDate = cleanEnd;
          if (sourceCalendarId) entry.sourceCalendarId = sourceCalendarId;
          if (sourceCalendarTitle) entry.sourceCalendarTitle = sourceCalendarTitle;
          return entry;
        })
        .filter((h) => Boolean(h.date && h.name))
        .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name))
        .slice(0, MAX_HOLIDAYS)
    : [];

  const specialWorkingDays: SpecialWorkingDayEntry[] = Array.isArray(raw.specialWorkingDays)
    ? raw.specialWorkingDays
        .filter((s): s is SpecialWorkingDayEntry => Boolean(s) && typeof s === 'object')
        .map((s) => {
          const date = typeof s.date === 'string' && isIsoDateValid(s.date) ? s.date : '';
          const label =
            typeof s.label === 'string' ? s.label.trim().slice(0, MAX_SPECIAL_LABEL_LENGTH) : '';
          const id =
            typeof s.id === 'string' && s.id.trim().length > 0
              ? s.id.trim().slice(0, MAX_ENTRY_ID_LENGTH)
              : generateDayOrderEntryId('swd');
          const entry: SpecialWorkingDayEntry = { id, date, label };
          if (isDayOrderNumber(s.dayOrderOverride)) {
            entry.dayOrderOverride = s.dayOrderOverride;
          }
          return entry;
        })
        .filter((s) => Boolean(s.date && s.label))
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(0, MAX_SPECIAL_WORKING_DAYS)
    : [];

  const overrides: DayOrderOverrideEntry[] = Array.isArray(raw.overrides)
    ? raw.overrides
        .filter((o): o is DayOrderOverrideEntry => Boolean(o) && typeof o === 'object')
        .map((o) => {
          const date = typeof o.date === 'string' && isIsoDateValid(o.date) ? o.date : '';
          const reason =
            typeof o.reason === 'string' ? o.reason.trim().slice(0, MAX_OVERRIDE_REASON_LENGTH) : '';
          const id =
            typeof o.id === 'string' && o.id.trim().length > 0
              ? o.id.trim().slice(0, MAX_ENTRY_ID_LENGTH)
              : generateDayOrderEntryId('ovr');
          const dayOrder: DayOrderNumber = isDayOrderNumber(o.dayOrder) ? o.dayOrder : 1;
          return { id, date, dayOrder, reason: reason || 'Official schedule override' };
        })
        .filter((o) => Boolean(o.date))
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(0, MAX_OVERRIDES)
    : [];

  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
    semesterName,
    semesterStartDate,
    semesterEndDate,
    startDayOrder,
    saturdayDefaultWorking: Boolean(raw.saturdayDefaultWorking),
    sundayDefaultWorking: Boolean(raw.sundayDefaultWorking),
    holidays,
    specialWorkingDays,
    overrides,
  };
}

function normalizeHolidayName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function makeDeterministicCalendarHolidayId(
  calendarId: string,
  date: string,
  endDate: string | undefined,
  name: string
): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24) || 'hol';
  const calSlug = calendarId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'cal';
  const endPart = endDate && endDate > date ? `-${endDate}` : '';
  return `calhol-${calSlug}-${date}${endPart}-${slug}`.slice(0, MAX_ENTRY_ID_LENGTH);
}

function holidayDedupKey(h: { date: string; endDate?: string; name: string }): string {
  const end = h.endDate && h.endDate > h.date ? h.endDate : h.date;
  return `${h.date}|${end}|${normalizeHolidayName(h.name)}`;
}

function areHolidayListsEqual(a: HolidayEntry[], b: HolidayEntry[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.date !== y.date ||
      (x.endDate ?? '') !== (y.endDate ?? '') ||
      x.name !== y.name ||
      (x.source ?? 'manual') !== (y.source ?? 'manual') ||
      (x.sourceCalendarId ?? '') !== (y.sourceCalendarId ?? '') ||
      (x.sourceCalendarTitle ?? '') !== (y.sourceCalendarTitle ?? '')
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Extracts all holidays, festival breaks, semester breaks, and non-working days
 * from the uploaded academic calendars, deduplicating identical entries.
 */
export function extractHolidaysFromAcademicCalendars(
  calendars: SavedAcademicCalendar[]
): HolidayEntry[] {
  const out: HolidayEntry[] = [];
  const seen = new Set<string>();

  for (const cal of calendars) {
    const calTitle = (cal.title?.trim() || cal.fileName?.replace(/\.[^.]+$/, '') || 'Academic Calendar')
      .slice(0, MAX_CALENDAR_TITLE_LENGTH);
    const calId = (cal.id?.trim() || 'cal').slice(0, MAX_ENTRY_ID_LENGTH);

    for (const ev of cal.events) {
      if (!isCalendarEventHolidayOrBreak(ev)) continue;
      if (!isIsoDateValid(ev.date)) continue;
      const name = ev.name.trim().slice(0, MAX_HOLIDAY_NAME_LENGTH);
      if (!name) continue;
      const endDate =
        ev.endDate && isIsoDateValid(ev.endDate) && ev.endDate > ev.date
          ? ev.endDate
          : undefined;
      const key = holidayDedupKey({ date: ev.date, endDate, name });
      if (seen.has(key)) continue;
      seen.add(key);

      const entry: HolidayEntry = {
        id: makeDeterministicCalendarHolidayId(calId, ev.date, endDate, name),
        date: ev.date,
        name,
        source: 'academic_calendar',
        sourceCalendarId: calId,
        sourceCalendarTitle: calTitle,
      };
      if (endDate) entry.endDate = endDate;
      out.push(entry);
    }
  }

  out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  return out;
}

export interface SyncHolidaysOptions {
  /** When explicitly removing a calendar, drop its synced entries even if calendars becomes empty. */
  removedCalendarId?: string;
}

/**
 * Synchronizes DayOrderConfig.holidays with uploaded academic calendars:
 * - Always strips legacy hardcoded placeholder holidays.
 * - Replaces academic_calendar-sourced holidays with fresh extracted ones when local calendars exist.
 * - Preserves Firestore-synced academic_calendar holidays on student devices with no local calendar uploaded.
 * - Preserves all manually added holidays, special working days, and Day Order overrides.
 * - Prevents duplicate holiday entries.
 */
export function syncDayOrderHolidaysWithCalendars(
  config: DayOrderConfig,
  calendars: SavedAcademicCalendar[],
  options: SyncHolidaysOptions = {}
): { config: DayOrderConfig; changed: boolean; detectedCount: number } {
  const { removedCalendarId } = options;

  const manualHolidays = config.holidays.filter(
    (h) => h.source !== 'academic_calendar' && !LEGACY_HARDCODED_HOLIDAY_IDS.has(h.id)
  );

  let calendarHolidays: HolidayEntry[];
  if (calendars.length > 0) {
    calendarHolidays = extractHolidaysFromAcademicCalendars(calendars);
  } else {
    // No local calendars uploaded: keep Firestore-synced calendar holidays (except explicitly removed one)
    calendarHolidays = config.holidays.filter(
      (h) =>
        h.source === 'academic_calendar' &&
        !LEGACY_HARDCODED_HOLIDAY_IDS.has(h.id) &&
        (!removedCalendarId || h.sourceCalendarId !== removedCalendarId)
    );
  }

  const seen = new Set<string>();
  const merged: HolidayEntry[] = [];

  // Prefer academic calendar entries when an identical manual entry also exists
  for (const h of calendarHolidays) {
    const key = holidayDedupKey(h);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(h);
  }

  for (const h of manualHolidays) {
    const key = holidayDedupKey(h);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push({ ...h, source: 'manual' });
  }

  merged.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const bounded = merged.slice(0, MAX_HOLIDAYS);
  const changed = !areHolidayListsEqual(config.holidays, bounded);

  return {
    config: changed ? { ...config, holidays: bounded } : config,
    changed,
    detectedCount: calendarHolidays.length,
  };
}

export function cloneDayOrderConfig(config: DayOrderConfig): DayOrderConfig {
  return {
    ...config,
    holidays: config.holidays.map((h) => ({ ...h })),
    specialWorkingDays: config.specialWorkingDays.map((s) => ({ ...s })),
    overrides: config.overrides.map((o) => ({ ...o })),
  };
}

/**
 * Core Continuous Day Order resolver.
 * Never calculates Day Order from the weekday alone.
 * Walks continuously from semesterStartDate:
 *  - Holidays & non-working weekends do NOT consume or skip a Day Order.
 *  - Special working days (including Saturdays or holiday overrides) count as working days.
 *  - Official date-wise overrides set the Day Order and subsequent working days continue from there.
 *  - After Day 5, the next working day wraps back to Day 1.
 */
export function resolveDayOrderForDate(
  config: DayOrderConfig,
  dateKey: string
): DayOrderResolution {
  if (!config.enabled) {
    return {
      dateKey,
      status: 'disabled',
      isWorkingDay: false,
      dayOrder: null,
      lastCompletedDayOrder: null,
      nextDayOrder: null,
      timetableDayIndex: null,
      timetableDayName: null,
      isSpecialWorkingDay: false,
      isOverridden: false,
    };
  }

  const targetMs = parseIsoDateToUtcMs(dateKey);
  const startMs = parseIsoDateToUtcMs(config.semesterStartDate);
  const endMs = parseIsoDateToUtcMs(config.semesterEndDate);

  if (targetMs === null || startMs === null) {
    return {
      dateKey,
      status: 'disabled',
      isWorkingDay: false,
      dayOrder: null,
      lastCompletedDayOrder: null,
      nextDayOrder: null,
      timetableDayIndex: null,
      timetableDayName: null,
      isSpecialWorkingDay: false,
      isOverridden: false,
    };
  }

  const specialByDate = new Map<string, SpecialWorkingDayEntry>();
  for (const s of config.specialWorkingDays) {
    specialByDate.set(s.date, s);
  }

  const overrideByDate = new Map<string, DayOrderOverrideEntry>();
  for (const o of config.overrides) {
    overrideByDate.set(o.date, o);
  }

  // Handle explicit dates strictly outside the configured semester range
  if (targetMs < startMs) {
    const explicit = overrideByDate.get(dateKey);
    const special = specialByDate.get(dateKey);
    const holiday = findHolidayForDate(config.holidays, dateKey);
    if (explicit || special?.dayOrderOverride) {
      const order = explicit?.dayOrder ?? special!.dayOrderOverride!;
      return {
        dateKey,
        status: explicit ? 'override' : 'special_working',
        isWorkingDay: true,
        dayOrder: order,
        lastCompletedDayOrder: order,
        nextDayOrder: getNextDayOrder(order),
        timetableDayIndex: order - 1,
        timetableDayName: DAY_NAMES[order - 1],
        holidayName: holiday?.name,
        holidayStartDate: holiday?.date,
        holidayEndDate: holiday?.endDate,
        specialLabel: special?.label,
        overrideReason: explicit?.reason,
        isSpecialWorkingDay: Boolean(special),
        isOverridden: Boolean(explicit),
      };
    }
    return {
      dateKey,
      status: holiday ? 'holiday' : 'before_semester',
      isWorkingDay: false,
      dayOrder: null,
      lastCompletedDayOrder: null,
      nextDayOrder: config.startDayOrder,
      timetableDayIndex: null,
      timetableDayName: null,
      holidayName: holiday?.name,
      holidayStartDate: holiday?.date,
      holidayEndDate: holiday?.endDate,
      isSpecialWorkingDay: false,
      isOverridden: false,
    };
  }

  if (endMs !== null && targetMs > endMs) {
    const explicit = overrideByDate.get(dateKey);
    const special = specialByDate.get(dateKey);
    const holiday = findHolidayForDate(config.holidays, dateKey);
    if (explicit || special?.dayOrderOverride) {
      const order = explicit?.dayOrder ?? special!.dayOrderOverride!;
      return {
        dateKey,
        status: explicit ? 'override' : 'special_working',
        isWorkingDay: true,
        dayOrder: order,
        lastCompletedDayOrder: order,
        nextDayOrder: getNextDayOrder(order),
        timetableDayIndex: order - 1,
        timetableDayName: DAY_NAMES[order - 1],
        holidayName: holiday?.name,
        holidayStartDate: holiday?.date,
        holidayEndDate: holiday?.endDate,
        specialLabel: special?.label,
        overrideReason: explicit?.reason,
        isSpecialWorkingDay: Boolean(special),
        isOverridden: Boolean(explicit),
      };
    }
    return {
      dateKey,
      status: holiday ? 'holiday' : 'after_semester',
      isWorkingDay: false,
      dayOrder: null,
      lastCompletedDayOrder: null,
      nextDayOrder: null,
      timetableDayIndex: null,
      timetableDayName: null,
      holidayName: holiday?.name,
      holidayStartDate: holiday?.date,
      holidayEndDate: holiday?.endDate,
      isSpecialWorkingDay: false,
      isOverridden: false,
    };
  }

  // Walk chronologically from semesterStartDate through targetDate
  let lastCompletedOrder: DayOrderNumber | null = null;
  // Guard against absurdly large spans (max ~2 years)
  const maxMs = Math.min(targetMs, startMs + 730 * ONE_DAY_MS);

  for (let ms = startMs; ms <= maxMs; ms += ONE_DAY_MS) {
    const currentKey = utcMsToIsoDate(ms);
    const weekdayIdx = (new Date(ms).getUTCDay() + 6) % 7; // 0 = Mon ... 6 = Sun
    const holiday = findHolidayForDate(config.holidays, currentKey);
    const special = specialByDate.get(currentKey);
    const override = overrideByDate.get(currentKey);

    let isWorking: boolean;
    if (special) {
      isWorking = true;
    } else if (holiday) {
      isWorking = false;
    } else if (override) {
      isWorking = true;
    } else {
      isWorking = isDefaultWeekdayWorking(weekdayIdx, config);
    }

    if (!isWorking) {
      if (currentKey === dateKey) {
        return {
          dateKey: currentKey,
          status: holiday ? 'holiday' : 'weekend',
          isWorkingDay: false,
          dayOrder: null,
          lastCompletedDayOrder: lastCompletedOrder,
          nextDayOrder:
            lastCompletedOrder === null
              ? config.startDayOrder
              : getNextDayOrder(lastCompletedOrder),
          timetableDayIndex: null,
          timetableDayName: null,
          holidayName: holiday?.name,
          holidayStartDate: holiday?.date,
          holidayEndDate: holiday?.endDate,
          isSpecialWorkingDay: false,
          isOverridden: false,
        };
      }
      // Holidays and non-working weekends do NOT consume or advance Day Order
      continue;
    }

    const explicitOrder = override?.dayOrder ?? special?.dayOrderOverride;
    let dayOrder: DayOrderNumber;
    let isOverridden = false;

    if (explicitOrder !== undefined) {
      dayOrder = explicitOrder;
      isOverridden = true;
    } else if (lastCompletedOrder === null) {
      dayOrder = config.startDayOrder;
    } else {
      dayOrder = getNextDayOrder(lastCompletedOrder);
    }

    lastCompletedOrder = dayOrder;

    if (currentKey === dateKey) {
      return {
        dateKey: currentKey,
        status: isOverridden ? 'override' : special ? 'special_working' : 'working',
        isWorkingDay: true,
        dayOrder,
        lastCompletedDayOrder: dayOrder,
        nextDayOrder: getNextDayOrder(dayOrder),
        timetableDayIndex: dayOrder - 1,
        timetableDayName: DAY_NAMES[dayOrder - 1],
        holidayName: holiday?.name,
        holidayStartDate: holiday?.date,
        holidayEndDate: holiday?.endDate,
        specialLabel: special?.label,
        overrideReason: override?.reason,
        isSpecialWorkingDay: Boolean(special),
        isOverridden,
      };
    }
  }

  return {
    dateKey,
    status: 'after_semester',
    isWorkingDay: false,
    dayOrder: null,
    lastCompletedDayOrder: lastCompletedOrder,
    nextDayOrder: null,
    timetableDayIndex: null,
    timetableDayName: null,
    isSpecialWorkingDay: false,
    isOverridden: false,
  };
}

/**
 * Finds the next working day strictly after `afterDateKey` (up to `maxLookaheadDays`).
 */
export function findNextWorkingDayResolution(
  config: DayOrderConfig,
  afterDateKey: string,
  maxLookaheadDays = 45
): { resolution: DayOrderResolution; dayOffset: number } | null {
  if (!config.enabled) return null;
  const startMs = parseIsoDateToUtcMs(afterDateKey);
  if (startMs === null) return null;

  for (let offset = 1; offset <= maxLookaheadDays; offset++) {
    const nextKey = utcMsToIsoDate(startMs + offset * ONE_DAY_MS);
    const res = resolveDayOrderForDate(config, nextKey);
    if (res.isWorkingDay && res.dayOrder !== null) {
      return { resolution: res, dayOffset: offset };
    }
    if (res.status === 'after_semester') {
      break;
    }
  }
  return null;
}

export function loadDayOrderConfig(): DayOrderConfig {
  try {
    const raw = localStorage.getItem(DAY_ORDER_STORAGE_KEY);
    if (!raw) return cloneDayOrderConfig(DEFAULT_DAY_ORDER_CONFIG);
    const parsed = JSON.parse(raw) as Partial<DayOrderConfig>;
    return sanitizeDayOrderConfig(parsed);
  } catch {
    return cloneDayOrderConfig(DEFAULT_DAY_ORDER_CONFIG);
  }
}

export function saveDayOrderConfigLocal(config: DayOrderConfig): void {
  try {
    localStorage.setItem(DAY_ORDER_STORAGE_KEY, JSON.stringify(sanitizeDayOrderConfig(config)));
  } catch {
    // ignore storage quota errors
  }
}

export function formatDayOrderHolidayLabel(name: string, date: string, endDate?: string): string {
  const parse = (iso: string) => {
    const parts = iso.split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
    const [y, m, d] = parts;
    return { y, m, d, dt: new Date(y, m - 1, d) };
  };
  const start = parse(date);
  if (!start) return name;
  const mStr = (dt: Date) => dt.toLocaleDateString('en-US', { month: 'short' });
  if (!endDate || endDate <= date) {
    return `${name} · ${mStr(start.dt)} ${start.d}`;
  }
  const end = parse(endDate);
  if (!end) return `${name} · ${mStr(start.dt)} ${start.d}`;
  if (start.y === end.y && start.m === end.m) {
    return `${name} · ${mStr(start.dt)} ${start.d}–${end.d}`;
  }
  return `${name} · ${mStr(start.dt)} ${start.d} – ${mStr(end.dt)} ${end.d}`;
}
