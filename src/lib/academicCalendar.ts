export type AcademicEventType = 'holiday' | 'exam' | 'event' | 'other';

export interface AcademicEvent {
  id: string;
  date: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD (inclusive)
  name: string;
  emoji: string;
  type: AcademicEventType;
  replacesClasses: boolean;
  disableNotifications: boolean;
  notes?: string;
  calendarId: string;
}

export interface ParsedAcademicEventDraft {
  id: string;
  selected: boolean;
  date: string;
  endDate?: string;
  name: string;
  emoji: string;
  type: AcademicEventType;
  replacesClasses: boolean;
  disableNotifications: boolean;
  notes?: string;
}

export interface SavedAcademicCalendar {
  id: string;
  title: string;
  academicYear: string;
  fileName: string;
  uploadedAt: string; // ISO
  events: AcademicEvent[];
}

export interface ParsedCalendarResponse {
  calendarTitle: string;
  academicYear: string;
  events: Omit<AcademicEvent, 'id' | 'calendarId'>[];
}

const ACADEMIC_CALENDARS_KEY = '24s20-academic-calendars';

const EVENT_TYPE_PRIORITY: Record<AcademicEventType, number> = {
  holiday: 0,
  exam: 1,
  event: 2,
  other: 3,
};

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatShortDateLabel(date: Date): string {
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDateRangeLabel(startIso: string, endIso?: string): string {
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  };
  if (!endIso || endIso === startIso) return fmt(startIso);
  return `${fmt(startIso)} – ${fmt(endIso)}`;
}

export function formatCompactEventDateRange(startIso: string, endIso?: string): string {
  const parse = (iso: string) => {
    const parts = iso.split('-').map(Number);
    if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
    const [y, m, d] = parts;
    return { y, m, d, dt: new Date(y, m - 1, d) };
  };
  const start = parse(startIso);
  if (!start) return startIso;
  const monthFmt = (dt: Date) => dt.toLocaleDateString('en-US', { month: 'short' });

  if (!endIso || endIso <= startIso) {
    return `${monthFmt(start.dt)} ${start.d}`;
  }
  const end = parse(endIso);
  if (!end) {
    return `${monthFmt(start.dt)} ${start.d}`;
  }
  if (start.y === end.y && start.m === end.m) {
    return `${monthFmt(start.dt)} ${start.d}–${end.d}`;
  }
  return `${monthFmt(start.dt)} ${start.d} – ${monthFmt(end.dt)} ${end.d}`;
}

/**
 * Returns the 7 local Dates (Mon..Sun) for the currently viewed ISO week.
 */
export function getDisplayedWeekDates(now: Date, weekOffset = 0): Date[] {
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = base.getDay(); // 0=Sun..6=Sat
  const diffToMonday = -((day + 6) % 7);
  base.setDate(base.getDate() + diffToMonday + weekOffset * 7);

  return Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + idx);
    return d;
  });
}

