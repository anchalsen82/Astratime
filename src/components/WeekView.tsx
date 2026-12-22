import React from 'react';
import { FlaskConical } from 'lucide-react';
import {
  DAY_SHORT,
  formatHour,
  getScheduleHourRange,
  getSessionTitle,
  type ClassSession,
  type SubjectInfo,
  type SubjectKey,
  type TimetableMeta,
} from '../data/timetable';

interface WeekViewProps {
  now: Date;
  todayIndex: number;
  meta: TimetableMeta;
  subjects: Record<SubjectKey, SubjectInfo>;
  schedule: ClassSession[][];
  use24h: boolean;
  customNames: Partial<Record<SubjectKey, string>>;
  onOpenSession: (session: ClassSession) => void;
}

export const WeekView: React.FC<WeekViewProps> = ({
  now,
  todayIndex,
  meta,
  subjects,
  schedule,
  use24h,
  customNames,
  onOpenSession,
}) => {
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const { minHour, maxHour } = getScheduleHourRange(schedule);
  const hours = Array.from({ length: maxHour - minHour }, (_, i) => minHour + i);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#131629] dark:text-[#eef0fa]">
          Weekly schedule
        </h1>
        <p className="mt-1 text-sm text-[#585e7a] dark:text-[#9ba1bf]">
          Section {meta.sectionName}
          {meta.yearLabel.trim() ? ` · ${meta.yearLabel.trim()}` : ''} · Monday to Friday,{' '}
          {formatHour(minHour, use24h)} – {formatHour(maxHour, use24h)}. Select any slot for details.
        </p>
      </div>

      <div className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] overflow-hidden">
        <div className="overflow-x-auto">
          <div className="min-w-[760px]">
            <div className="grid grid-cols-[76px_repeat(5,1fr)] border-b border-[#e4e7f0] dark:border-[#262a47] bg-[#f8f9fd] dark:bg-[#14172b]">
              <div className="px-3 py-3 text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf]">
                Time
              </div>
              {DAY_SHORT.map((day, idx) => {
                const isToday = idx === todayIndex;
                return (
                  <div
                    key={day}
                    className={`px-3 py-3 text-sm font-semibold border-l border-[#eef0f6] dark:border-[#232745] ${
                      isToday
                        ? 'text-[#2f5ee0] dark:text-[#89abff]'
                        : 'text-[#131629] dark:text-[#eef0fa]'
                    }`}
                  >
                    {day}
                    {isToday ? ' · Today' : ''}
                  </div>
                );
              })}
            </div>

            <div
              className="grid grid-cols-[76px_repeat(5,1fr)] relative"
              style={{ gridTemplateRows: `repeat(${hours.length}, 72px)` }}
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
                DAY_SHORT.map((_, dIdx) => (
                  <div
                    key={`cell-${dIdx}-${hour}`}
                    className={`border-l border-b border-[#eef0f6] dark:border-[#232745] ${
                      dIdx === todayIndex ? 'bg-[#f4f7ff]/60 dark:bg-[#1a1f3d]/50' : ''
                    }`}
                    style={{ gridColumn: dIdx + 2, gridRow: rIdx + 1 }}
                  />
                ))
              )}

              {schedule.map((daySessions, dIdx) =>
                daySessions.map((session) => {
                  const subject = subjects[session.subjectKey];
                  if (!subject) return null;
                  const rowStart = session.startHour - minHour + 1;
                  const rowSpan = session.endHour - session.startHour;
                  const isNow =
                    dIdx === todayIndex &&
                    currentMinutes >= session.startHour * 60 &&
                    currentMinutes < session.endHour * 60;

                  return (
                    <button
                      key={session.id}
                      type="button"
                      onClick={() => onOpenSession(session)}
                      style={{
                        gridColumn: dIdx + 2,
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
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
