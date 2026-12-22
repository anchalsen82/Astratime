export type SubjectKey = string;

export interface TimetableMeta {
  sectionName: string;
  yearLabel: string;
  subtitle: string;
  appName?: string;
}

export const DEFAULT_TIMETABLE_META: TimetableMeta = {
  sectionName: '24S20',
  yearLabel: 'III Year',
  subtitle: '',
  appName: 'AstraTime',
};

export function getAppTitle(meta: TimetableMeta): string {
  const custom = meta.appName?.trim();
  if (custom) return custom;
  return DEFAULT_TIMETABLE_META.appName ?? 'AstraTime';
}

export interface SubjectInfo {
  key: SubjectKey;
  code: string;
  teacher: string;
  defaultRoom?: string;
  color: string;
  isBreak?: boolean;
}

export interface ClassSession {
  id: string;
  dayIndex: number; // 0 = Mon ... 4 = Fri
  startHour: number; // 24h integer (0..23)
  endHour: number; // 24h integer (1..24)
  subjectKey: SubjectKey;
  room: string;
  isLab: boolean;
}

export interface FreeSlot {
  id: string;
  dayIndex: number;
  startHour: number;
  endHour: number;
  isFree: true;
}

export type DayEntry = (ClassSession & { isFree?: false }) | FreeSlot;

export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] as const;
export const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;

export const PRESET_SUBJECT_COLORS = [
  '#2f6fe0',
  '#3a9d50',
  '#7c5cd6',
  '#0f9d9a',
  '#a23bc4',
  '#f08c00',
  '#e0457b',
  '#d9483b',
  '#2b8a9e',
  '#5c7cfa',
  '#4c6ef5',
  '#66a80f',
];

export const DEFAULT_SUBJECTS: Record<SubjectKey, SubjectInfo> = {
  A: {
    key: 'A',
    code: '213ADS4314',
    teacher: 'Mr. Sivamurugan C',
    defaultRoom: '8609',
    color: '#2f6fe0',
  },
  B: {
    key: 'B',
    code: '212CSE1101',
    teacher: 'Dr. Bharath Singh J',
    defaultRoom: '8609',
    color: '#3a9d50',
  },
  C: {
    key: 'C',
    code: '212CSE3304',
    teacher: 'Dr. Murugeswari R',
    defaultRoom: '8609',
    color: '#7c5cd6',
  },
  D: {
    key: 'D',
    code: '213CSE4301',
    teacher: 'Dr. Balakrishnan D',
    defaultRoom: '8609',
    color: '#0f9d9a',
  },
  I: {
    key: 'I',
    code: 'Innovation-S1',
    teacher: 'Mr. M. Sankaramuthukumar',
    defaultRoom: '7209',
    color: '#a23bc4',
  },
  X: {
    key: 'X',
    code: 'Design Build Operate',
    teacher: '',
    defaultRoom: '',
    color: '#f08c00',
  },
  L: {
    key: 'L',
    code: 'Lunch',
    teacher: '',
    defaultRoom: '',
    color: '#e0457b',
    isBreak: true,
  },
};

// Exact schedule parsed from 24S20-timetable_c0fb0d4e.html
const RAW_WEEK = [
  '9 10 C 8609,10 11 B 8609,11 12 D 8609,12 13 B 8609,13 14 L -,14 15 A 8609,15 17 I 7209',
  '9 10 A 9312-B,10 11 B 8609,11 12 D 8609,12 13 L -,14 15 C 8609,15 17 D 9312-B L',
  '9 10 A 8609,10 11 B 8609,11 12 C 8609,12 13 L -,13 14 D 8609,15 17 I 7209',
  '9 10 D 8609,10 11 C 8401,11 12 C 8609,12 13 A 8609,13 14 L -,14 15 X -,15 17 C 8401 L',
  '9 10 D 8609,10 12 A 8301-B L,12 13 L -,13 14 A 8606,15 17 X -',
];

export const DEFAULT_WEEKLY_SCHEDULE: ClassSession[][] = RAW_WEEK.map((dayStr, dayIndex) =>
  dayStr.split(',').map((entry) => {
    const [s, e, k, r, l] = entry.split(' ');
    const startHour = Number(s);
    const endHour = Number(e);
    return {
      id: `${dayIndex}-${startHour}-${k}`,
      dayIndex,
      startHour,
      endHour,
      subjectKey: k,
      room: r === '-' ? '' : r,
      isLab: Boolean(l),
    };
  })
);

export function cloneDefaultSubjects(): Record<SubjectKey, SubjectInfo> {
  const out: Record<SubjectKey, SubjectInfo> = {};
  for (const [k, v] of Object.entries(DEFAULT_SUBJECTS)) {
    out[k] = { ...v };
  }
  return out;
}

export function cloneDefaultSchedule(): ClassSession[][] {
  return DEFAULT_WEEKLY_SCHEDULE.map((day) => day.map((s) => ({ ...s })));
}

export function sortScheduleDay(sessions: ClassSession[]): ClassSession[] {
  return [...sessions].sort((a, b) => a.startHour - b.startHour || a.endHour - b.endHour);
}

