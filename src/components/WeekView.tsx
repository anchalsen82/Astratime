import React from 'react';
import { ChevronLeft, ChevronRight, FlaskConical } from 'lucide-react';
import {
  DAY_SHORT,
  SATURDAY_DAY_INDEX,
  SUNDAY_DAY_INDEX,
  formatHour,
  getScheduleHourRange,
  getSessionTitle,
  isValidClassSession,
  type ClassSession,
  type SubjectInfo,
  type SubjectKey,
  type TimetableMeta,
  type WorkingDaysConfig,
} from '../data/timetable';
import {
  formatShortDateLabel,
  getDisplayedWeekDates,
  toLocalDateKey,
  type SavedAcademicCalendar,
} from '../lib/academicCalendar';
import {
  DEFAULT_DAY_ORDER_CONFIG,
  resolveDayOrderForDate,
  type DayOrderConfig,
} from '../lib/dayOrder';

interface WeekViewProps {
  now: Date;
  todayIndex: number;
  weekOffset: number;
  onChangeWeekOffset: (nextOffset: number) => void;
  academicCalendars: SavedAcademicCalendar[];
  workingDays: WorkingDaysConfig;
  dayOrderConfig?: DayOrderConfig;
  meta: TimetableMeta;
  subjects: Record<SubjectKey, SubjectInfo>;
  schedule: ClassSession[][];
  use24h: boolean;
  customNames: Partial<Record<SubjectKey, string>>;
  onOpenSession: (session: ClassSession, date: Date, dayOrderLabel?: string) => void;
}

