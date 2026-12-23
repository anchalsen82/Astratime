import React, { useState } from 'react';
import { Bell, BellOff, Clock, FlaskConical, MapPin, User, X } from 'lucide-react';
import {
  DAY_NAMES,
  formatHourWithPeriod,
  getDurationLabel,
  getSessionTitle,
  type ClassSession,
  type SubjectInfo,
  type SubjectKey,
} from '../data/timetable';
import type { AlertSettings } from '../lib/alerts';
import {
  formatShortDateLabel,
  type AcademicEvent,
} from '../lib/academicCalendar';

interface SessionDetailModalProps {
  session: ClassSession;
  sessionDate?: Date | null;
  dayOrderLabel?: string;
  dayEvents?: AcademicEvent[];
  subjects: Record<SubjectKey, SubjectInfo>;
  settings: AlertSettings;
  customNames: Partial<Record<SubjectKey, string>>;
  subjectNotes: Partial<Record<SubjectKey, string>>;
  onUpdateSubjectNote: (key: SubjectKey, note: string) => void;
  onToggleMuteSubject: (key: SubjectKey) => void;
  onClose: () => void;
}

export const SessionDetailModal: React.FC<SessionDetailModalProps> = ({
  session,
  sessionDate,
  dayOrderLabel,
  dayEvents: _dayEvents = [],
  subjects,
  settings,
  customNames,
  subjectNotes,
  onUpdateSubjectNote,
  onToggleMuteSubject,
  onClose,
}) => {
  const subject = subjects[session.subjectKey];
  const [note, setNote] = useState(subjectNotes[session.subjectKey] ?? '');
  if (!subject) return null;
  const isMuted =
    settings.mutedSubjects.includes(session.subjectKey) ||
    (subject.isBreak && !settings.includeLunch);

  const handleSave = () => {
    onUpdateSubjectNote(session.subjectKey, note.trim());
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="session-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-6 shadow-xl pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-[#d4d8e8] dark:bg-[#313659] sm:hidden" />

        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="h-3 w-3 rounded-full shrink-0"
              style={{ backgroundColor: subject.color }}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <h2
                id="session-modal-title"
                className="text-lg font-bold text-[#131629] dark:text-[#eef0fa] leading-snug"
              >
                {getSessionTitle(session, subjects, customNames)}
              </h2>
              {customNames[session.subjectKey]?.trim() && (
                <p className="font-mono text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                  {subject.code}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#585e7a] dark:text-[#9ba1bf] hover:bg-[#f5f6fa] dark:hover:bg-[#232745]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <dl className="mt-5 space-y-2.5 text-sm text-[#434863] dark:text-[#c7cbe0]">
          <div className="flex items-center gap-2.5">
            <Clock className="h-4 w-4 text-[#585e7a] dark:text-[#9ba1bf] shrink-0" />
            <dd className="tabular-nums">
              {DAY_NAMES[session.dayIndex]}
              {sessionDate ? `, ${formatShortDateLabel(sessionDate)}` : ''} ·{' '}
              {formatHourWithPeriod(session.startHour, settings.use24h)} –{' '}
              {formatHourWithPeriod(session.endHour, settings.use24h)} ({getDurationLabel(session.startHour, session.endHour)})
              {dayOrderLabel ? (
                <span className="block text-xs font-medium text-[#2850be] dark:text-[#9cb7ff] mt-0.5">
                  {dayOrderLabel}
                </span>
              ) : null}
            </dd>
          </div>
          {session.room && (
            <div className="flex items-center gap-2.5">
              <MapPin className="h-4 w-4 text-[#585e7a] dark:text-[#9ba1bf] shrink-0" />
              <dd className="font-mono tabular-nums">Room {session.room}</dd>
            </div>
          )}
          {session.isLab && (
            <div className="flex items-center gap-2.5 text-[#7c3aed] dark:text-[#c4b5fd] font-medium">
              <FlaskConical className="h-4 w-4 shrink-0" />
              <dd>Lab session</dd>
            </div>
          )}
          {subject.teacher && (
            <div className="flex items-center gap-2.5">
              <User className="h-4 w-4 text-[#585e7a] dark:text-[#9ba1bf] shrink-0" />
              <dd>{subject.teacher}</dd>
            </div>
          )}
        </dl>

        <div className="mt-5 border-t border-[#eef0f6] dark:border-[#232745] pt-4">
          <button
            type="button"
            onClick={() => onToggleMuteSubject(session.subjectKey)}
            className={`w-full flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-medium transition-colors min-h-[44px] ${
              isMuted
                ? 'border-[#e4e7f0] dark:border-[#2a2f52] text-[#585e7a] dark:text-[#9ba1bf]'
                : 'border-[#d6e0fb] dark:border-[#2e3c6b] bg-[#f0f4ff] dark:bg-[#1b2442] text-[#2f5ee0] dark:text-[#89abff]'
            }`}
          >
            <span>
              {isMuted ? 'Alerts muted for this subject' : `Alerting ${settings.leadMinutes} min before class`}
            </span>
            {isMuted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
          </button>
        </div>

        <div className="mt-4">
          <label
            htmlFor="session-note"
            className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1.5"
          >
            Subject notes (saved offline)
          </label>
          <textarea
            id="session-note"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Assignment due, topics to review, or lab items..."
            className="w-full rounded-xl border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2.5 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0] resize-none"
          />
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#d6dae8] dark:border-[#313659] px-4 py-2.5 text-sm font-medium text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa] min-h-[44px]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-lg bg-[#2f5ee0] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#244ec4] transition-colors min-h-[44px]"
          >
            Save note
          </button>
        </div>
      </div>
    </div>
  );
};
