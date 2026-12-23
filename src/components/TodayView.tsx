import React from 'react';
import {
  Bell,
  BellOff,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  FileText,
  FlaskConical,
  GraduationCap,
  MapPin,
  Sparkles,
  User,
} from 'lucide-react';
import {
  DAY_NAMES,
  DAY_SHORT,
  findNextWeekdaySession,
  formatCountdown,
  formatHour,
  formatHourWithPeriod,
  formatMinutesAsClock,
  getDayEntriesWithGaps,
  getDayStats,
  getDurationLabel,
  getSessionTitle,
  isDayWorking,
  type ClassSession,
  type SubjectInfo,
  type SubjectKey,
  type TimetableMeta,
  type WorkingDaysConfig,
} from '../data/timetable';
import type { AlertSettings } from '../lib/alerts';
import {
  formatCompactEventDateRange,
  formatShortDateLabel,
  getDisplayedWeekDates,
  getEventSummaryLabelClasses,
  getEventsForDate,
  toLocalDateKey,
  type AcademicEventType,
  type SavedAcademicCalendar,
} from '../lib/academicCalendar';
import {
  DEFAULT_DAY_ORDER_CONFIG,
  findNextWorkingDayResolution,
  formatDayOrderHolidayLabel,
  resolveDayOrderForDate,
  type DayOrderConfig,
} from '../lib/dayOrder';

const EventTypeIcon: React.FC<{ type: AcademicEventType }> = ({ type }) => {
  switch (type) {
    case 'holiday':
      return <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'exam':
      return <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'event':
      return <GraduationCap className="h-3 w-3 shrink-0" aria-hidden="true" />;
    default:
      return <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />;
  }
};

interface TodayViewProps {
  now: Date;
  todayIndex: number; // 0 = Mon ... 5 = Sat, 6 = Sun
  selectedDay: number;
  onSelectDay: (dayIndex: number) => void;
  weekOffset: number;
  onChangeWeekOffset: (nextOffset: number) => void;
  academicCalendars: SavedAcademicCalendar[];
  workingDays: WorkingDaysConfig;
  dayOrderConfig?: DayOrderConfig;
  meta: TimetableMeta;
  subjects: Record<SubjectKey, SubjectInfo>;
  schedule: ClassSession[][];
  settings: AlertSettings;
  customNames: Partial<Record<SubjectKey, string>>;
  onOpenSession: (session: ClassSession, date: Date, dayOrderLabel?: string) => void;
  onNavigateAlerts: () => void;
  onNavigateAdmin: () => void;
}

