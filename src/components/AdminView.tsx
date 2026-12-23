import React, { useEffect, useState } from 'react';
import {
  Check,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  X,
  AlertTriangle,
} from 'lucide-react';
import {
  createPinConfig,
  verifyPin,
  type StoredPinConfig,
} from '../lib/adminPin';
import {
  DAY_NAMES,
  DAY_SHORT,
  PRESET_SUBJECT_COLORS,
  SATURDAY_DAY_INDEX,
  SUNDAY_DAY_INDEX,
  formatHourWithPeriod,
  getAppTitle,
  getSubjectStats,
  sortScheduleDay,
  type ClassSession,
  type SubjectInfo,
  type SubjectKey,
  type TimetableMeta,
  type WorkingDaysConfig,
} from '../data/timetable';

import type { User } from 'firebase/auth';
import { AcademicCalendarUpload } from './AcademicCalendarUpload';
import { DayOrderAdminCard } from './DayOrderAdminCard';
import type { SavedAcademicCalendar } from '../lib/academicCalendar';
import type { DayOrderConfig } from '../lib/dayOrder';

interface AdminViewProps {
  meta: TimetableMeta;
  onSaveMeta: (meta: TimetableMeta) => void;
  subjects: Record<SubjectKey, SubjectInfo>;
  schedule: ClassSession[][];
  workingDays: WorkingDaysConfig;
  onUpdateWorkingDays: (patch: Partial<WorkingDaysConfig>) => void;
  use24h: boolean;
  pinConfig: StoredPinConfig | null;
  onSavePinConfig: (config: StoredPinConfig | null) => void;
  onLockNow: () => void;
  onAddSubject: (subject: Omit<SubjectInfo, 'key'>) => SubjectKey;
  onUpdateSubject: (
    key: SubjectKey,
    patch: Partial<Omit<SubjectInfo, 'key'>>,
    applyRoomToSlots?: boolean
  ) => void;
  onDeleteSubject: (key: SubjectKey) => void;
  onAddSession: (session: Omit<ClassSession, 'id'>) => void;
  onUpdateSession: (id: string, patch: Partial<Omit<ClassSession, 'id'>>) => void;
  onDeleteSession: (dayIndex: number, id: string) => void;
  onResetDefaults: () => void;
  academicCalendars: SavedAcademicCalendar[];
  onSaveAcademicCalendar: (calendar: SavedAcademicCalendar) => void;
  onDeleteAcademicCalendar: (calendarId: string) => void;
  onSyncHolidaysFromCalendars: () => { changed: boolean; detectedCount: number };
  dayOrderConfig: DayOrderConfig;
  onSaveDayOrderConfig: (next: DayOrderConfig) => Promise<void>;
  authUser: User | null;
  isCloudAdmin: boolean;
  cloudSynced: boolean;
  lastCloudUpdateIso: string | null;
  cloudSaving: boolean;
  cloudError: string | null;
  onAdminSignIn: () => Promise<void>;
  onAdminSignOut: () => Promise<void>;
}

type AdminSection = 'subjects' | 'schedule' | 'dayOrder' | 'details';

const HOUR_OPTIONS = Array.from({ length: 16 }, (_, i) => i + 7); // 7:00 .. 22:00

