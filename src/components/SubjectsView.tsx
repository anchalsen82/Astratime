import React, { useState } from 'react';
import { Bell, BellOff, Check, FlaskConical, Pencil, RotateCcw, X } from 'lucide-react';
import {
  DAY_SHORT,
  formatHourWithPeriod,
  getSubjectStats,
  sortScheduleDay,
  type ClassSession,
  type SubjectInfo,
  type SubjectKey,
  type TimetableMeta,
} from '../data/timetable';
import type { AlertSettings } from '../lib/alerts';

interface SubjectsViewProps {
  meta: TimetableMeta;
  subjects: Record<SubjectKey, SubjectInfo>;
  schedule: ClassSession[][];
  settings: AlertSettings;
  customNames: Partial<Record<SubjectKey, string>>;
  subjectNotes: Partial<Record<SubjectKey, string>>;
  onUpdateCustomName: (key: SubjectKey, name: string) => void;
  onUpdateSubjectNote: (key: SubjectKey, note: string) => void;
  onToggleMuteSubject: (key: SubjectKey) => void;
  onNavigateAdmin: () => void;
}

export const SubjectsView: React.FC<SubjectsViewProps> = ({
  meta,
  subjects,
  schedule,
  settings,
  customNames,
  subjectNotes,
  onUpdateCustomName,
  onUpdateSubjectNote,
  onToggleMuteSubject,
  onNavigateAdmin,
}) => {
  const [editingKey, setEditingKey] = useState<SubjectKey | null>(null);
  const [draftName, setDraftName] = useState('');
  const [draftNote, setDraftNote] = useState('');

  const subjectKeys = Object.keys(subjects);

  const startEdit = (key: SubjectKey) => {
    setEditingKey(key);
    setDraftName(customNames[key] ?? '');
    setDraftNote(subjectNotes[key] ?? '');
  };

  const saveEdit = (key: SubjectKey) => {
    onUpdateCustomName(key, draftName.trim());
    onUpdateSubjectNote(key, draftNote.trim());
    setEditingKey(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#131629] dark:text-[#eef0fa]">
            Subjects & faculty
          </h1>
          <p className="mt-1 text-sm text-[#585e7a] dark:text-[#9ba1bf]">
            All courses in {meta.sectionName}. Add friendly nicknames or notes saved offline on this device.
          </p>
        </div>
        <button
          type="button"
          onClick={onNavigateAdmin}
          className="inline-flex items-center justify-center rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#171a2f] px-4 py-2 text-sm font-medium text-[#131629] dark:text-[#eef0fa] hover:bg-[#f0f2f8] dark:hover:bg-[#232745] whitespace-nowrap shrink-0 min-h-[42px]"
        >
          Manage in Admin
        </button>
      </div>

      {subjectKeys.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#d4d8e8] dark:border-[#2c3152] bg-white dark:bg-[#171a2f] p-8 text-center">
          <p className="text-sm text-[#585e7a] dark:text-[#9ba1bf]">
            No subjects configured. Add subjects in the Admin panel.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {subjectKeys.map((key) => {
            const { subject, weeklyHours, lectureHours, labHours, rooms, days } = getSubjectStats(
              key,
              subjects,
              schedule
            );
            const labSessions = schedule
              .flatMap((day) => sortScheduleDay(day))
              .filter((s) => s.subjectKey === key && s.isLab);
            const customName = customNames[key]?.trim();
            const note = subjectNotes[key]?.trim();
            const isMuted =
              settings.mutedSubjects.includes(key) || (subject.isBreak && !settings.includeLunch);
            const isEditing = editingKey === key;

            return (
              <article
                key={key}
                className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="h-3 w-3 rounded-full shrink-0"
                        style={{ backgroundColor: subject.color }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <h2 className="text-base font-bold text-[#131629] dark:text-[#eef0fa] truncate">
                          {customName || subject.code}
                        </h2>
                        {customName && (
                          <p className="font-mono text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                            {subject.code}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onToggleMuteSubject(key)}
                        aria-label={isMuted ? `Unmute ${subject.code} alerts` : `Mute ${subject.code} alerts`}
                        title={isMuted ? 'Alerts muted — tap to unmute' : 'Alerts active — tap to mute'}
                        className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                          isMuted
                            ? 'border-[#e4e7f0] dark:border-[#2a2f52] text-[#7c829e] dark:text-[#6f7699]'
                            : 'border-[#d6e0fb] dark:border-[#2e3c6b] bg-[#f0f4ff] dark:bg-[#1b2442] text-[#2f5ee0] dark:text-[#89abff]'
                        }`}
                      >
                        {isMuted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingKey(null) : startEdit(key))}
                        aria-label={`Edit ${subject.code}`}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e4e7f0] dark:border-[#2a2f52] text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa] transition-colors"
                      >
                        {isEditing ? <X className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 space-y-1 text-sm text-[#434863] dark:text-[#c7cbe0]">
                    {subject.teacher ? (
                      <p>{subject.teacher}</p>
                    ) : (
                      <p className="text-[#585e7a] dark:text-[#9ba1bf]">
                        {subject.isBreak ? 'Midday break' : 'No faculty listed'}
                      </p>
                    )}
                    <p className="text-xs text-[#585e7a] dark:text-[#9ba1bf] tabular-nums">
                      {weeklyHours} hrs/week
                      {labHours > 0 ? ` (${lectureHours}h lecture · ${labHours}h lab)` : ''}
                      {rooms.length > 0 ? ` · Rooms ${rooms.join(', ')}` : ''}
                    </p>
                    <p className="text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                      {days.length > 0
                        ? `Days: ${days.map((d) => DAY_SHORT[d]).join(', ')}`
                        : 'Not yet placed in weekly schedule'}
                    </p>
                    {labSessions.length > 0 && (
                      <p className="flex items-start gap-1.5 pt-0.5 text-xs font-medium text-[#7c3aed] dark:text-[#c4b5fd] tabular-nums">
                        <FlaskConical className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          Lab:{' '}
                          {labSessions
                            .map(
                              (s) =>
                                `${DAY_SHORT[s.dayIndex]} ${formatHourWithPeriod(s.startHour, settings.use24h)} – ${formatHourWithPeriod(s.endHour, settings.use24h)}${s.room ? ` (Room ${s.room})` : ''}`
                            )
                            .join(' · ')}
                        </span>
                      </p>
                    )}
                  </div>

                  {!isEditing && note && (
                    <p className="mt-3 rounded-lg bg-[#f5f6fa] dark:bg-[#1f2340] px-3 py-2 text-xs text-[#434863] dark:text-[#c7cbe0]">
                      {note}
                    </p>
                  )}

                  {isEditing && (
                    <div className="mt-4 space-y-3 border-t border-[#eef0f6] dark:border-[#232745] pt-3">
                      <div>
                        <label
                          htmlFor={`name-${key}`}
                          className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                        >
                          Custom nickname (optional)
                        </label>
                        <input
                          id={`name-${key}`}
                          type="text"
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          placeholder={subject.code}
                          className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`note-${key}`}
                          className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                        >
                          Notes (saved offline)
                        </label>
                        <textarea
                          id={`note-${key}`}
                          rows={2}
                          value={draftNote}
                          onChange={(e) => setDraftNote(e.target.value)}
                          placeholder="Add syllabus note, notebook reminder, or lab requirement"
                          className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0] resize-none"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => saveEdit(key)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2f5ee0] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#244ec4] transition-colors min-h-[36px]"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Save</span>
                        </button>
                        {(customName || note) && (
                          <button
                            type="button"
                            onClick={() => {
                              setDraftName('');
                              setDraftNote('');
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6dae8] dark:border-[#313659] px-3 py-2 text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa] min-h-[36px]"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>Reset</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