export function getDayEntriesWithGaps(
  schedule: ClassSession[][],
  subjects: Record<SubjectKey, SubjectInfo>,
  dayIndex: number
): DayEntry[] {
  const sessions = sortScheduleDay(
    (schedule[dayIndex] ?? []).filter((s) => Boolean(subjects[s.subjectKey]))
  );
  const entries: DayEntry[] = [];
  for (let i = 0; i < sessions.length; i++) {
    const curr = sessions[i];
    if (i > 0) {
      const prev = sessions[i - 1];
      if (curr.startHour > prev.endHour) {
        entries.push({
          id: `free-${dayIndex}-${prev.endHour}`,
          dayIndex,
          startHour: prev.endHour,
          endHour: curr.startHour,
          isFree: true,
        });
      }
    }
    entries.push(curr);
  }
  return entries;
}

export function formatHour(hour24: number, use24h = false): string {
  if (use24h) {
    return `${String(hour24).padStart(2, '0')}:00`;
  }
  const h12 = ((hour24 + 11) % 12) + 1;
  return `${h12}:00`;
}

export function formatHourWithPeriod(hour24: number, use24h = false): string {
  if (use24h) {
    return `${String(hour24).padStart(2, '0')}:00`;
  }
  const h12 = ((hour24 + 11) % 12) + 1;
  const period = hour24 >= 12 ? 'PM' : 'AM';
  return `${h12}:00 ${period}`;
}

export function formatMinutesAsClock(totalMinutes: number, use24h = false): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  if (use24h) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  const h12 = ((h + 11) % 12) + 1;
  const period = h >= 12 ? 'PM' : 'AM';
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

export function getWeekdayIndex(date: Date): number {
  const day = date.getDay();
  return day >= 1 && day <= 5 ? day - 1 : -1;
}

export function getSessionTitle(
  session: ClassSession,
  subjects: Record<SubjectKey, SubjectInfo>,
  customNames: Partial<Record<SubjectKey, string>>
): string {
  const subject = subjects[session.subjectKey];
  if (!subject) return 'Unknown Subject';
  const base = customNames[session.subjectKey]?.trim() || subject.code;
  return session.isLab ? `${base} Lab` : base;
}

export function getDurationLabel(startHour: number, endHour: number): string {
  const hours = endHour - startHour;
  return hours === 1 ? '1 hr' : `${hours} hrs`;
}

export function formatCountdown(totalSeconds: number): string {
  if (totalSeconds <= 0) return '0m 00s';
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) {
    return `${h}h ${String(m).padStart(2, '0')}m`;
  }
  return `${m}m ${String(s).padStart(2, '0')}s`;
}

export interface DayStats {
  totalSessions: number;
  classCount: number;
  labCount: number;
  totalHours: number;
  firstStart: number | null;
  lastEnd: number | null;
}

export function getDayStats(
  schedule: ClassSession[][],
  subjects: Record<SubjectKey, SubjectInfo>,
  dayIndex: number
): DayStats {
  const sessions = sortScheduleDay(
    (schedule[dayIndex] ?? []).filter((s) => Boolean(subjects[s.subjectKey]))
  );
  const instructional = sessions.filter((s) => !subjects[s.subjectKey]?.isBreak);
  return {
    totalSessions: sessions.length,
    classCount: instructional.length,
    labCount: instructional.filter((s) => s.isLab).length,
    totalHours: instructional.reduce((sum, s) => sum + (s.endHour - s.startHour), 0),
    firstStart: sessions.length ? sessions[0].startHour : null,
    lastEnd: sessions.length ? sessions[sessions.length - 1].endHour : null,
  };
}

export interface SubjectStats {
  subject: SubjectInfo;
  sessionCount: number;
  weeklyHours: number;
  lectureHours: number;
  labHours: number;
  rooms: string[];
  days: number[];
}

export function getSubjectStats(
  key: SubjectKey,
  subjects: Record<SubjectKey, SubjectInfo>,
  schedule: ClassSession[][]
): SubjectStats {
  const subject = subjects[key];
  const allSessions = schedule.flat();
  const sessions = allSessions.filter((s) => s.subjectKey === key);
  const lectureHours = sessions
    .filter((s) => !s.isLab)
    .reduce((sum, s) => sum + (s.endHour - s.startHour), 0);
  const labHours = sessions
    .filter((s) => s.isLab)
    .reduce((sum, s) => sum + (s.endHour - s.startHour), 0);
  const rooms = Array.from(new Set(sessions.map((s) => s.room).filter(Boolean)));
  const days = Array.from(new Set(sessions.map((s) => s.dayIndex))).sort((a, b) => a - b);
  return {
    subject,
    sessionCount: sessions.length,
    weeklyHours: lectureHours + labHours,
    lectureHours,
    labHours,
    rooms,
    days,
  };
}