export const TodayView: React.FC<TodayViewProps> = ({
  now,
  todayIndex,
  selectedDay,
  onSelectDay,
  weekOffset,
  onChangeWeekOffset,
  academicCalendars,
  workingDays,
  dayOrderConfig = DEFAULT_DAY_ORDER_CONFIG,
  meta,
  subjects,
  schedule,
  settings,
  customNames,
  onOpenSession,
  onNavigateAlerts,
  onNavigateAdmin,
}) => {
  const currentSeconds = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  const weekDates = getDisplayedWeekDates(now, weekOffset);
  const selectedDate = weekDates[selectedDay] ?? weekDates[0];
  const selectedDateKey = toLocalDateKey(selectedDate);
  const todayDateKey = toLocalDateKey(now);

  const dayOrderEnabled = dayOrderConfig.enabled;
  const selectedDayOrder = dayOrderEnabled
    ? resolveDayOrderForDate(dayOrderConfig, selectedDateKey)
    : null;
  const todayDayOrder = dayOrderEnabled
    ? resolveDayOrderForDate(dayOrderConfig, todayDateKey)
    : null;

  const calendarEvents = getEventsForDate(academicCalendars, selectedDateKey);
  const normalizeLabel = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const dayOrderHolidayBadge =
    dayOrderEnabled &&
    selectedDayOrder &&
    selectedDayOrder.status === 'holiday' &&
    selectedDayOrder.holidayName
      ? (() => {
          const targetNorm = normalizeLabel(selectedDayOrder.holidayName);
          const alreadyListed = calendarEvents.some((ev) => {
            const evNorm = normalizeLabel(ev.name);
            return evNorm === targetNorm || evNorm.includes(targetNorm) || targetNorm.includes(evNorm);
          });
          if (alreadyListed) return null;
          return {
            id: `do-hol-${selectedDayOrder.holidayStartDate ?? selectedDateKey}`,
            name: selectedDayOrder.holidayName,
            date: selectedDayOrder.holidayStartDate ?? selectedDateKey,
            endDate: selectedDayOrder.holidayEndDate,
          };
        })()
      : null;

  const totalEventsCount = calendarEvents.length + (dayOrderHolidayBadge ? 1 : 0);

  const selectedDayIsWorking = dayOrderEnabled
    ? Boolean(selectedDayOrder?.isWorkingDay && selectedDayOrder.timetableDayIndex !== null)
    : isDayWorking(selectedDay, workingDays);
  const todayIsWorking = dayOrderEnabled
    ? Boolean(todayDayOrder?.isWorkingDay && todayDayOrder.timetableDayIndex !== null)
    : isDayWorking(todayIndex, workingDays);

  const selectedScheduleIdx = dayOrderEnabled
    ? (selectedDayOrder?.timetableDayIndex ?? null)
    : selectedDay;
  const todayScheduleIdx = dayOrderEnabled
    ? (todayDayOrder?.timetableDayIndex ?? null)
    : todayIndex;

  const selectedDayOrderLabel =
    dayOrderEnabled && selectedDayOrder?.isWorkingDay && selectedDayOrder.dayOrder
      ? `Day ${selectedDayOrder.dayOrder} · ${selectedDayOrder.timetableDayName} Timetable`
      : undefined;

  const entries =
    selectedDayIsWorking && selectedScheduleIdx !== null
      ? getDayEntriesWithGaps(schedule, subjects, selectedScheduleIdx)
      : [];
  const stats =
    selectedDayIsWorking && selectedScheduleIdx !== null
      ? getDayStats(schedule, subjects, selectedScheduleIdx)
      : {
          totalSessions: 0,
          classCount: 0,
          labCount: 0,
          totalHours: 0,
          firstStart: null,
          lastEnd: null,
        };
  const summaryStats = selectedDayIsWorking
    ? stats
    : { classCount: 0, totalHours: 0, labCount: 0 };

  const isViewingToday = weekOffset === 0 && selectedDay === todayIndex;

  const currentSession =
    todayIsWorking && todayScheduleIdx !== null
      ? getDayEntriesWithGaps(schedule, subjects, todayScheduleIdx).find(
          (e): e is ClassSession =>
            !e.isFree &&
            currentMinutes >= e.startHour * 60 &&
            currentMinutes < e.endHour * 60
        ) ?? null
      : null;

  const nextInfo = (() => {
    if (!dayOrderEnabled) {
      const found = findNextWeekdaySession(
        schedule,
        subjects,
        todayIndex,
        currentMinutes,
        settings.includeLunch,
        workingDays
      );
      return found ? { ...found, label: DAY_NAMES[found.session.dayIndex] } : null;
    }

    // Continuous Day Order mode: check remaining sessions today first
    if (todayIsWorking && todayScheduleIdx !== null) {
      const todaySessions = getDayEntriesWithGaps(schedule, subjects, todayScheduleIdx).filter(
        (e): e is ClassSession => !e.isFree
      );
      const match = todaySessions.find(
        (s) =>
          s.startHour * 60 > currentMinutes &&
          (settings.includeLunch || !subjects[s.subjectKey]?.isBreak)
      );
      if (match) {
        return {
          session: match,
          dayOffset: 0,
          minutesUntil: match.startHour * 60 - currentMinutes,
          label: `Day ${todayDayOrder!.dayOrder} (${todayDayOrder!.timetableDayName} Timetable)`,
        };
      }
    }

    // Otherwise find next working day according to Continuous Day Order rules
    const nextWork = findNextWorkingDayResolution(dayOrderConfig, todayDateKey);
    if (nextWork && nextWork.resolution.timetableDayIndex !== null) {
      const nextSessions = getDayEntriesWithGaps(
        schedule,
        subjects,
        nextWork.resolution.timetableDayIndex
      ).filter((e): e is ClassSession => !e.isFree);
      const first = nextSessions.find(
        (s) => settings.includeLunch || !subjects[s.subjectKey]?.isBreak
      );
      if (first) {
        return {
          session: first,
          dayOffset: nextWork.dayOffset,
          minutesUntil: nextWork.dayOffset * 1440 + first.startHour * 60 - currentMinutes,
          label: `Day ${nextWork.resolution.dayOrder} (${nextWork.resolution.timetableDayName} Timetable)`,
        };
      }
    }
    return null;
  })();

  const nextSessionTodayId =
    isViewingToday && nextInfo && nextInfo.dayOffset === 0 ? nextInfo.session.id : null;

  const isGetReady =
    nextInfo !== null &&
    nextInfo.dayOffset === 0 &&
    nextInfo.minutesUntil <= settings.leadMinutes;

  const secondsUntilNext = nextInfo
    ? nextInfo.dayOffset * 86400 + nextInfo.session.startHour * 3600 - currentSeconds
    : 0;

  const upcomingAlertsToday =
    todayIsWorking && todayScheduleIdx !== null
      ? getDayEntriesWithGaps(schedule, subjects, todayScheduleIdx)
          .filter((e): e is ClassSession => {
            if (e.isFree) return false;
            const sub = subjects[e.subjectKey];
            if (!sub) return false;
            if (!settings.includeLunch && sub.isBreak) return false;
            if (settings.mutedSubjects.includes(e.subjectKey)) return false;
            return e.startHour * 60 > currentMinutes;
          })
          .slice(0, 3)
      : [];

  return (
    <div className="space-y-6">
      {/* Segmented Day Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#131629] dark:text-[#eef0fa]">
              {DAY_NAMES[selectedDay]}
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
          <p className="mt-1 text-sm text-[#585e7a] dark:text-[#9ba1bf] tabular-nums">
            {[
              formatShortDateLabel(selectedDate),
              `Section ${meta.sectionName}`,
              meta.yearLabel.trim(),
              meta.subtitle.trim(),
              selectedDayIsWorking
                ? `${summaryStats.classCount} ${summaryStats.classCount === 1 ? 'class' : 'classes'}`
                : 'No scheduled classes',
              selectedDayIsWorking && summaryStats.labCount > 0
                ? `${summaryStats.labCount} ${summaryStats.labCount === 1 ? 'lab' : 'labs'}`
                : '',
              selectedDayIsWorking ? `${summaryStats.totalHours} hrs` : '',
              selectedDayIsWorking && stats.firstStart !== null && stats.lastEnd !== null
                ? `${formatHourWithPeriod(stats.firstStart, settings.use24h)} – ${formatHourWithPeriod(stats.lastEnd, settings.use24h)}`
                : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Choose weekday"
          className="grid grid-cols-7 gap-1 rounded-xl bg-[#eaedf5] dark:bg-[#1a1d35] p-1 w-full sm:w-auto"
        >
          {DAY_SHORT.map((label, idx) => {
            const active = selectedDay === idx;
            const isToday = weekOffset === 0 && todayIndex === idx;
            const colDateKey = toLocalDateKey(weekDates[idx] ?? selectedDate);
            const colOrder = dayOrderEnabled
              ? resolveDayOrderForDate(dayOrderConfig, colDateKey)
              : null;
            const isOff = dayOrderEnabled
              ? !colOrder?.isWorkingDay
              : !isDayWorking(idx, workingDays);
            return (
              <button
                key={label}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onSelectDay(idx)}
                className={`relative rounded-lg px-1.5 sm:px-2.5 py-2 text-xs sm:text-sm font-medium transition-colors min-h-[44px] sm:min-h-[40px] sm:min-w-[48px] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f5ee0] ${
                  active
                    ? 'bg-white dark:bg-[#2a2f52] text-[#131629] dark:text-[#eef0fa] shadow-sm'
                    : isOff
                      ? 'text-[#848aa6] dark:text-[#7880a3] hover:text-[#131629] dark:hover:text-[#eef0fa]'
                      : 'text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa]'
                }`}
              >
                <span>{label}</span>
                {isToday && (
                  <span
                    className={`block mx-auto mt-0.5 h-1 w-1 rounded-full ${
                      active ? 'bg-[#2f5ee0]' : 'bg-[#8f96b5] dark:bg-[#6a7194]'
                    }`}
                    aria-label="Today"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main 2-column desktop split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="order-1 lg:order-2 lg:col-span-4 space-y-4">
          {selectedDayIsWorking && (
          <div
            aria-live="polite"
            className={`rounded-2xl border p-5 transition-colors ${
              isGetReady
                ? 'border-[#e4c462] dark:border-[#78611a] bg-[#fff6d6] dark:bg-[#3a2f10]'
                : 'border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#585e7a] dark:text-[#a6acc9]">
              <span>
                {!nextInfo
                  ? 'Schedule status'
                  : isGetReady
                    ? 'Get ready'
                    : nextInfo.dayOffset === 0
                      ? 'Up next today'
                      : `Next · ${nextInfo.label}`}
              </span>
              {nextInfo && (
                <span className="font-mono tabular-nums text-[#131629] dark:text-[#eef0fa]">
                  {formatCountdown(secondsUntilNext)}
                </span>
              )}
            </div>

            {nextInfo ? (
              <div className="mt-3">
                <div className="flex items-center gap-2.5">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: subjects[nextInfo.session.subjectKey]?.color ?? '#2f5ee0',
                    }}
                    aria-hidden="true"
                  />
                  <h2 className="text-lg font-bold text-[#131629] dark:text-[#eef0fa] leading-snug">
                    {getSessionTitle(nextInfo.session, subjects, customNames)}
                  </h2>
                </div>
                <p className="mt-1.5 text-sm text-[#434863] dark:text-[#c7cbe0] tabular-nums">
                  {formatHourWithPeriod(nextInfo.session.startHour, settings.use24h)}
                  {nextInfo.session.isLab ? ' · Lab session' : ''}
                  {nextInfo.session.room ? ` · Room ${nextInfo.session.room}` : ''}
                  {subjects[nextInfo.session.subjectKey]?.teacher
                    ? ` · ${subjects[nextInfo.session.subjectKey].teacher}`
                    : ''}
                </p>
                {nextInfo.dayOffset === 0 &&
                  settings.enabled &&
                  !settings.mutedSubjects.includes(nextInfo.session.subjectKey) && (
                    <p className="mt-3 text-xs text-[#585e7a] dark:text-[#a6acc9] tabular-nums">
                      Alert at{' '}
                      {formatMinutesAsClock(
                        nextInfo.session.startHour * 60 - settings.leadMinutes,
                        settings.use24h
                      )}{' '}
                      ({settings.leadMinutes} min before)
                    </p>
                  )}
              </div>
            ) : (
              <p className="mt-3 text-base font-medium text-[#131629] dark:text-[#eef0fa]">
                No classes scheduled.
              </p>
            )}
          </div>
          )}

          <div className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5">
            <h3 className="text-sm font-semibold text-[#131629] dark:text-[#eef0fa]">
              {DAY_NAMES[selectedDay]} summary
            </h3>
            <dl className="mt-4 grid grid-cols-4 gap-3">
              <div>
                <dt className="text-xs text-[#585e7a] dark:text-[#9ba1bf]">Classes</dt>
                <dd className="mt-1 text-xl font-bold font-mono tabular-nums text-[#131629] dark:text-[#eef0fa]">
                  {summaryStats.classCount}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#585e7a] dark:text-[#9ba1bf]">Hours</dt>
                <dd className="mt-1 text-xl font-bold font-mono tabular-nums text-[#131629] dark:text-[#eef0fa]">
                  {summaryStats.totalHours}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#585e7a] dark:text-[#9ba1bf]">Labs</dt>
                <dd className="mt-1 text-xl font-bold font-mono tabular-nums text-[#131629] dark:text-[#eef0fa]">
                  {summaryStats.labCount}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#585e7a] dark:text-[#9ba1bf]">Events</dt>
                <dd className="mt-1 text-xl font-bold font-mono tabular-nums text-[#131629] dark:text-[#eef0fa]">
                  {totalEventsCount}
                </dd>
              </div>
            </dl>

            {/* Continuous Day Order Indicator (visible only when Admin enables the system) */}
            {dayOrderEnabled && selectedDayOrder && (
              <div
                className={`mt-4 rounded-xl border px-3.5 py-2.5 ${
                  selectedDayOrder.isWorkingDay && selectedDayOrder.dayOrder
                    ? 'border-[#d6e2fc] bg-[#f4f7ff] dark:border-[#28396b] dark:bg-[#17203b]'
                    : selectedDayOrder.status === 'holiday'
                      ? 'border-[#f5d0cc] bg-[#fef3f2] dark:border-[#5b2a29] dark:bg-[#2c191a]'
                      : 'border-[#e4e7f0] bg-[#f8f9fd] dark:border-[#2c3152] dark:bg-[#1d213d]'
                }`}
              >
                {selectedDayOrder.isWorkingDay && selectedDayOrder.dayOrder ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold tracking-wide text-[#2850be] dark:text-[#9cb7ff]">
                        DAY ORDER: DAY {selectedDayOrder.dayOrder}
                      </p>
                      <p className="mt-0.5 text-xs font-medium text-[#131629] dark:text-[#eef0fa]">
                        {selectedDayOrder.timetableDayName} Timetable
                      </p>
                    </div>
                    {(selectedDayOrder.isOverridden || selectedDayOrder.isSpecialWorkingDay) && (
                      <span className="text-[11px] font-medium text-[#2850be] dark:text-[#9cb7ff]">
                        {selectedDayOrder.isOverridden
                          ? selectedDayOrder.overrideReason || 'Override'
                          : selectedDayOrder.specialLabel || 'Special working day'}
                      </span>
                    )}
                  </div>
                ) : selectedDayOrder.status === 'holiday' ? (
                  <div>
                    <p className="text-xs font-bold tracking-wide text-[#a12a22] dark:text-[#f8b4ae]">
                      HOLIDAY · DAY ORDER PAUSED
                    </p>
                    <p className="mt-0.5 text-xs text-[#7a1e1e] dark:text-[#fda29b]">
                      {formatDayOrderHolidayLabel(
                        selectedDayOrder.holidayName ?? 'College Holiday',
                        selectedDayOrder.holidayStartDate ?? selectedDateKey,
                        selectedDayOrder.holidayEndDate
                      )}
                      {selectedDayOrder.nextDayOrder
                        ? ` · Next working day: Day ${selectedDayOrder.nextDayOrder}`
                        : ''}
                    </p>
                  </div>
                ) : selectedDayOrder.status === 'weekend' ? (
                  <div>
                    <p className="text-xs font-bold tracking-wide text-[#585e7a] dark:text-[#9ba1bf]">
                      {DAY_NAMES[selectedDay].toUpperCase()} HOLIDAY
                    </p>
                    {selectedDayOrder.nextDayOrder && (
                      <p className="mt-0.5 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                        Next working day continues at Day {selectedDayOrder.nextDayOrder}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf]">
                    {selectedDayOrder.status === 'before_semester'
                      ? `Before semester start (${dayOrderConfig.semesterStartDate})`
                      : `After semester end (${dayOrderConfig.semesterEndDate})`}
                  </p>
                )}
              </div>
            )}

            {(calendarEvents.length > 0 || dayOrderHolidayBadge) && (
              <div className="mt-4 pt-3 border-t border-[#eef0f6] dark:border-[#232745] flex flex-wrap gap-1.5">
                {dayOrderHolidayBadge && (
                  <span
                    className={`inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium leading-tight ${getEventSummaryLabelClasses('holiday')}`}
                  >
                    <EventTypeIcon type="holiday" />
                    <span className="min-w-0">
                      {formatDayOrderHolidayLabel(
                        dayOrderHolidayBadge.name,
                        dayOrderHolidayBadge.date,
                        dayOrderHolidayBadge.endDate
                      )}
                    </span>
                  </span>
                )}
                {calendarEvents.map((ev) => (
                  <span
                    key={ev.id}
                    className={`inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium leading-tight ${getEventSummaryLabelClasses(ev.type)}`}
                  >
                    <EventTypeIcon type={ev.type} />
                    <span className="min-w-0">
                      <span>{ev.name}</span>
                      <span className="mx-1 opacity-65" aria-hidden="true">·</span>
                      <span className="whitespace-nowrap opacity-90">
                        {formatCompactEventDateRange(ev.date, ev.endDate)}
                      </span>
                    </span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {selectedDayIsWorking && (
          <div className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5 hidden lg:block">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#131629] dark:text-[#eef0fa]">
                Today's alert queue
              </h3>
              <button
                type="button"
                onClick={onNavigateAlerts}
                className="text-xs font-medium text-[#2f5ee0] dark:text-[#7ca0ff] hover:underline whitespace-nowrap"
              >
                Manage
              </button>
            </div>
            {!settings.enabled ? (
              <p className="mt-3 text-sm text-[#585e7a] dark:text-[#9ba1bf]">
                Alerts are paused. Enable them in Alerts to get class reminders.
              </p>
            ) : upcomingAlertsToday.length === 0 ? (
              <p className="mt-3 text-sm text-[#585e7a] dark:text-[#9ba1bf]">
                {!todayIsWorking
                  ? `${DAY_NAMES[todayIndex]} is off — alerts resume on your next working day.`
                  : 'All reminders for today have finished.'}
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-[#eef0f6] dark:divide-[#232745]">
                {upcomingAlertsToday.map((session) => (
                  <li key={session.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="truncate text-[#131629] dark:text-[#eef0fa]">
                      {getSessionTitle(session, subjects, customNames)}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-[#585e7a] dark:text-[#9ba1bf] shrink-0">
                      {formatMinutesAsClock(
                        session.startHour * 60 - settings.leadMinutes,
                        settings.use24h
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          )}
        </aside>

        <section
          className="order-2 lg:order-1 lg:col-span-8 space-y-2.5"
          aria-label={`${DAY_NAMES[selectedDay]} schedule`}
        >
          {entries.length === 0 && (
            <div className="rounded-2xl border border-dashed border-[#d4d8e8] dark:border-[#2c3152] bg-white dark:bg-[#171a2f] p-8 text-center">
              <p className="text-sm font-medium text-[#131629] dark:text-[#eef0fa]">
                No scheduled classes
              </p>
              {selectedDayIsWorking && (
                <button
                  type="button"
                  onClick={onNavigateAdmin}
                  className="mt-3 text-sm font-medium text-[#2f5ee0] dark:text-[#89abff] hover:underline"
                >
                  Add classes in Admin panel
                </button>
              )}
            </div>
          )}

          {entries.map((entry) => {
            if (entry.isFree) {
              return (
                <div
                  key={entry.id}
                  className="flex items-center gap-4 rounded-xl border border-dashed border-[#d4d8e8] dark:border-[#2c3152] px-4 py-3 text-sm text-[#585e7a] dark:text-[#9ba1bf]"
                >
                  <div className="w-16 shrink-0 font-mono text-xs tabular-nums">
                    <div>{formatHour(entry.startHour, settings.use24h)}</div>
                    <div className="text-[11px] opacity-80">
                      {formatHour(entry.endHour, settings.use24h)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Coffee className="h-4 w-4 opacity-70 shrink-0" />
                    <span>Free period · {getDurationLabel(entry.startHour, entry.endHour)}</span>
                  </div>
                </div>
              );
            }

            const subject = subjects[entry.subjectKey];
            if (!subject) return null;
            const isNow =
              isViewingToday && currentSession !== null && currentSession.id === entry.id;
            const isUpNext = nextSessionTodayId === entry.id;
            const isPast = isViewingToday && currentMinutes >= entry.endHour * 60;
            const isMuted =
              !settings.enabled ||
              settings.mutedSubjects.includes(entry.subjectKey) ||
              (subject.isBreak && !settings.includeLunch);

            const totalDurSec = (entry.endHour - entry.startHour) * 3600;
            const elapsedSec = Math.min(
              totalDurSec,
              Math.max(0, currentSeconds - entry.startHour * 3600)
            );
            const progressPct = isNow ? Math.round((elapsedSec / totalDurSec) * 100) : 0;

            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => onOpenSession(entry, selectedDate, selectedDayOrderLabel)}
                className={`w-full text-left rounded-2xl border p-4 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f5ee0] min-h-[68px] ${
                  isNow
                    ? 'border-[#e4c462] dark:border-[#78611a] bg-[#fff6d6] dark:bg-[#3a2f10]'
                    : isUpNext
                      ? 'border-[#2f5ee0] dark:border-[#5b82f2] bg-white dark:bg-[#171a2f]'
                      : 'border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] hover:border-[#cfd4e6] dark:hover:border-[#363c63]'
                } ${isPast ? 'opacity-65' : ''}`}
              >
                <div className="flex items-start gap-4">
                  <div className="w-16 shrink-0 font-mono tabular-nums pt-0.5">
                    <div className="text-sm font-semibold text-[#131629] dark:text-[#eef0fa]">
                      {formatHour(entry.startHour, settings.use24h)}
                    </div>
                    <div className="text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                      {formatHour(entry.endHour, settings.use24h)}
                    </div>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: subject.color }}
                          aria-hidden="true"
                        />
                        <span className="font-semibold text-[15px] text-[#131629] dark:text-[#eef0fa] truncate">
                          {getSessionTitle(entry, subjects, customNames)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                        {isNow && (
                          <span className="font-medium text-[#705300] dark:text-[#ffe082]">
                            Now
                          </span>
                        )}
                        {isUpNext && !isNow && (
                          <span className="font-medium text-[#2f5ee0] dark:text-[#89abff]">
                            Next
                          </span>
                        )}
                        {isMuted ? (
                          <BellOff className="h-3.5 w-3.5 opacity-60" aria-label="Alert muted" />
                        ) : (
                          <Bell className="h-3.5 w-3.5 opacity-60" aria-label="Alert active" />
                        )}
                        <ChevronRight className="h-4 w-4 opacity-50" aria-hidden="true" />
                      </div>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-[13px] text-[#585e7a] dark:text-[#9ba1bf]">
                      {subject.teacher && (
                        <span className="inline-flex items-center gap-1">
                          <User className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
                          <span>{subject.teacher}</span>
                        </span>
                      )}
                      {entry.room && (
                        <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                          <MapPin className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
                          <span>Room {entry.room}</span>
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
                        <span>{getDurationLabel(entry.startHour, entry.endHour)}</span>
                      </span>
                      {entry.isLab && (
                        <span className="inline-flex items-center gap-1 font-medium text-[#7c3aed] dark:text-[#c4b5fd]">
                          <FlaskConical className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Lab</span>
                        </span>
                      )}
                      {customNames[entry.subjectKey]?.trim() && (
                        <span className="font-mono text-xs opacity-80">{subject.code}</span>
                      )}
                    </div>

                    {isNow && (
                      <div className="mt-3">
                        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#705300] dark:text-[#ffe082] mb-1">
                          <span>{progressPct}% elapsed</span>
                          <span>
                            {Math.max(1, entry.endHour * 60 - currentMinutes)} min remaining
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/15">
                          <div
                            className="h-full rounded-full bg-[#b88600] dark:bg-[#ffe082] transition-transform duration-300"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </section>
      </div>
    </div>
  );
};