export const AdminView: React.FC<AdminViewProps> = ({
  meta,
  onSaveMeta,
  subjects,
  schedule,
  workingDays,
  onUpdateWorkingDays,
  use24h,
  pinConfig,
  onSavePinConfig,
  onLockNow,
  onAddSubject,
  onUpdateSubject,
  onDeleteSubject,
  onAddSession,
  onUpdateSession,
  onDeleteSession,
  onResetDefaults,
  academicCalendars,
  onSaveAcademicCalendar,
  onDeleteAcademicCalendar,
  onSyncHolidaysFromCalendars,
  dayOrderConfig,
  onSaveDayOrderConfig,
  authUser,
  isCloudAdmin,
  cloudSynced,
  lastCloudUpdateIso,
  cloudSaving,
  cloudError,
  onAdminSignIn,
  onAdminSignOut,
}) => {
  const [section, setSection] = useState<AdminSection>('subjects');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetAckChecked, setResetAckChecked] = useState(false);

  const closeResetModal = () => {
    setConfirmReset(false);
    setResetAckChecked(false);
  };

  useEffect(() => {
    if (!confirmReset) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmReset(false);
        setResetAckChecked(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmReset]);


  // Timetable meta form state
  const [draftSectionName, setDraftSectionName] = useState(meta.sectionName);
  const [draftYearLabel, setDraftYearLabel] = useState(meta.yearLabel);
  const [draftSubtitle, setDraftSubtitle] = useState(meta.subtitle);
  const [draftAppName, setDraftAppName] = useState(meta.appName ?? '');
  const [metaError, setMetaError] = useState<string | null>(null);

  const handleSaveMetaSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const sectionName = draftSectionName.trim();
    if (!sectionName) {
      setMetaError('Enter a section or timetable name.');
      return;
    }
    onSaveMeta({
      sectionName,
      yearLabel: draftYearLabel.trim(),
      subtitle: draftSubtitle.trim(),
      appName: draftAppName.trim(),
    });
    setMetaError(null);
    showToast(`Saved settings for "${sectionName}"`);
  };

  // PIN lock form state
  const [pinMode, setPinMode] = useState<'idle' | 'set' | 'change' | 'remove'>('idle');
  const [currentPinInput, setCurrentPinInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const resetPinForm = () => {
    setPinMode('idle');
    setCurrentPinInput('');
    setNewPinInput('');
    setConfirmPinInput('');
    setPinError(null);
  };

  const handleSubmitPinForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);

    if (pinMode === 'set') {
      if (!/^\d{4}$/.test(newPinInput)) {
        setPinError('Enter exactly 4 digits.');
        return;
      }
      if (newPinInput !== confirmPinInput) {
        setPinError('PIN entries do not match.');
        return;
      }
      const next = await createPinConfig(newPinInput, true);
      onSavePinConfig(next);
      resetPinForm();
      showToast('Admin PIN enabled');
      return;
    }

    if (pinMode === 'change' && pinConfig) {
      const ok = await verifyPin(currentPinInput, pinConfig);
      if (!ok) {
        setPinError('Current PIN is incorrect.');
        return;
      }
      if (!/^\d{4}$/.test(newPinInput)) {
        setPinError('New PIN must be exactly 4 digits.');
        return;
      }
      if (newPinInput !== confirmPinInput) {
        setPinError('New PIN entries do not match.');
        return;
      }
      const next = await createPinConfig(newPinInput, pinConfig.autoLock);
      onSavePinConfig(next);
      resetPinForm();
      showToast('Admin PIN updated');
      return;
    }

    if (pinMode === 'remove' && pinConfig) {
      const ok = await verifyPin(currentPinInput, pinConfig);
      if (!ok) {
        setPinError('Current PIN is incorrect.');
        return;
      }
      onSavePinConfig(null);
      resetPinForm();
      showToast('Admin PIN removed');
    }
  };

  // Add Subject form state
  const [newCode, setNewCode] = useState('');
  const [newTeacher, setNewTeacher] = useState('');
  const [newRoom, setNewRoom] = useState('');
  const [newColor, setNewColor] = useState(PRESET_SUBJECT_COLORS[0]);
  const [newIsBreak, setNewIsBreak] = useState(false);
  const [subjectError, setSubjectError] = useState<string | null>(null);

  // Edit / Delete Subject state
  const [editingSubjectKey, setEditingSubjectKey] = useState<SubjectKey | null>(null);
  const [editSubCode, setEditSubCode] = useState('');
  const [editSubTeacher, setEditSubTeacher] = useState('');
  const [editSubRoom, setEditSubRoom] = useState('');
  const [applyRoomToSlots, setApplyRoomToSlots] = useState(true);
  const [editSubColor, setEditSubColor] = useState(PRESET_SUBJECT_COLORS[0]);
  const [editSubIsBreak, setEditSubIsBreak] = useState(false);
  const [deletingSubjectKey, setDeletingSubjectKey] = useState<SubjectKey | null>(null);

  // Schedule state
  const subjectKeys = Object.keys(subjects);
  const initialSlotSubject = subjectKeys[0] ?? '';
  const [selectedDay, setSelectedDay] = useState(0);
  const [slotSubject, setSlotSubject] = useState<SubjectKey>(initialSlotSubject);
  const [slotStart, setSlotStart] = useState(9);
  const [slotEnd, setSlotEnd] = useState(10);
  const [slotRoom, setSlotRoom] = useState(subjects[initialSlotSubject]?.defaultRoom ?? '');
  const [slotIsLab, setSlotIsLab] = useState(false);
  const [slotError, setSlotError] = useState<string | null>(null);

  // Edit / Delete Session state
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editSessDay, setEditSessDay] = useState(0);
  const [editSessSubject, setEditSessSubject] = useState<SubjectKey>('');
  const [editSessStart, setEditSessStart] = useState(9);
  const [editSessEnd, setEditSessEnd] = useState(10);
  const [editSessRoom, setEditSessRoom] = useState('');
  const [editSessIsLab, setEditSessIsLab] = useState(false);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => {
      setFeedback((curr) => (curr === msg ? null : curr));
    }, 3000);
  };

  const handleAddSubjectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCode.trim();
    if (!trimmed) {
      setSubjectError('Enter a subject name or code.');
      return;
    }
    const trimmedRoom = newRoom.trim();
    const createdKey = onAddSubject({
      code: trimmed,
      teacher: newTeacher.trim(),
      defaultRoom: trimmedRoom,
      color: newColor,
      isBreak: newIsBreak,
    });
    setNewCode('');
    setNewTeacher('');
    setNewRoom('');
    setNewIsBreak(false);
    setSubjectError(null);
    if (!slotSubject) {
      setSlotSubject(createdKey);
      setSlotRoom(trimmedRoom);
    }
    // Pick next preset color automatically
    const nextColorIdx =
      (PRESET_SUBJECT_COLORS.indexOf(newColor) + 1) % PRESET_SUBJECT_COLORS.length;
    setNewColor(PRESET_SUBJECT_COLORS[nextColorIdx]);
    showToast(`Added "${trimmed}"`);
  };

  const startEditSubject = (sub: SubjectInfo) => {
    setEditingSubjectKey(sub.key);
    setEditSubCode(sub.code);
    setEditSubTeacher(sub.teacher);
    setEditSubRoom(sub.defaultRoom ?? '');
    setApplyRoomToSlots(true);
    setEditSubColor(sub.color);
    setEditSubIsBreak(Boolean(sub.isBreak));
    setDeletingSubjectKey(null);
  };

  const handleSaveSubjectEdit = (key: SubjectKey) => {
    const trimmed = editSubCode.trim();
    if (!trimmed) return;
    const trimmedRoom = editSubRoom.trim();
    const prevRoom = (subjects[key]?.defaultRoom ?? '').trim();
    const shouldPropagate = applyRoomToSlots && trimmedRoom !== prevRoom;
    onUpdateSubject(
      key,
      {
        code: trimmed,
        teacher: editSubTeacher.trim(),
        defaultRoom: trimmedRoom,
        color: editSubColor,
        isBreak: editSubIsBreak,
      },
      shouldPropagate
    );
    if (slotSubject === key && slotRoom === prevRoom) {
      setSlotRoom(trimmedRoom);
    }
    setEditingSubjectKey(null);
    showToast(`Updated "${trimmed}"`);
  };

  const handleConfirmDeleteSubject = (key: SubjectKey) => {
    const name = subjects[key]?.code ?? 'subject';
    onDeleteSubject(key);
    setDeletingSubjectKey(null);
    if (slotSubject === key) {
      const remaining = Object.keys(subjects).filter((k) => k !== key);
      setSlotSubject(remaining[0] ?? '');
    }
    showToast(`Deleted "${name}"`);
  };

  const activeSubjectForSlot = subjects[slotSubject] ? slotSubject : subjectKeys[0] ?? '';

  const daySessions = sortScheduleDay(schedule[selectedDay] ?? []);

  const hasOverlap = (
    dayIdx: number,
    start: number,
    end: number,
    ignoreId?: string
  ): boolean => {
    return (schedule[dayIdx] ?? []).some(
      (s) => s.id !== ignoreId && start < s.endHour && end > s.startHour
    );
  };

  const handleAddSessionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSubjectForSlot) {
      setSlotError('Add a subject first before scheduling a class.');
      return;
    }
    if (slotEnd <= slotStart) {
      setSlotError('End time must be after start time.');
      return;
    }
    onAddSession({
      dayIndex: selectedDay,
      startHour: slotStart,
      endHour: slotEnd,
      subjectKey: activeSubjectForSlot,
      room: slotRoom.trim(),
      isLab: slotIsLab,
    });
    const addedLabel = subjects[activeSubjectForSlot]?.code ?? 'Class';
    const autoEnabledWeekend =
      (selectedDay === SATURDAY_DAY_INDEX && !workingDays.saturdayWorking) ||
      (selectedDay === SUNDAY_DAY_INDEX && !workingDays.sundayWorking);
    setSlotRoom(subjects[activeSubjectForSlot]?.defaultRoom ?? '');
    setSlotIsLab(false);
    setSlotError(null);
    // Advance time window cleanly for rapid data entry
    if (slotEnd < 21) {
      setSlotStart(slotEnd);
      setSlotEnd(Math.min(22, slotEnd + 1));
    }
    showToast(
      autoEnabledWeekend
        ? `Added ${addedLabel} on ${DAY_SHORT[selectedDay]} · ${DAY_NAMES[selectedDay]} enabled`
        : `Added ${addedLabel} on ${DAY_SHORT[selectedDay]}`
    );
  };

  const startEditSession = (sess: ClassSession) => {
    setEditingSessionId(sess.id);
    setEditSessDay(sess.dayIndex);
    setEditSessSubject(sess.subjectKey);
    setEditSessStart(sess.startHour);
    setEditSessEnd(sess.endHour);
    setEditSessRoom(sess.room);
    setEditSessIsLab(sess.isLab);
    setDeletingSessionId(null);
  };

  const handleSaveSessionEdit = (sess: ClassSession) => {
    if (editSessEnd <= editSessStart) return;
    onUpdateSession(sess.id, {
      dayIndex: editSessDay,
      subjectKey: editSessSubject,
      startHour: editSessStart,
      endHour: editSessEnd,
      room: editSessRoom.trim(),
      isLab: editSessIsLab,
    });
    setEditingSessionId(null);
    if (editSessDay !== selectedDay) {
      const autoEnabledWeekend =
        (editSessDay === SATURDAY_DAY_INDEX && !workingDays.saturdayWorking) ||
        (editSessDay === SUNDAY_DAY_INDEX && !workingDays.sundayWorking);
      setSelectedDay(editSessDay);
      showToast(
        autoEnabledWeekend
          ? `Moved class slot to ${DAY_SHORT[editSessDay]} · ${DAY_NAMES[editSessDay]} enabled`
          : `Moved class slot to ${DAY_SHORT[editSessDay]}`
      );
    } else {
      showToast('Updated class slot');
    }
  };

  const totalSlots = schedule.reduce((sum, day) => sum + day.length, 0);
  const overlapWarningAdd =
    slotEnd > slotStart && hasOverlap(selectedDay, slotStart, slotEnd);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#131629] dark:text-[#eef0fa]">
            Admin panel
          </h1>
          <p className="mt-1 text-sm text-[#585e7a] dark:text-[#9ba1bf] tabular-nums">
            {subjectKeys.length} subjects · {totalSlots} weekly slots · Changes save offline immediately.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {/* Section Segmented Switch */}
          <div
            role="tablist"
            aria-label="Admin sections"
            className="inline-flex rounded-xl bg-[#eaedf5] dark:bg-[#1a1d35] p-1 flex-1 sm:flex-none overflow-x-auto no-scrollbar"
          >
            {(
              [
                { id: 'subjects', label: 'Subjects' },
                { id: 'schedule', label: 'Class slots' },
                { id: 'dayOrder', label: 'Day order' },
                { id: 'details', label: 'Settings' },
              ] as const
            ).map(({ id, label }) => {
              const active = section === id;
              return (
                <button
                  key={id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => {
                    setSection(id);
                    if (id === 'details') {
                      setDraftSectionName(meta.sectionName);
                      setDraftYearLabel(meta.yearLabel);
                      setDraftSubtitle(meta.subtitle);
                      setDraftAppName(meta.appName ?? '');
                      setMetaError(null);
                    }
                  }}
                  className={`flex-1 sm:flex-none rounded-lg px-3.5 sm:px-4 py-2 text-sm font-medium transition-colors min-h-[40px] whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-[#2a2f52] text-[#131629] dark:text-[#eef0fa] shadow-sm'
                      : 'text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {pinConfig && (
            <button
              type="button"
              onClick={onLockNow}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#171a2f] px-3.5 py-2 text-sm font-medium text-[#131629] dark:text-[#eef0fa] hover:bg-[#f0f2f8] dark:hover:bg-[#232745] transition-colors min-h-[48px] whitespace-nowrap shrink-0"
            >
              <Lock className="h-4 w-4" />
              <span>Lock</span>
            </button>
          )}
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {feedback && (
        <div
          role="status"
          className="rounded-xl border border-[#b7e1c1] dark:border-[#2c5938] bg-[#eefaf1] dark:bg-[#162e1e] px-4 py-2.5 text-sm font-medium text-[#1e6130] dark:text-[#86e09e]"
        >
          {feedback}
        </div>
      )}

      {/* SUBJECTS MANAGEMENT */}
      {section === 'subjects' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Add New Subject Form */}
          <section className="lg:col-span-5 rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5">
            <h2 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
              Add new subject
            </h2>
            <p className="mt-1 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
              Create a course, lab, seminar, or break slot to use anywhere in your timetable.
            </p>

            <form onSubmit={handleAddSubjectSubmit} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="new-subject-code"
                  className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                >
                  Subject name or code
                </label>
                <input
                  id="new-subject-code"
                  type="text"
                  value={newCode}
                  onChange={(e) => {
                    setNewCode(e.target.value);
                    if (subjectError) setSubjectError(null);
                  }}
                  placeholder="e.g. 213CSE4402 or Machine Learning"
                  className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2.5 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                />
                {subjectError && (
                  <p className="mt-1 text-xs text-[#c92a2a] dark:text-[#ff8787]">{subjectError}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="new-subject-teacher"
                  className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                >
                  Faculty name (optional)
                </label>
                <input
                  id="new-subject-teacher"
                  type="text"
                  value={newTeacher}
                  onChange={(e) => setNewTeacher(e.target.value)}
                  placeholder="e.g. Dr. Ananya Rao"
                  className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2.5 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                />
              </div>

              <div>
                <label
                  htmlFor="new-subject-room"
                  className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                >
                  Room number (optional)
                </label>
                <input
                  id="new-subject-room"
                  type="text"
                  value={newRoom}
                  onChange={(e) => setNewRoom(e.target.value)}
                  placeholder="e.g. 8609 or 9312-B"
                  className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2.5 text-sm font-mono text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-2">
                  Color marker
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {PRESET_SUBJECT_COLORS.map((color) => {
                    const selected = newColor.toLowerCase() === color.toLowerCase();
                    return (
                      <button
                        key={color}
                        type="button"
                        onClick={() => setNewColor(color)}
                        aria-label={`Select color ${color}`}
                        className={`h-8 w-8 rounded-full transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f5ee0] ${
                          selected ? 'ring-2 ring-offset-2 ring-[#131629] dark:ring-[#eef0fa] dark:ring-offset-[#171a2f] scale-105' : ''
                        }`}
                        style={{ backgroundColor: color }}
                      />
                    );
                  })}
                  <label className="ml-1 inline-flex items-center gap-1.5 text-xs text-[#585e7a] dark:text-[#9ba1bf] cursor-pointer">
                    <input
                      type="color"
                      value={newColor}
                      onChange={(e) => setNewColor(e.target.value)}
                      className="h-8 w-8 cursor-pointer rounded border border-[#d6dae8] dark:border-[#313659] bg-transparent p-0.5"
                      aria-label="Custom color"
                    />
                  </label>
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-[#131629] dark:text-[#eef0fa] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsBreak}
                  onChange={(e) => setNewIsBreak(e.target.checked)}
                  className="h-4 w-4 rounded border-[#d6dae8] accent-[#2f5ee0]"
                />
                <span>Mark as break / lunch slot</span>
              </label>

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#2f5ee0] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#244ec4] transition-colors min-h-[44px]"
              >
                <Plus className="h-4 w-4" />
                <span>Add subject</span>
              </button>
            </form>
          </section>

          {/* Existing Subjects List */}
          <section className="lg:col-span-7 rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#eef0f6] dark:border-[#232745] flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
                All subjects ({subjectKeys.length})
              </h2>
            </div>

            {subjectKeys.length === 0 ? (
              <p className="p-6 text-sm text-[#585e7a] dark:text-[#9ba1bf]">
                No subjects yet. Use the form to add your first subject.
              </p>
            ) : (
              <ul className="divide-y divide-[#eef0f6] dark:divide-[#232745]">
                {subjectKeys.map((key) => {
                  const sub = subjects[key];
                  const stats = getSubjectStats(key, subjects, schedule);
                  const isEditing = editingSubjectKey === key;
                  const isDeleting = deletingSubjectKey === key;

                  return (
                    <li key={key} className="p-4 sm:px-5">
                      {!isEditing && !isDeleting && (
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className="h-3 w-3 rounded-full shrink-0"
                              style={{ backgroundColor: sub.color }}
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[#131629] dark:text-[#eef0fa] truncate">
                                {sub.code}
                              </p>
                              <p className="text-xs text-[#585e7a] dark:text-[#9ba1bf] truncate tabular-nums">
                                {[
                                  sub.teacher || (sub.isBreak ? 'Break slot' : 'No faculty'),
                                  sub.defaultRoom ? `Room ${sub.defaultRoom}` : '',
                                  `${stats.sessionCount} ${stats.sessionCount === 1 ? 'slot' : 'slots'}`,
                                  stats.labHours > 0 ? `${stats.labHours}h lab` : '',
                                  `${stats.weeklyHours} hrs/wk`,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEditSubject(sub)}
                              aria-label={`Edit ${sub.code}`}
                              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#e4e7f0] dark:border-[#2a2f52] text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa] transition-colors"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeletingSubjectKey(key);
                                setEditingSubjectKey(null);
                              }}
                              aria-label={`Delete ${sub.code}`}
                              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#e4e7f0] dark:border-[#2a2f52] text-[#c92a2a] dark:text-[#ff8787] hover:bg-[#fff5f5] dark:hover:bg-[#3a1a1d] transition-colors"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      )}

                      {isDeleting && (
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#ffc9c9] dark:border-[#6e2a2e] bg-[#fff5f5] dark:bg-[#31171a] p-3.5">
                          <div className="text-sm text-[#7a1e1e] dark:text-[#ffc9c9]">
                            Delete <strong>{sub.code}</strong>
                            {stats.sessionCount > 0
                              ? ` and its ${stats.sessionCount} scheduled ${stats.sessionCount === 1 ? 'class' : 'classes'}?`
                              : '?'}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setDeletingSubjectKey(null)}
                              className="rounded-lg border border-[#e4b6b6] dark:border-[#6e2a2e] bg-white dark:bg-[#171a2f] px-3 py-1.5 text-xs font-medium text-[#131629] dark:text-[#eef0fa] min-h-[36px]"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConfirmDeleteSubject(key)}
                              className="rounded-lg bg-[#c92a2a] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#a61e1e] min-h-[36px]"
                            >
                              Delete subject
                            </button>
                          </div>
                        </div>
                      )}

                      {isEditing && (
                        <div className="space-y-3">
                          <div className="space-y-3">
                            <div>
                              <label className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1">
                                Subject name / code
                              </label>
                              <input
                                type="text"
                                value={editSubCode}
                                onChange={(e) => setEditSubCode(e.target.value)}
                                className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2.5 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                              />
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1">
                                  Faculty name
                                </label>
                                <input
                                  type="text"
                                  value={editSubTeacher}
                                  onChange={(e) => setEditSubTeacher(e.target.value)}
                                  className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2.5 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1">
                                  Room number
                                </label>
                                <input
                                  type="text"
                                  value={editSubRoom}
                                  onChange={(e) => setEditSubRoom(e.target.value)}
                                  placeholder="e.g. 8609"
                                  className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2.5 text-sm font-mono text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                                />
                              </div>
                            </div>
                            {stats.sessionCount > 0 &&
                              editSubRoom.trim() !== (sub.defaultRoom ?? '').trim() && (
                                <label className="flex items-center gap-2 text-xs text-[#131629] dark:text-[#eef0fa] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={applyRoomToSlots}
                                    onChange={(e) => setApplyRoomToSlots(e.target.checked)}
                                    className="h-4 w-4 accent-[#2f5ee0]"
                                  />
                                  <span>
                                    Apply to all {stats.sessionCount} scheduled{' '}
                                    {stats.sessionCount === 1 ? 'slot' : 'slots'}
                                  </span>
                                </label>
                              )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                              <input
                                type="color"
                                value={editSubColor}
                                onChange={(e) => setEditSubColor(e.target.value)}
                                className="h-8 w-8 cursor-pointer rounded border border-[#d6dae8] dark:border-[#313659] bg-transparent p-0.5"
                                aria-label="Edit color"
                              />
                              <label className="flex items-center gap-2 text-xs text-[#131629] dark:text-[#eef0fa] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editSubIsBreak}
                                  onChange={(e) => setEditSubIsBreak(e.target.checked)}
                                  className="h-4 w-4 accent-[#2f5ee0]"
                                />
                                <span>Break / lunch</span>
                              </label>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingSubjectKey(null)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#d6dae8] dark:border-[#313659] px-3 py-1.5 text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] min-h-[36px]"
                              >
                                <X className="h-3.5 w-3.5" />
                                <span>Cancel</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSaveSubjectEdit(key)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#2f5ee0] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#244ec4] min-h-[36px]"
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span>Save</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* SCHEDULE SLOTS MANAGEMENT */}
      {section === 'schedule' && (
        <div className="space-y-5">
          {/* Day Picker */}
          <div
            role="tablist"
            aria-label="Select day to edit"
            className="grid grid-cols-7 gap-1 rounded-xl bg-[#eaedf5] dark:bg-[#1a1d35] p-1 w-full sm:max-w-xl"
          >
            {DAY_SHORT.map((label, idx) => {
              const active = selectedDay === idx;
              const isWeekendHoliday =
                (idx === SUNDAY_DAY_INDEX && !workingDays.sundayWorking) ||
                (idx === SATURDAY_DAY_INDEX && !workingDays.saturdayWorking);
              return (
                <button
                  key={label}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => {
                    setSelectedDay(idx);
                    setEditingSessionId(null);
                    setDeletingSessionId(null);
                  }}
                  className={`rounded-lg px-1.5 sm:px-3 py-2 text-xs sm:text-sm font-medium transition-colors min-h-[42px] whitespace-nowrap ${
                    active
                      ? 'bg-white dark:bg-[#2a2f52] text-[#131629] dark:text-[#eef0fa] shadow-sm'
                      : isWeekendHoliday
                        ? 'text-[#848aa6] dark:text-[#7880a3] hover:text-[#131629] dark:hover:text-[#eef0fa]'
                        : 'text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {(selectedDay === SATURDAY_DAY_INDEX || selectedDay === SUNDAY_DAY_INDEX) && (
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] px-4 sm:px-5 py-3.5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-[#131629] dark:text-[#eef0fa]">
                    {selectedDay === SATURDAY_DAY_INDEX
                      ? 'Saturday working day'
                      : 'Sunday working day'}
                  </p>
                  {selectedDay === SUNDAY_DAY_INDEX && !workingDays.sundayWorking && (
                    <span className="inline-flex items-center rounded-md border border-[#f5d0cc] bg-[#fef3f2] px-2 py-0.5 text-[11px] font-medium text-[#a12a22] dark:border-[#5b2a29] dark:bg-[#2c191a] dark:text-[#f8b4ae]">
                      Holiday
                    </span>
                  )}
                  {selectedDay === SATURDAY_DAY_INDEX && !workingDays.saturdayWorking && (
                    <span className="inline-flex items-center rounded-md border border-[#e4e7f0] bg-[#f5f6fa] px-2 py-0.5 text-[11px] font-medium text-[#585e7a] dark:border-[#313659] dark:bg-[#20243d] dark:text-[#9ba1bf]">
                      Disabled
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                  {selectedDay === SATURDAY_DAY_INDEX
                    ? workingDays.saturdayWorking
                      ? 'Enabled — saved Saturday classes appear on the Homepage and Daily Summary.'
                      : daySessions.length > 0
                        ? 'Disabled — saved Saturday slots are kept here and hidden from the Homepage until enabled.'
                        : 'Disabled by default. Toggle on or add a class below to configure Saturday classes.'
                    : workingDays.sundayWorking
                      ? 'Enabled — saved Sunday classes appear on the Homepage and Daily Summary.'
                      : daySessions.length > 0
                        ? 'Marked as Holiday — saved Sunday slots stay hidden from the Homepage until enabled.'
                        : 'Marked as Holiday by default. Toggle on or add a class below only if Sunday is a working day.'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={
                  selectedDay === SATURDAY_DAY_INDEX
                    ? workingDays.saturdayWorking
                    : workingDays.sundayWorking
                }
                aria-label={
                  selectedDay === SATURDAY_DAY_INDEX
                    ? 'Toggle Saturday working day'
                    : 'Toggle Sunday working day'
                }
                onClick={() => {
                  if (selectedDay === SATURDAY_DAY_INDEX) {
                    const nextVal = !workingDays.saturdayWorking;
                    onUpdateWorkingDays({ saturdayWorking: nextVal });
                    showToast(
                      nextVal
                        ? 'Saturday enabled as a working day'
                        : 'Saturday marked as non-working day'
                    );
                  } else {
                    const nextVal = !workingDays.sundayWorking;
                    onUpdateWorkingDays({ sundayWorking: nextVal });
                    showToast(
                      nextVal
                        ? 'Sunday enabled as a working day'
                        : 'Sunday marked as Holiday'
                    );
                  }
                }}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f5ee0] ${
                  (
                    selectedDay === SATURDAY_DAY_INDEX
                      ? workingDays.saturdayWorking
                      : workingDays.sundayWorking
                  )
                    ? 'bg-[#2f5ee0]'
                    : 'bg-[#d0d5e4] dark:bg-[#313659]'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                    (
                      selectedDay === SATURDAY_DAY_INDEX
                        ? workingDays.saturdayWorking
                        : workingDays.sundayWorking
                    )
                      ? 'translate-x-6'
                      : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Add Class Slot Form */}
            <section className="lg:col-span-5 rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5">
              <h2 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
                Add class on {DAY_NAMES[selectedDay]}
              </h2>

              <form onSubmit={handleAddSessionSubmit} className="mt-4 space-y-4">
                <div>
                  <label
                    htmlFor="slot-subject"
                    className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                  >
                    Subject
                  </label>
                  <select
                    id="slot-subject"
                    value={activeSubjectForSlot}
                    onChange={(e) => {
                      const nextKey = e.target.value;
                      setSlotSubject(nextKey);
                      setSlotRoom(subjects[nextKey]?.defaultRoom ?? '');
                    }}
                    className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2.5 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                  >
                    {subjectKeys.map((k) => (
                      <option key={k} value={k}>
                        {subjects[k].code}
                        {subjects[k].teacher ? ` — ${subjects[k].teacher}` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="slot-start"
                      className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                    >
                      Start time
                    </label>
                    <select
                      id="slot-start"
                      value={slotStart}
                      onChange={(e) => {
                        const s = Number(e.target.value);
                        setSlotStart(s);
                        if (slotEnd <= s) setSlotEnd(Math.min(22, s + 1));
                        setSlotError(null);
                      }}
                      className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2.5 text-sm font-mono tabular-nums text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                    >
                      {HOUR_OPTIONS.slice(0, -1).map((h) => (
                        <option key={h} value={h}>
                          {formatHourWithPeriod(h, use24h)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="slot-end"
                      className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                    >
                      End time
                    </label>
                    <select
                      id="slot-end"
                      value={slotEnd}
                      onChange={(e) => {
                        setSlotEnd(Number(e.target.value));
                        setSlotError(null);
                      }}
                      className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2.5 text-sm font-mono tabular-nums text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                    >
                      {HOUR_OPTIONS.slice(1).map((h) => (
                        <option key={h} value={h}>
                          {formatHourWithPeriod(h, use24h)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {overlapWarningAdd && (
                  <p className="flex items-center gap-1.5 text-xs text-[#9c6500] dark:text-[#ffe082]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>Overlaps an existing class on {DAY_SHORT[selectedDay]}.</span>
                  </p>
                )}

                {slotError && (
                  <p className="text-xs text-[#c92a2a] dark:text-[#ff8787]">{slotError}</p>
                )}

                <div>
                  <label
                    htmlFor="slot-room"
                    className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                  >
                    Room number (optional)
                  </label>
                  <input
                    id="slot-room"
                    type="text"
                    value={slotRoom}
                    onChange={(e) => setSlotRoom(e.target.value)}
                    placeholder="e.g. 8609 or 9312-B"
                    className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2.5 text-sm font-mono text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                  />
                </div>

                <label className="flex items-center gap-2.5 text-sm text-[#131629] dark:text-[#eef0fa] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={slotIsLab}
                    onChange={(e) => setSlotIsLab(e.target.checked)}
                    className="h-4 w-4 rounded border-[#d6dae8] accent-[#2f5ee0]"
                  />
                  <span>Lab session</span>
                </label>

                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#2f5ee0] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#244ec4] transition-colors min-h-[44px]"
                >
                  <Plus className="h-4 w-4" />
                  <span>Add class slot</span>
                </button>
              </form>
            </section>

            {/* Scheduled Slots List */}
            <section className="lg:col-span-7 rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#eef0f6] dark:border-[#232745]">
                <h2 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
                  {DAY_NAMES[selectedDay]} slots ({daySessions.length})
                </h2>
              </div>

              {daySessions.length === 0 ? (
                <p className="p-6 text-sm text-[#585e7a] dark:text-[#9ba1bf]">
                  No classes scheduled on {DAY_NAMES[selectedDay]}.
                </p>
              ) : (
                <ul className="divide-y divide-[#eef0f6] dark:divide-[#232745]">
                  {daySessions.map((sess) => {
                    const sub = subjects[sess.subjectKey];
                    const isEditing = editingSessionId === sess.id;
                    const isDeleting = deletingSessionId === sess.id;

                    return (
                      <li key={sess.id} className="p-4 sm:px-5">
                        {!isEditing && !isDeleting && (
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <span
                                className="h-3 w-3 rounded-full shrink-0"
                                style={{ backgroundColor: sub?.color ?? '#6b7280' }}
                                aria-hidden="true"
                              />
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-[#131629] dark:text-[#eef0fa] truncate">
                                  {(sub?.code ?? 'Unknown') + (sess.isLab ? ' Lab' : '')}
                                </p>
                                <p className="text-xs font-mono tabular-nums text-[#585e7a] dark:text-[#9ba1bf] truncate">
                                  {formatHourWithPeriod(sess.startHour, use24h)} –{' '}
                                  {formatHourWithPeriod(sess.endHour, use24h)}
                                  {sess.room ? ` · Room ${sess.room}` : ''}
                                  {sess.isLab ? ' · Lab session' : ''}
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => startEditSession(sess)}
                                aria-label="Edit slot"
                                className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#e4e7f0] dark:border-[#2a2f52] text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa]"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeletingSessionId(sess.id);
                                  setEditingSessionId(null);
                                }}
                                aria-label="Delete slot"
                                className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#e4e7f0] dark:border-[#2a2f52] text-[#c92a2a] dark:text-[#ff8787] hover:bg-[#fff5f5] dark:hover:bg-[#3a1a1d]"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        )}

                        {isDeleting && (
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#ffc9c9] dark:border-[#6e2a2e] bg-[#fff5f5] dark:bg-[#31171a] p-3.5">
                            <span className="text-sm text-[#7a1e1e] dark:text-[#ffc9c9]">
                              Delete <strong>{sub?.code ?? 'slot'}</strong> at{' '}
                              {formatHourWithPeriod(sess.startHour, use24h)}?
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setDeletingSessionId(null)}
                                className="rounded-lg border border-[#e4b6b6] dark:border-[#6e2a2e] bg-white dark:bg-[#171a2f] px-3 py-1.5 text-xs font-medium text-[#131629] dark:text-[#eef0fa] min-h-[36px]"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteSession(selectedDay, sess.id);
                                  setDeletingSessionId(null);
                                  showToast('Deleted class slot');
                                }}
                                className="rounded-lg bg-[#c92a2a] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#a61e1e] min-h-[36px]"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        )}

                        {isEditing && (
                          <div className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <select
                                value={editSessDay}
                                onChange={(e) => setEditSessDay(Number(e.target.value))}
                                aria-label="Move to weekday"
                                className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm text-[#131629] dark:text-[#eef0fa]"
                              >
                                {DAY_NAMES.map((dName, dIdx) => (
                                  <option key={dName} value={dIdx}>
                                    {dName}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={editSessSubject}
                                onChange={(e) => setEditSessSubject(e.target.value)}
                                className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm text-[#131629] dark:text-[#eef0fa]"
                              >
                                {subjectKeys.map((k) => (
                                  <option key={k} value={k}>
                                    {subjects[k].code}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                value={editSessRoom}
                                onChange={(e) => setEditSessRoom(e.target.value)}
                                placeholder="Room"
                                className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm font-mono text-[#131629] dark:text-[#eef0fa]"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <select
                                value={editSessStart}
                                onChange={(e) => {
                                  const s = Number(e.target.value);
                                  setEditSessStart(s);
                                  if (editSessEnd <= s) setEditSessEnd(Math.min(22, s + 1));
                                }}
                                className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm font-mono text-[#131629] dark:text-[#eef0fa]"
                              >
                                {HOUR_OPTIONS.slice(0, -1).map((h) => (
                                  <option key={h} value={h}>
                                    {formatHourWithPeriod(h, use24h)}
                                  </option>
                                ))}
                              </select>
                              <select
                                value={editSessEnd}
                                onChange={(e) => setEditSessEnd(Number(e.target.value))}
                                className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm font-mono text-[#131629] dark:text-[#eef0fa]"
                              >
                                {HOUR_OPTIONS.slice(1).map((h) => (
                                  <option key={h} value={h}>
                                    {formatHourWithPeriod(h, use24h)}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="flex items-center gap-2 text-xs text-[#131629] dark:text-[#eef0fa] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editSessIsLab}
                                  onChange={(e) => setEditSessIsLab(e.target.checked)}
                                  className="h-4 w-4 accent-[#2f5ee0]"
                                />
                                <span>Lab session</span>
                              </label>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingSessionId(null)}
                                  className="rounded-lg border border-[#d6dae8] dark:border-[#313659] px-3 py-1.5 text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] min-h-[36px]"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveSessionEdit(sess)}
                                  className="rounded-lg bg-[#2f5ee0] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#244ec4] min-h-[36px]"
                                >
                                  Save
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}


      {/* CONTINUOUS DAY ORDER SYSTEM */}
      {section === 'dayOrder' && (
        <DayOrderAdminCard
          config={dayOrderConfig}
          academicCalendars={academicCalendars}
          onSyncHolidaysFromCalendars={onSyncHolidaysFromCalendars}
          onSaveConfig={onSaveDayOrderConfig}
          authUser={authUser}
          isCloudAdmin={isCloudAdmin}
          cloudSynced={cloudSynced}
          lastCloudUpdateIso={lastCloudUpdateIso}
          cloudSaving={cloudSaving}
          cloudError={cloudError}
          onSignIn={onAdminSignIn}
          onSignOut={onAdminSignOut}
          onNotify={showToast}
        />
      )}

      {/* TIMETABLE DETAILS EDITOR */}
      {section === 'details' && (
        <section className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5 sm:p-6 max-w-2xl">
          <h2 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
            Timetable & app settings
          </h2>
          <p className="mt-1 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
            Edit the section name, year label, department note, and app name shown in the header, schedule views, browser tab, and calendar export.
          </p>

          <form onSubmit={handleSaveMetaSubmit} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="meta-section"
                  className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                >
                  Section / timetable name
                </label>
                <input
                  id="meta-section"
                  type="text"
                  value={draftSectionName}
                  onChange={(e) => {
                    setDraftSectionName(e.target.value);
                    if (metaError) setMetaError(null);
                  }}
                  placeholder="e.g. 24S20"
                  className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2.5 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                />
                {metaError && (
                  <p className="mt-1 text-xs text-[#c92a2a] dark:text-[#ff8787]">{metaError}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="meta-year"
                  className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                >
                  Year / semester label
                </label>
                <input
                  id="meta-year"
                  type="text"
                  value={draftYearLabel}
                  onChange={(e) => setDraftYearLabel(e.target.value)}
                  placeholder="e.g. III Year · Sem 6"
                  className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2.5 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="meta-subtitle"
                className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
              >
                Optional subtitle (department, block, or batch)
              </label>
              <input
                id="meta-subtitle"
                type="text"
                value={draftSubtitle}
                onChange={(e) => setDraftSubtitle(e.target.value)}
                placeholder="e.g. CSE Department · Block 8"
                className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2.5 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
              />
            </div>

            <div>
              <label
                htmlFor="meta-app-name"
                className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
              >
                App name (optional)
              </label>
              <input
                id="meta-app-name"
                type="text"
                value={draftAppName}
                onChange={(e) => setDraftAppName(e.target.value)}
                placeholder="Default: KLU Time"
                className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2.5 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
              />
              <p className="mt-1 text-[11px] text-[#585e7a] dark:text-[#9ba1bf]">
                Shown in the top bar, browser tab title, and footer. Leave blank to use KLU Time automatically.
              </p>
            </div>

            <div className="rounded-xl border border-[#eef0f6] dark:border-[#232745] bg-[#f8f9fd] dark:bg-[#131629] px-4 py-3">
              <p className="text-[11px] font-medium text-[#585e7a] dark:text-[#9ba1bf]">
                Preview
              </p>
              <p className="mt-1 text-base font-bold font-display text-[#131629] dark:text-[#eef0fa]">
                {getAppTitle({
                  sectionName: draftSectionName,
                  yearLabel: draftYearLabel,
                  subtitle: draftSubtitle,
                  appName: draftAppName,
                })}
              </p>
              <p className="text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                {[
                  `Section ${draftSectionName.trim() || '24S20'}`,
                  draftYearLabel.trim(),
                  draftSubtitle.trim(),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2f5ee0] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#244ec4] transition-colors min-h-[44px]"
              >
                <Check className="h-4 w-4" />
                <span>Save settings</span>
              </button>
            </div>
          </form>

          <AcademicCalendarUpload
            academicCalendars={academicCalendars}
            onSaveCalendar={onSaveAcademicCalendar}
            onDeleteCalendar={onDeleteAcademicCalendar}
            onNotify={showToast}
          />
        </section>
      )}

      {/* Admin PIN Lock Card */}
      <section className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <Lock className="h-5 w-5 text-[#2f5ee0] dark:text-[#89abff] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-[#131629] dark:text-[#eef0fa]">
                Admin PIN lock
              </h2>
              <p className="mt-0.5 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                {pinConfig
                  ? 'Protected with a 4-digit PIN stored locally as a salted hash.'
                  : 'Protect add, edit, and delete controls with a 4-digit PIN to prevent accidental changes.'}
              </p>
            </div>
          </div>

          {pinMode === 'idle' && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!pinConfig ? (
                <button
                  type="button"
                  onClick={() => setPinMode('set')}
                  className="rounded-lg bg-[#2f5ee0] px-4 py-2 text-sm font-medium text-white hover:bg-[#244ec4] transition-colors whitespace-nowrap min-h-[42px]"
                >
                  Set 4-digit PIN
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setPinMode('change')}
                    className="rounded-lg border border-[#d6dae8] dark:border-[#313659] px-3.5 py-2 text-xs font-medium text-[#131629] dark:text-[#eef0fa] hover:bg-[#f5f6fa] dark:hover:bg-[#232745] whitespace-nowrap min-h-[40px]"
                  >
                    Change PIN
                  </button>
                  <button
                    type="button"
                    onClick={() => setPinMode('remove')}
                    className="rounded-lg border border-[#ffc9c9] dark:border-[#6e2a2e] px-3.5 py-2 text-xs font-medium text-[#c92a2a] dark:text-[#ff8787] hover:bg-[#fff5f5] dark:hover:bg-[#3a1a1d] whitespace-nowrap min-h-[40px]"
                  >
                    Remove PIN
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {pinConfig && pinMode === 'idle' && (
          <div className="flex items-center justify-between gap-4 border-t border-[#eef0f6] dark:border-[#232745] pt-3.5">
            <div>
              <p className="text-sm font-medium text-[#131629] dark:text-[#eef0fa]">
                Auto-lock when leaving Admin
              </p>
              <p className="text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                Require your PIN again whenever you switch away to another tab.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={pinConfig.autoLock}
              onClick={() =>
                onSavePinConfig({ ...pinConfig, autoLock: !pinConfig.autoLock })
              }
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                pinConfig.autoLock ? 'bg-[#2f5ee0]' : 'bg-[#d0d5e4] dark:bg-[#313659]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                  pinConfig.autoLock ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        )}

        {pinMode !== 'idle' && (
          <form
            onSubmit={(e) => void handleSubmitPinForm(e)}
            className="border-t border-[#eef0f6] dark:border-[#232745] pt-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(pinMode === 'change' || pinMode === 'remove') && (
                <div>
                  <label
                    htmlFor="pin-current"
                    className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                  >
                    Current PIN
                  </label>
                  <input
                    id="pin-current"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    autoComplete="off"
                    value={currentPinInput}
                    onChange={(e) => setCurrentPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="••••"
                    className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm font-mono tracking-widest text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                  />
                </div>
              )}

              {(pinMode === 'set' || pinMode === 'change') && (
                <>
                  <div>
                    <label
                      htmlFor="pin-new"
                      className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                    >
                      New 4-digit PIN
                    </label>
                    <input
                      id="pin-new"
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      autoComplete="new-password"
                      value={newPinInput}
                      onChange={(e) => setNewPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm font-mono tracking-widest text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pin-confirm"
                      className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1"
                    >
                      Confirm PIN
                    </label>
                    <input
                      id="pin-confirm"
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      autoComplete="new-password"
                      value={confirmPinInput}
                      onChange={(e) => setConfirmPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="••••"
                      className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm font-mono tracking-widest text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
                    />
                  </div>
                </>
              )}
            </div>

            {pinError && (
              <p className="text-xs font-medium text-[#c92a2a] dark:text-[#ff8787]">{pinError}</p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={resetPinForm}
                className="rounded-lg border border-[#d6dae8] dark:border-[#313659] px-3.5 py-2 text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] min-h-[38px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className={`rounded-lg px-4 py-2 text-xs font-medium text-white min-h-[38px] ${
                  pinMode === 'remove'
                    ? 'bg-[#c92a2a] hover:bg-[#a61e1e]'
                    : 'bg-[#2f5ee0] hover:bg-[#244ec4]'
                }`}
              >
                {pinMode === 'set'
                  ? 'Enable PIN'
                  : pinMode === 'change'
                    ? 'Save new PIN'
                    : 'Remove PIN'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Restore Default Data Bar */}
      <section className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[#131629] dark:text-[#eef0fa]">
              Reset to default 24S20 timetable
            </h2>
            <p className="mt-0.5 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
              Restore all original subjects, teachers, rooms, and weekly slots from the source timetable file.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setResetAckChecked(false);
              setConfirmReset(true);
            }}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#d6dae8] dark:border-[#313659] px-4 py-2 text-sm font-medium text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa] whitespace-nowrap shrink-0 min-h-[42px]"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Reset defaults</span>
          </button>
        </div>
      </section>

      {confirmReset && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          onClick={closeResetModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-defaults-title"
            className="w-full max-w-md rounded-2xl border border-[#e4e7f0] dark:border-[#2a2f52] bg-white dark:bg-[#171a2f] p-5 sm:p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-[#c92a2a] dark:text-[#ff8787] shrink-0 mt-0.5" />
                <div>
                  <h3
                    id="reset-defaults-title"
                    className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]"
                  >
                    Confirm reset to default settings
                  </h3>
                  <p className="mt-1 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                    Are you sure you want to restore the original 24S20 timetable?
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeResetModal}
                aria-label="Close confirmation"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#585e7a] dark:text-[#9ba1bf] hover:bg-[#f0f2f8] dark:hover:bg-[#232745] shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ul className="space-y-1.5 rounded-xl border border-[#eef0f6] dark:border-[#232745] bg-[#f8f9fd] dark:bg-[#131629] p-3.5 text-xs text-[#585e7a] dark:text-[#9ba1bf] list-disc list-inside">
              <li>Restores default subjects, faculty names, room numbers, and weekly class slots.</li>
              <li>Resets section name, year label, subtitle, and app name back to defaults.</li>
              <li>Clears custom subject names, personal notes, and muted subject alerts.</li>
              {pinConfig && <li>Your Admin PIN lock will remain enabled.</li>}
            </ul>

            <label className="flex items-start gap-2.5 text-xs text-[#131629] dark:text-[#eef0fa] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={resetAckChecked}
                onChange={(e) => setResetAckChecked(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-[#d6dae8] accent-[#c92a2a] shrink-0"
              />
              <span>
                Yes, I confirm restoring default settings and replacing my current changes.
              </span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={closeResetModal}
                className="rounded-lg border border-[#d6dae8] dark:border-[#313659] px-4 py-2 text-sm font-medium text-[#131629] dark:text-[#eef0fa] hover:bg-[#f5f6fa] dark:hover:bg-[#232745] min-h-[42px]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!resetAckChecked}
                onClick={() => {
                  onResetDefaults();
                  closeResetModal();
                  setDraftSectionName('24S20');
                  setDraftYearLabel('III Year');
                  setDraftSubtitle('');
                  setDraftAppName('KLU Time');
                  showToast('Restored default 24S20 timetable');
                }}
                className="rounded-lg bg-[#c92a2a] px-4 py-2 text-sm font-medium text-white hover:bg-[#a61e1e] disabled:opacity-45 disabled:cursor-not-allowed transition-opacity min-h-[42px]"
              >
                Confirm reset
              </button>
            </div>
          </div>
        </div>
      )}

      <p className="pt-2 text-center text-xs text-[#585e7a] dark:text-[#9ba1bf]">
        Developed by <span className="font-medium text-[#131629] dark:text-[#eef0fa]">Anchal Singh</span>
      </p>
    </div>
  );
};