export function findNextWeekdaySession(
  schedule: ClassSession[][],
  subjects: Record<SubjectKey, SubjectInfo>,
  dayIndex: number,
  minutesSinceMidnight: number,
  includeLunch = true
): { session: ClassSession; dayOffset: number; minutesUntil: number } | null {
  if (dayIndex >= 0 && dayIndex < 5) {
    const daySessions = sortScheduleDay(
      (schedule[dayIndex] ?? []).filter((s) => Boolean(subjects[s.subjectKey]))
    );
    const todayMatch = daySessions.find(
      (s) =>
        s.startHour * 60 > minutesSinceMidnight &&
        (includeLunch || !subjects[s.subjectKey]?.isBreak)
    );
    if (todayMatch) {
      return {
        session: todayMatch,
        dayOffset: 0,
        minutesUntil: todayMatch.startHour * 60 - minutesSinceMidnight,
      };
    }
  }
  const jsDay = dayIndex === -1 ? new Date().getDay() : dayIndex + 1;
  for (let offset = 1; offset <= 7; offset++) {
    const nextJsDay = (jsDay + offset) % 7;
    if (nextJsDay >= 1 && nextJsDay <= 5) {
      const nextIdx = nextJsDay - 1;
      const daySessions = sortScheduleDay(
        (schedule[nextIdx] ?? []).filter((s) => Boolean(subjects[s.subjectKey]))
      );
      const first = daySessions.find((s) => includeLunch || !subjects[s.subjectKey]?.isBreak);
      if (first) {
        return {
          session: first,
          dayOffset: offset,
          minutesUntil: offset * 1440 + first.startHour * 60 - minutesSinceMidnight,
        };
      }
    }
  }
  return null;
}

export function getScheduleHourRange(schedule: ClassSession[][]): { minHour: number; maxHour: number } {
  let minHour = 9;
  let maxHour = 17;
  schedule.flat().forEach((s) => {
    if (s.startHour < minHour) minHour = s.startHour;
    if (s.endHour > maxHour) maxHour = s.endHour;
  });
  return { minHour: Math.max(0, minHour), maxHour: Math.min(24, maxHour) };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export interface ICSExportOptions {
  alertAtStart?: boolean;
  includeLunch?: boolean;
  mutedSubjects?: SubjectKey[];
}

export function generateICS(
  schedule: ClassSession[][],
  subjects: Record<SubjectKey, SubjectInfo>,
  leadMinutes: number,
  customNames: Partial<Record<SubjectKey, string>>,
  meta: TimetableMeta = DEFAULT_TIMETABLE_META,
  options: ICSExportOptions = {}
): string {
  const { alertAtStart = false, includeLunch = true, mutedSubjects = [] } = options;
  const now = new Date();
  const calTitle = meta.appName?.trim()
    ? meta.appName.trim()
    : [meta.sectionName, meta.yearLabel, 'Timetable'].filter(Boolean).join(' ');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//AstraTime//Offline PWA//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${calTitle}`,
  ];

  const monday = new Date(now);
  const diffToMon = (now.getDay() + 6) % 7;
  monday.setDate(now.getDate() - diffToMon);
  monday.setHours(0, 0, 0, 0);

  const byDayCodes = ['MO', 'TU', 'WE', 'TH', 'FR'];

  schedule.flat().forEach((session) => {
    const subject = subjects[session.subjectKey];
    if (!subject) return;
    if (!includeLunch && subject.isBreak) return;
    if (mutedSubjects.includes(session.subjectKey)) return;

    const startDate = new Date(monday);
    startDate.setDate(monday.getDate() + session.dayIndex);
    const y = startDate.getFullYear();
    const m = pad2(startDate.getMonth() + 1);
    const d = pad2(startDate.getDate());
    const dtStart = `${y}${m}${d}T${pad2(session.startHour)}0000`;
    const dtEnd = `${y}${m}${d}T${pad2(session.endHour)}0000`;
    const title = getSessionTitle(session, subjects, customNames);
    const descriptionParts = [
      subject.code !== title ? `Code: ${subject.code}` : '',
      session.isLab ? 'Type: Lab session' : '',
      subject.teacher ? `Faculty: ${subject.teacher}` : '',
      session.room ? `Room: ${session.room}` : '',
    ].filter(Boolean);

    lines.push(
      'BEGIN:VEVENT',
      `UID:astratime-${session.id}@timetable.local`,
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      `RRULE:FREQ=WEEKLY;BYDAY=${byDayCodes[session.dayIndex]}`,
      `SUMMARY:${title}`,
      session.room ? `LOCATION:Room ${session.room}` : '',
      descriptionParts.length ? `DESCRIPTION:${descriptionParts.join('\\n')}` : '',
      'BEGIN:VALARM',
      `TRIGGER:-PT${leadMinutes}M`,
      'ACTION:DISPLAY',
      `DESCRIPTION:${title}${session.room ? ` in Room ${session.room}` : ''} starts in ${leadMinutes} minutes`,
      'END:VALARM'
    );

    if (alertAtStart) {
      lines.push(
        'BEGIN:VALARM',
        'TRIGGER:PT0M',
        'ACTION:DISPLAY',
        `DESCRIPTION:${title}${session.room ? ` in Room ${session.room}` : ''} is starting now`,
        'END:VALARM'
      );
    }

    lines.push('END:VEVENT');
  });

  lines.push('END:VCALENDAR');
  return lines.filter(Boolean).join('\r\n');
}