export const WeekView: React.FC<WeekViewProps> = ({
  now,
  todayIndex,
  weekOffset,
  onChangeWeekOffset,
  workingDays,
  dayOrderConfig = DEFAULT_DAY_ORDER_CONFIG,
  meta,
  subjects,
  schedule,
  use24h,
  customNames,
  onOpenSession,
}) => {
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const weekDates = getDisplayedWeekDates(now, weekOffset);
  const dayOrderEnabled = dayOrderConfig.enabled;

  const weekResolutions = weekDates.map((d) =>
    dayOrderEnabled ? resolveDayOrderForDate(dayOrderConfig, toLocalDateKey(d)) : null
  );

  const visibleDayIndices = [
    0,
    1,
    2,
    3,
    4,
    ...(workingDays.saturdayWorking ||
    (dayOrderEnabled &&
      (dayOrderConfig.saturdayDefaultWorking || Boolean(weekResolutions[SATURDAY_DAY_INDEX]?.isWorkingDay)))
      ? [SATURDAY_DAY_INDEX]
      : []),
    ...(workingDays.sundayWorking ||
    (dayOrderEnabled &&
      (dayOrderConfig.sundayDefaultWorking || Boolean(weekResolutions[SUNDAY_DAY_INDEX]?.isWorkingDay)))
      ? [SUNDAY_DAY_INDEX]
      : []),
  ];

  const getSessionsForColumn = (dayIdx: number): ClassSession[] => {
    if (!dayOrderEnabled) return schedule[dayIdx] ?? [];
    const res = weekResolutions[dayIdx];
    if (!res || !res.isWorkingDay || res.timetableDayIndex === null) return [];
    return schedule[res.timetableDayIndex] ?? [];
  };

  const visibleSchedule = visibleDayIndices.map((idx) => getSessionsForColumn(idx));
  const { minHour, maxHour } = getScheduleHourRange(visibleSchedule);
  const hours = Array.from({ length: maxHour - minHour }, (_, i) => minHour + i);
  const gridTemplateColumns = `76px repeat(${visibleDayIndices.length}, minmax(0, 1fr))`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#131629] dark:text-[#eef0fa]">
              Weekly schedule
            </h1>
            <div className="inline-flex items-center gap-1 ml-1">
              <button
                type="button"
                onClick={() => onChangeWeekOffset(weekOffset - 1)}
                aria-label="Previous week"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e4e7f0] dark:border-[#2a2f52] bg-white dark:bg-[#171a2f] text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa] transition-colors"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onChangeWeekOffset(weekOffset + 1)}
                aria-label="Next week"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e4e7f0] dark:border-[#2a2f52] bg-white dark:bg-[#171a2f] text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa] transition-colors"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              {weekOffset !== 0 && (
                <button
                  type="button"
                  onClick={() => onChangeWeekOffset(0)}
                  className="ml-1 text-xs font-medium text-[#2f5ee0] dark:text-[#89abff] hover:underline whitespace-nowrap"
                >
                  This week
                </button>
              )}
            </div>
          </div>
          <p className="mt-1 text-sm text-[#585e7a] dark:text-[#9ba1bf]">
            Section {meta.sectionName}
            {meta.yearLabel.trim() ? ` · ${meta.yearLabel.trim()}` : ''} ·{' '}
            {formatShortDateLabel(weekDates[visibleDayIndices[0]])} –{' '}
            {formatShortDateLabel(weekDates[visibleDayIndices[visibleDayIndices.length - 1]])} ·{' '}
            {formatHour(minHour, use24h)} – {formatHour(maxHour, use24h)}. Select any slot for details.
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] overflow-hidden">
        <div className="overflow-x-auto">
          <div className={visibleDayIndices.length > 5 ? 'min-w-[920px]' : 'min-w-[760px]'}>
            <div
              className="grid border-b border-[#e4e7f0] dark:border-[#262a47] bg-[#f8f9fd] dark:bg-[#14172b]"
              style={{ gridTemplateColumns }}
            >
              <div className="px-3 py-3 text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf]">
                Time
              </div>
              {visibleDayIndices.map((dayIdx) => {
                const day = DAY_SHORT[dayIdx];
                const isToday = weekOffset === 0 && dayIdx === todayIndex;
                const dateLabel = formatShortDateLabel(weekDates[dayIdx]);
                const res = weekResolutions[dayIdx];
                return (
                  <div
                    key={day}
                    className={`px-3 py-3 text-sm font-semibold border-l border-[#eef0f6] dark:border-[#232745] ${
                      isToday
                        ? 'text-[#2f5ee0] dark:text-[#89abff]'
                        : 'text-[#131629] dark:text-[#eef0fa]'
                    }`}
                  >
                    <div>
                      <span>{day}</span>
                      <span className="ml-1.5 text-xs font-normal text-[#585e7a] dark:text-[#9ba1bf] tabular-nums">
                        {dateLabel}
                      </span>
                      {isToday ? <span className="text-xs font-medium"> · Today</span> : null}
                    </div>
                    {dayOrderEnabled && res && (
                      <div className="mt-0.5 text-[11px] font-medium">
                        {res.isWorkingDay && res.dayOrder ? (
                          <span className="text-[#2850be] dark:text-[#9cb7ff]">
                            Day {res.dayOrder} · {res.timetableDayName?.slice(0, 3)} TT
                          </span>
                        ) : res.status === 'holiday' ? (
                          <span className="text-[#a12a22] dark:text-[#f8b4ae] truncate block">
                            {res.holidayName ?? 'Holiday'}
                          </span>
                        ) : (
                          <span className="text-[#848aa6] dark:text-[#7880a3]">Off</span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div
              className="grid relative"
              style={{
                gridTemplateColumns,
                gridTemplateRows: `repeat(${hours.length}, 72px)`,
              }}
            >
              {hours.map((hour, rIdx) => (
                <div
                  key={`t-${hour}`}
                  className="px-3 pt-2 font-mono text-xs tabular-nums text-[#585e7a] dark:text-[#9ba1bf] border-b border-[#eef0f6] dark:border-[#232745]"
                  style={{ gridColumn: 1, gridRow: rIdx + 1 }}
                >
                  {formatHour(hour, use24h)}
                </div>
              ))}

              {hours.map((hour, rIdx) =>
                visibleDayIndices.map((dayIdx, colIdx) => (
                  <div
                    key={`cell-${dayIdx}-${hour}`}
                    className={`border-l border-b border-[#eef0f6] dark:border-[#232745] ${
                      weekOffset === 0 && dayIdx === todayIndex ? 'bg-[#f4f7ff]/60 dark:bg-[#1a1f3d]/50' : ''
                    }`}
                    style={{ gridColumn: colIdx + 2, gridRow: rIdx + 1 }}
                  />
                ))
              )}

              {visibleDayIndices.map((dayIdx, colIdx) => {
                const colDate = weekDates[dayIdx];
                const res = weekResolutions[dayIdx];
                const colDayOrderLabel =
                  dayOrderEnabled && res?.isWorkingDay && res.dayOrder
                    ? `Day ${res.dayOrder} · ${res.timetableDayName} Timetable`
                    : undefined;
                const daySessions = getSessionsForColumn(dayIdx);
                return daySessions.map((session) => {
                  if (!isValidClassSession(session)) return null;
                  const subject = subjects[session.subjectKey];
                  if (!subject) return null;
                  const rowStart = session.startHour - minHour + 1;
                  const rowSpan = session.endHour - session.startHour;
                  const isNow =
                    weekOffset === 0 &&
                    dayIdx === todayIndex &&
                    currentMinutes >= session.startHour * 60 &&
                    currentMinutes < session.endHour * 60;

                  return (
                    <button
                      key={`${dayIdx}-${session.id}`}
                      type="button"
                      onClick={() => onOpenSession(session, colDate, colDayOrderLabel)}
                      style={{
                        gridColumn: colIdx + 2,
                        gridRow: `${rowStart} / span ${rowSpan}`,
                      }}
                      className={`m-1.5 z-10 flex flex-col justify-between rounded-xl border p-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#2f5ee0] ${
                        isNow
                          ? 'border-[#e4c462] dark:border-[#78611a] bg-[#fff6d6] dark:bg-[#3a2f10]'
                          : 'border-[#e4e7f0] dark:border-[#2a2f52] bg-white dark:bg-[#1d213d] hover:border-[#2f5ee0] dark:hover:border-[#5b82f2]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: subject.color }}
                            aria-hidden="true"
                          />
                          <span className="text-xs font-semibold text-[#131629] dark:text-[#eef0fa] truncate">
                            {getSessionTitle(session, subjects, customNames)}
                          </span>
                        </div>
                        {rowSpan >= 2 && subject.teacher && (
                          <div className="mt-1 text-[11px] text-[#585e7a] dark:text-[#9ba1bf] truncate">
                            {subject.teacher}
                          </div>
                        )}
                        {session.isLab && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-[#7c3aed] dark:text-[#c4b5fd]">
                            <FlaskConical className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Lab</span>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-1 text-[11px] font-mono tabular-nums text-[#585e7a] dark:text-[#9ba1bf]">
                        <span>{session.room ? `Rm ${session.room}` : '—'}</span>
                        <span>{rowSpan > 1 ? `${rowSpan}h` : '1h'}</span>
                      </div>
                    </button>
                  );
                });
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
