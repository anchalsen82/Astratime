import React from 'react';
import { Bell, BellOff, ChevronRight, Clock, Coffee, FlaskConical, MapPin, User } from 'lucide-react';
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
  type ClassSession,
  type SubjectInfo,
  type SubjectKey,
  type TimetableMeta,
} from '../data/timetable';
import type { AlertSettings } from '../lib/alerts';

interface TodayViewProps {
  now: Date;
  todayIndex: number; // -1 on Sat/Sun
  selectedDay: number;
  onSelectDay: (dayIndex: number) => void;
  meta: TimetableMeta;
  subjects: Record<SubjectKey, SubjectInfo>;
  schedule: ClassSession[][];
  settings: AlertSettings;
  customNames: Partial<Record<SubjectKey, string>>;
  onOpenSession: (session: ClassSession) => void;
  onNavigateAlerts: () => void;
  onNavigateAdmin: () => void;
}

export const TodayView: React.FC<TodayViewProps> = ({
  now,
  todayIndex,
  selectedDay,
  onSelectDay,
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

  const entries = getDayEntriesWithGaps(schedule, subjects, selectedDay);
  const stats = getDayStats(schedule, subjects, selectedDay);

  const isViewingToday = selectedDay === todayIndex;

  const currentSession =
    todayIndex >= 0
      ? getDayEntriesWithGaps(schedule, subjects, todayIndex).find(
          (e): e is ClassSession =>
            !e.isFree &&
            currentMinutes >= e.startHour * 60 &&
            currentMinutes < e.endHour * 60
        ) ?? null
      : null;

  const nextInfo = findNextWeekdaySession(
    schedule,
    subjects,
    todayIndex,
    currentMinutes,
    settings.includeLunch
  );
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
    todayIndex >= 0
      ? getDayEntriesWithGaps(schedule, subjects, todayIndex)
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
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#131629] dark:text-[#eef0fa]">
            {DAY_NAMES[selectedDay]}
          </h1>
          <p className="mt-1 text-sm text-[#585e7a] dark:text-[#9ba1bf] tabular-nums">
            {[
              `Section ${meta.sectionName}`,
              meta.yearLabel.trim(),
              meta.subtitle.trim(),
              `${stats.classCount} classes`,
              stats.labCount > 0 ? `${stats.labCount} ${stats.labCount === 1 ? 'lab' : 'labs'}` : '',
              `${stats.totalHours} hrs`,
              stats.firstStart !== null && stats.lastEnd !== null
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
          className="grid grid-cols-5 gap-1 rounded-xl bg-[#eaedf5] dark:bg-[#1a1d35] p-1 w-full sm:w-auto"
        >
          {DAY_SHORT.map((label, idx) => {
            const active = selectedDay === idx;
            const isToday = todayIndex === idx;
            return (
              <button
                key={label}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onSelectDay(idx)}
                className={`relative rounded-lg px-3 py-2 text-sm font-medium transition-colors min-h-[44px] sm:min-h-[40px] sm:min-w-[60px] whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f5ee0] ${
                  active
                    ? 'bg-white dark:bg-[#2a2f52] text-[#131629] dark:text-[#eef0fa] shadow-sm'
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
                      : `Next on ${DAY_NAMES[nextInfo.session.dayIndex]}`}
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

          <div className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5">
            <h3 className="text-sm font-semibold text-[#131629] dark:text-[#eef0fa]">
              {DAY_NAMES[selectedDay]} summary
            </h3>
            <dl className="mt-4 grid grid-cols-3 gap-3">
              <div>
                <dt className="text-xs text-[#585e7a] dark:text-[#9ba1bf]">Classes</dt>
                <dd className="mt-1 text-xl font-bold font-mono tabular-nums text-[#131629] dark:text-[#eef0fa]">
                  {stats.classCount}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#585e7a] dark:text-[#9ba1bf]">Hours</dt>
                <dd className="mt-1 text-xl font-bold font-mono tabular-nums text-[#131629] dark:text-[#eef0fa]">
                  {stats.totalHours}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#585e7a] dark:text-[#9ba1bf]">Labs</dt>
                <dd className="mt-1 text-xl font-bold font-mono tabular-nums text-[#131629] dark:text-[#eef0fa]">
                  {stats.labCount}
                </dd>
              </div>
            </dl>
          </div>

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
                {todayIndex === -1
                  ? `Weekend — alerts resume Monday at ${formatMinutesAsClock(9 * 60 - settings.leadMinutes, settings.use24h)}.`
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
        </aside>

        <section
          className="order-2 lg:order-1 lg:col-span-8 space-y-2.5"
          aria-label={`${DAY_NAMES[selectedDay]} schedule`}
        >
          {entries.length === 0 && (
            <div className="rounded-2xl border border-dashed border-[#d4d8e8] dark:border-[#2c3152] bg-white dark:bg-[#171a2f] p-8 text-center">
              <p className="text-sm font-medium text-[#131629] dark:text-[#eef0fa]">
                No classes scheduled on {DAY_NAMES[selectedDay]}.
              </p>
              <button
                type="button"
                onClick={onNavigateAdmin}
                className="mt-3 text-sm font-medium text-[#2f5ee0] dark:text-[#89abff] hover:underline"
              >
                Add classes in Admin panel
              </button>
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
                onClick={() => onOpenSession(entry)}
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