export function loadAcademicCalendars(): SavedAcademicCalendar[] {
  try {
    const raw = localStorage.getItem(ACADEMIC_CALENDARS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedAcademicCalendar[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (cal) => cal && typeof cal.id === 'string' && Array.isArray(cal.events)
    );
  } catch {
    return [];
  }
}

export function saveAcademicCalendars(calendars: SavedAcademicCalendar[]): void {
  try {
    localStorage.setItem(ACADEMIC_CALENDARS_KEY, JSON.stringify(calendars));
  } catch {
    // ignore storage quota errors
  }
}

export function mergeAcademicCalendar(
  existing: SavedAcademicCalendar[],
  incoming: SavedAcademicCalendar
): SavedAcademicCalendar[] {
  const normKey = (c: { title: string; academicYear: string }) =>
    `${c.title.trim().toLowerCase()}|${c.academicYear.trim().toLowerCase()}`;
  const targetKey = normKey(incoming);
  const filtered = existing.filter((c) => normKey(c) !== targetKey && c.id !== incoming.id);
  return [...filtered, incoming].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

export function getEventsForDate(
  calendars: SavedAcademicCalendar[],
  dateKey: string
): AcademicEvent[] {
  if (!calendars.length) return [];
  const matches: AcademicEvent[] = [];
  const seen = new Set<string>();

  for (const cal of calendars) {
    for (const ev of cal.events) {
      const start = ev.date;
      const end = ev.endDate && ev.endDate >= ev.date ? ev.endDate : ev.date;
      if (dateKey >= start && dateKey <= end) {
        const key = `${ev.date}|${ev.endDate ?? ''}|${ev.name.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          matches.push(ev);
        }
      }
    }
  }

  matches.sort(
    (a, b) =>
      EVENT_TYPE_PRIORITY[a.type] - EVENT_TYPE_PRIORITY[b.type] ||
      Number(b.replacesClasses) - Number(a.replacesClasses) ||
      a.name.localeCompare(b.name)
  );
  return matches;
}

export function isFullHolidayDate(events: AcademicEvent[]): boolean {
  return events.some((e) => e.type === 'holiday' && e.replacesClasses);
}

const NON_WORKING_KEYWORD_RE =
  /\b(holidays?|vacations?|semester\s+breaks?|festival\s+breaks?|winter\s+breaks?|summer\s+breaks?|study\s+breaks?|mid[\s-]?sem(?:ester)?\s+breaks?|pongal\s+breaks?|diwali\s+breaks?|christmas\s+breaks?|term\s+breaks?|puja\s+breaks?|non[\s-]?working\s+days?|no\s+class(?:es)?|suspension\s+of\s+class(?:es)?|declared\s+holiday|public\s+holiday|college\s+closed|university\s+closed|campus\s+closed|off\s+day)\b/i;

/**
 * Returns true when an uploaded academic calendar entry represents a holiday,
 * festival break, semester break, vacation, or other non-working day.
 */
export function isCalendarEventHolidayOrBreak(event: AcademicEvent): boolean {
  if (event.type === 'holiday') return true;
  const combined = `${event.name ?? ''} ${event.notes ?? ''}`.trim();
  if (!combined) return false;
  return NON_WORKING_KEYWORD_RE.test(combined);
}

export function getPrimaryReplacingEvent(events: AcademicEvent[]): AcademicEvent | null {
  return events.find((e) => e.replacesClasses) ?? null;
}

export function getNotificationPauseEvent(
  calendars: SavedAcademicCalendar[],
  dateKey: string
): AcademicEvent | null {
  const events = getEventsForDate(calendars, dateKey);
  return events.find((e) => e.disableNotifications) ?? null;
}

export function getEventBadgeTextClasses(type: AcademicEventType): string {
  switch (type) {
    case 'holiday':
      return 'text-[#b42318] dark:text-[#fda29b]';
    case 'exam':
      return 'text-[#b54708] dark:text-[#fec84b]';
    case 'event':
      return 'text-[#2f5ee0] dark:text-[#89abff]';
    case 'other':
    default:
      return 'text-[#0f766e] dark:text-[#5eead4]';
  }
}

export function getEventSummaryLabelClasses(type: AcademicEventType): string {
  switch (type) {
    case 'holiday':
      return 'border-[#f5d0cc] bg-[#fef3f2] text-[#a12a22] dark:border-[#5b2a29] dark:bg-[#2c191a] dark:text-[#f8b4ae]';
    case 'exam':
      return 'border-[#f5dfb3] bg-[#fffaeb] text-[#9a5508] dark:border-[#5e471b] dark:bg-[#2c2414] dark:text-[#f6d080]';
    case 'event':
      return 'border-[#d6e2fc] bg-[#f4f7ff] text-[#2850be] dark:border-[#28396b] dark:bg-[#17203b] dark:text-[#9cb7ff]';
    case 'other':
    default:
      return 'border-[#c8e7e2] bg-[#f0fdfa] text-[#0f6b64] dark:border-[#1f4d48] dark:bg-[#132927] dark:text-[#7ee2d7]';
  }
}

export function getDefaultEmojiForEvent(type: AcademicEventType, name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('christmas')) return '🎄';
  if (
    lower.includes('pongal') ||
    lower.includes('sankranti') ||
    lower.includes('diwali') ||
    lower.includes('holi') ||
    lower.includes('eid')
  ) {
    return '🎉';
  }
  if (lower.includes('republic') || lower.includes('independence') || lower.includes('gandhi')) {
    return '🇮🇳';
  }
  if (
    lower.includes('university day') ||
    lower.includes('convocation') ||
    lower.includes('graduation')
  ) {
    return '🎓';
  }
  if (type === 'exam') return '📝';
  if (type === 'holiday') return '🎉';
  if (type === 'event') return '🎓';
  return '📅';
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export async function parseAcademicCalendarFile(file: File): Promise<ParsedCalendarResponse> {
  const supportedTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'application/pdf']);
  if (!supportedTypes.has(file.type)) {
    throw new Error('Please upload a PNG, JPEG, WebP image, or PDF academic calendar.');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('File is larger than 12 MB. Please upload a smaller image or PDF.');
  }

  const base64Data = await fileToBase64(file);
  const response = await fetch('/api/calendar/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mimeType: file.type,
      base64Data,
      fileName: file.name,
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as Partial<ParsedCalendarResponse> & {
    error?: string;
  };

  if (!response.ok) {
    throw new Error(payload.error || 'Failed to analyze the academic calendar.');
  }

  return {
    calendarTitle: payload.calendarTitle?.trim() || file.name.replace(/\.[^.]+$/, ''),
    academicYear: payload.academicYear?.trim() || '',
    events: Array.isArray(payload.events) ? payload.events : [],
  };
}
