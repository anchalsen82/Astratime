import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  Cloud,
  CloudOff,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { DAY_NAMES } from '../data/timetable';
import {
  MAX_HOLIDAYS,
  MAX_HOLIDAY_NAME_LENGTH,
  MAX_OVERRIDES,
  MAX_OVERRIDE_REASON_LENGTH,
  MAX_SEMESTER_NAME_LENGTH,
  MAX_SPECIAL_LABEL_LENGTH,
  MAX_SPECIAL_WORKING_DAYS,
  formatDayOrderHolidayLabel,
  generateDayOrderEntryId,
  getWeekdayIndexFromDateKey,
  resolveDayOrderForDate,
  type DayOrderConfig,
  type DayOrderNumber,
  type DayOrderOverrideEntry,
  type HolidayEntry,
  type SpecialWorkingDayEntry,
} from '../lib/dayOrder';
import { toLocalDateKey, type SavedAcademicCalendar } from '../lib/academicCalendar';

interface DayOrderAdminCardProps {
  config: DayOrderConfig;
  academicCalendars?: SavedAcademicCalendar[];
  onSyncHolidaysFromCalendars?: () => { changed: boolean; detectedCount: number };
  onSaveConfig: (next: DayOrderConfig) => Promise<void>;
  authUser: User | null;
  isCloudAdmin: boolean;
  cloudSynced: boolean;
  lastCloudUpdateIso: string | null;
  cloudSaving: boolean;
  cloudError: string | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onNotify: (msg: string) => void;
}

const DAY_ORDER_OPTIONS: DayOrderNumber[] = [1, 2, 3, 4, 5];

export const DayOrderAdminCard: React.FC<DayOrderAdminCardProps> = ({
  config,
  academicCalendars = [],
  onSyncHolidaysFromCalendars,
  onSaveConfig,
  authUser,
  isCloudAdmin,
  cloudSynced,
  lastCloudUpdateIso,
  cloudSaving,
  cloudError,
  onSignIn,
  onSignOut,
  onNotify,
}) => {
  // Semester config form
  const [semesterName, setSemesterName] = useState(config.semesterName);
  const [startDate, setStartDate] = useState(config.semesterStartDate);
  const [endDate, setEndDate] = useState(config.semesterEndDate);
  const [startOrder, setStartOrder] = useState<DayOrderNumber>(config.startDayOrder);
  const [semesterError, setSemesterError] = useState<string | null>(null);

  useEffect(() => {
    setSemesterName(config.semesterName);
    setStartDate(config.semesterStartDate);
    setEndDate(config.semesterEndDate);
    setStartOrder(config.startDayOrder);
  }, [config.semesterName, config.semesterStartDate, config.semesterEndDate, config.startDayOrder]);

  // Holiday add/edit state
  const [holName, setHolName] = useState('');
  const [holDate, setHolDate] = useState('');
  const [holEndDate, setHolEndDate] = useState('');
  const [editingHolId, setEditingHolId] = useState<string | null>(null);
  const [holError, setHolError] = useState<string | null>(null);

  // Special working day add/edit state
  const [swdDate, setSwdDate] = useState('');
  const [swdLabel, setSwdLabel] = useState('Special Working Saturday');
  const [swdOrder, setSwdOrder] = useState<string>('');
  const [editingSwdId, setEditingSwdId] = useState<string | null>(null);
  const [swdError, setSwdError] = useState<string | null>(null);

  // Override add/edit state
  const [ovrDate, setOvrDate] = useState('');
  const [ovrOrder, setOvrOrder] = useState<DayOrderNumber>(1);
  const [ovrReason, setOvrReason] = useState('');
  const [editingOvrId, setEditingOvrId] = useState<string | null>(null);
  const [ovrError, setOvrError] = useState<string | null>(null);

  // Live date tester
  const [testDate, setTestDate] = useState(() => toLocalDateKey(new Date()));
  const testResolution = useMemo(
    () => resolveDayOrderForDate(config, testDate),
    [config, testDate]
  );

  const calendarHolidayCount = useMemo(
    () => config.holidays.filter((h) => h.source === 'academic_calendar').length,
    [config.holidays]
  );
  const manualHolidayCount = config.holidays.length - calendarHolidayCount;

  const persist = async (next: DayOrderConfig, toastMsg: string) => {
    try {
      await onSaveConfig(next);
      onNotify(toastMsg);
    } catch {
      // Cloud error message is surfaced by parent state
    }
  };

  const handleToggleEnabled = () => {
    const nextEnabled = !config.enabled;
    void persist(
      { ...config, enabled: nextEnabled },
      nextEnabled
        ? 'Continuous Day Order System enabled'
        : 'Returned to normal weekday timetable'
    );
  };

  const handleSaveSemester = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = semesterName.trim().slice(0, MAX_SEMESTER_NAME_LENGTH);
    if (!cleanName) {
      setSemesterError('Enter a semester label.');
      return;
    }
    if (!startDate || !endDate || endDate < startDate) {
      setSemesterError('End date must be on or after start date.');
      return;
    }
    setSemesterError(null);
    void persist(
      {
        ...config,
        semesterName: cleanName,
        semesterStartDate: startDate,
        semesterEndDate: endDate,
        startDayOrder: startOrder,
      },
      'Saved semester Day Order settings'
    );
  };

  // Holiday handlers
  const resetHolidayForm = () => {
    setHolName('');
    setHolDate('');
    setHolEndDate('');
    setEditingHolId(null);
    setHolError(null);
  };

  const handleSaveHoliday = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = holName.trim().slice(0, MAX_HOLIDAY_NAME_LENGTH);
    if (!cleanName || !holDate) {
      setHolError('Enter a holiday name and date.');
      return;
    }
    if (holEndDate && holEndDate < holDate) {
      setHolError('End date must be on or after start date.');
      return;
    }
    if (!editingHolId && config.holidays.length >= MAX_HOLIDAYS) {
      setHolError(`Maximum ${MAX_HOLIDAYS} holidays allowed.`);
      return;
    }
    const entry: HolidayEntry = {
      id: editingHolId ?? generateDayOrderEntryId('hol'),
      date: holDate,
      name: cleanName,
      source: 'manual',
      ...(holEndDate && holEndDate > holDate ? { endDate: holEndDate } : {}),
    };
    const nextHolidays = editingHolId
      ? config.holidays.map((h) => (h.id === editingHolId ? entry : h))
      : [...config.holidays, entry];
    nextHolidays.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
    resetHolidayForm();
    void persist(
      { ...config, holidays: nextHolidays },
      editingHolId ? `Updated holiday "${cleanName}"` : `Added holiday "${cleanName}"`
    );
  };

  const handleStartEditHoliday = (h: HolidayEntry) => {
    setEditingHolId(h.id);
    setHolName(h.name);
    setHolDate(h.date);
    setHolEndDate(h.endDate ?? '');
    setHolError(null);
  };

  const handleDeleteHoliday = (id: string, name: string) => {
    const nextHolidays = config.holidays.filter((h) => h.id !== id);
    if (editingHolId === id) resetHolidayForm();
    void persist({ ...config, holidays: nextHolidays }, `Removed holiday "${name}"`);
  };

  // Special working day handlers
  const resetSwdForm = () => {
    setSwdDate('');
    setSwdLabel('Special Working Saturday');
    setSwdOrder('');
    setEditingSwdId(null);
    setSwdError(null);
  };

  const handleSaveSwd = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = swdLabel.trim().slice(0, MAX_SPECIAL_LABEL_LENGTH);
    if (!swdDate || !cleanLabel) {
      setSwdError('Enter a date and label.');
      return;
    }
    if (!editingSwdId && config.specialWorkingDays.length >= MAX_SPECIAL_WORKING_DAYS) {
      setSwdError(`Maximum ${MAX_SPECIAL_WORKING_DAYS} special working days allowed.`);
      return;
    }
    const parsedOrder = swdOrder ? (Number(swdOrder) as DayOrderNumber) : undefined;
    const entry: SpecialWorkingDayEntry = {
      id: editingSwdId ?? generateDayOrderEntryId('swd'),
      date: swdDate,
      label: cleanLabel,
      ...(parsedOrder ? { dayOrderOverride: parsedOrder } : {}),
    };
    const nextList = editingSwdId
      ? config.specialWorkingDays.map((s) => (s.id === editingSwdId ? entry : s))
      : [...config.specialWorkingDays.filter((s) => s.date !== swdDate), entry];
    nextList.sort((a, b) => a.date.localeCompare(b.date));
    resetSwdForm();
    void persist(
      { ...config, specialWorkingDays: nextList },
      editingSwdId ? `Updated "${cleanLabel}"` : `Added "${cleanLabel}"`
    );
  };

  const handleStartEditSwd = (s: SpecialWorkingDayEntry) => {
    setEditingSwdId(s.id);
    setSwdDate(s.date);
    setSwdLabel(s.label);
    setSwdOrder(s.dayOrderOverride ? String(s.dayOrderOverride) : '');
    setSwdError(null);
  };

  const handleDeleteSwd = (id: string, label: string) => {
    const nextList = config.specialWorkingDays.filter((s) => s.id !== id);
    if (editingSwdId === id) resetSwdForm();
    void persist({ ...config, specialWorkingDays: nextList }, `Removed "${label}"`);
  };

  // Override handlers
  const resetOverrideForm = () => {
    setOvrDate('');
    setOvrOrder(1);
    setOvrReason('');
    setEditingOvrId(null);
    setOvrError(null);
  };

  const handleSaveOverride = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ovrDate) {
      setOvrError('Choose a date to override.');
      return;
    }
    if (!editingOvrId && config.overrides.length >= MAX_OVERRIDES) {
      setOvrError(`Maximum ${MAX_OVERRIDES} overrides allowed.`);
      return;
    }
    const cleanReason =
      ovrReason.trim().slice(0, MAX_OVERRIDE_REASON_LENGTH) || 'Official schedule override';
    const entry: DayOrderOverrideEntry = {
      id: editingOvrId ?? generateDayOrderEntryId('ovr'),
      date: ovrDate,
      dayOrder: ovrOrder,
      reason: cleanReason,
    };
    const nextList = editingOvrId
      ? config.overrides.map((o) => (o.id === editingOvrId ? entry : o))
      : [...config.overrides.filter((o) => o.date !== ovrDate), entry];
    nextList.sort((a, b) => a.date.localeCompare(b.date));
    resetOverrideForm();
    void persist(
      { ...config, overrides: nextList },
      `Set ${ovrDate} to Day ${ovrOrder}`
    );
  };

  const handleStartEditOvr = (o: DayOrderOverrideEntry) => {
    setEditingOvrId(o.id);
    setOvrDate(o.date);
    setOvrOrder(o.dayOrder);
    setOvrReason(o.reason);
    setOvrError(null);
  };

  const handleDeleteOvr = (id: string, date: string) => {
    const nextList = config.overrides.filter((o) => o.id !== id);
    if (editingOvrId === id) resetOverrideForm();
    void persist({ ...config, overrides: nextList }, `Removed override for ${date}`);
  };

  const formatUpdatedTime = (iso: string | null) => {
    if (!iso) return '';
    try {
      return new Date(iso).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  return (
    <div className="space-y-6">
      {/* Cloud Sync & Admin Auth Banner */}
      <section className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            {cloudSynced && isCloudAdmin ? (
              <Cloud className="h-5 w-5 text-[#2f8545] dark:text-[#6fd38a] shrink-0 mt-0.5" />
            ) : (
              <CloudOff className="h-5 w-5 text-[#585e7a] dark:text-[#9ba1bf] shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#131629] dark:text-[#eef0fa]">
                Database sync for all users
              </h2>
              <p className="mt-0.5 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                {isCloudAdmin && authUser
                  ? `Signed in as ${authUser.email} — changes save directly to the database and update all students automatically.`
                  : authUser
                    ? `Signed in as ${authUser.email}, which does not have Admin write access. Changes below are saved locally on this device only.`
                    : 'Sign in with the Admin Google account to publish Day Order settings, holidays, and overrides to all users.'}
                {lastCloudUpdateIso ? ` Last synced: ${formatUpdatedTime(lastCloudUpdateIso)}.` : ''}
              </p>
              {cloudSaving && (
                <p className="mt-1 text-xs font-medium text-[#2f5ee0] dark:text-[#89abff]">
                  Saving to database…
                </p>
              )}
              {cloudError && (
                <p className="mt-1 text-xs font-medium text-[#c92a2a] dark:text-[#ff8787]">
                  {cloudError}
                </p>
              )}
            </div>
          </div>

          <div className="shrink-0">
            {!authUser ? (
              <button
                type="button"
                onClick={() => void onSignIn()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#2f5ee0] px-4 py-2 text-xs font-medium text-white hover:bg-[#244ec4] transition-colors min-h-[40px] whitespace-nowrap"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Admin sign in</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="inline-flex items-center gap-2 rounded-lg border border-[#d6dae8] dark:border-[#313659] px-3.5 py-2 text-xs font-medium text-[#131629] dark:text-[#eef0fa] hover:bg-[#f5f6fa] dark:hover:bg-[#232745] transition-colors min-h-[40px] whitespace-nowrap"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Master Toggle & Semester Setup */}
      <section className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5 sm:p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
              Continuous Day Order System
            </h2>
            <p className="mt-1 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
              {config.enabled
                ? 'ON — Follows Day 1–5 continuously. Holidays pause the order without skipping; after Day 5 the next working day starts from Day 1.'
                : 'OFF — Hidden from dashboard. App uses the normal Monday–Friday weekday timetable.'}
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={config.enabled}
            aria-label="Toggle Continuous Day Order System"
            onClick={handleToggleEnabled}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f5ee0] ${
              config.enabled ? 'bg-[#2f5ee0]' : 'bg-[#d0d5e4] dark:bg-[#313659]'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                config.enabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <form onSubmit={handleSaveSemester} className="pt-4 border-t border-[#eef0f6] dark:border-[#232745] space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="do-semester" className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1">
                Semester name
              </label>
              <input
                id="do-semester"
                type="text"
                maxLength={MAX_SEMESTER_NAME_LENGTH}
                value={semesterName}
                onChange={(e) => setSemesterName(e.target.value)}
                className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
              />
            </div>
            <div>
              <label htmlFor="do-start-order" className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1">
                Starting Day Order (first working day)
              </label>
              <select
                id="do-start-order"
                value={startOrder}
                onChange={(e) => setStartOrder(Number(e.target.value) as DayOrderNumber)}
                className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
              >
                {DAY_ORDER_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    Day {n} — {DAY_NAMES[n - 1]} Timetable
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="do-start-date" className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1">
                Semester start date
              </label>
              <input
                id="do-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm font-mono text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
              />
            </div>
            <div>
              <label htmlFor="do-end-date" className="block text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] mb-1">
                Semester end date
              </label>
              <input
                id="do-end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm font-mono text-[#131629] dark:text-[#eef0fa] focus:outline-none focus:border-[#2f5ee0]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="flex items-center justify-between gap-3 rounded-xl border border-[#eef0f6] dark:border-[#232745] px-3.5 py-2.5 text-xs">
              <span className="text-[#131629] dark:text-[#eef0fa]">Saturdays working by default</span>
              <input
                type="checkbox"
                checked={config.saturdayDefaultWorking}
                onChange={(e) =>
                  void persist(
                    { ...config, saturdayDefaultWorking: e.target.checked },
                    e.target.checked ? 'Saturdays set as working days' : 'Saturdays set as holidays by default'
                  )
                }
                className="h-4 w-4 accent-[#2f5ee0]"
              />
            </label>
            <label className="flex items-center justify-between gap-3 rounded-xl border border-[#eef0f6] dark:border-[#232745] px-3.5 py-2.5 text-xs">
              <span className="text-[#131629] dark:text-[#eef0fa]">Sundays working by default</span>
              <input
                type="checkbox"
                checked={config.sundayDefaultWorking}
                onChange={(e) =>
                  void persist(
                    { ...config, sundayDefaultWorking: e.target.checked },
                    e.target.checked ? 'Sundays set as working days' : 'Sundays set as holidays by default'
                  )
                }
                className="h-4 w-4 accent-[#2f5ee0]"
              />
            </label>
          </div>

          {semesterError && (
            <p className="text-xs text-[#c92a2a] dark:text-[#ff8787]">{semesterError}</p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2f5ee0] px-4 py-2 text-xs font-medium text-white hover:bg-[#244ec4] transition-colors min-h-[40px]"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Save semester setup</span>
            </button>
          </div>
        </form>

        {/* Live Calculator Preview */}
        <div className="rounded-xl border border-[#d6e2fc] dark:border-[#28396b] bg-[#f4f7ff] dark:bg-[#17203b] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#2850be] dark:text-[#9cb7ff]">
              <Calendar className="h-3.5 w-3.5 shrink-0" />
              <span>Check any date</span>
            </div>
            <p className="mt-1 text-sm font-semibold text-[#131629] dark:text-[#eef0fa]">
              {!config.enabled
                ? 'System is OFF (normal weekday schedule)'
                : testResolution.isWorkingDay && testResolution.dayOrder
                  ? `DAY ORDER: DAY ${testResolution.dayOrder} · ${testResolution.timetableDayName} Timetable`
                  : testResolution.status === 'holiday'
                    ? `Holiday (${formatDayOrderHolidayLabel(
                        testResolution.holidayName ?? 'College Holiday',
                        testResolution.holidayStartDate ?? testDate,
                        testResolution.holidayEndDate
                      )}) — next working day: Day ${testResolution.nextDayOrder ?? '—'}`
                    : testResolution.status === 'weekend'
                      ? `${DAY_NAMES[getWeekdayIndexFromDateKey(testDate)]} Holiday — next working day: Day ${testResolution.nextDayOrder ?? '—'}`
                      : testResolution.status === 'before_semester'
                        ? `Before semester start (starts at Day ${config.startDayOrder})`
                        : 'Outside configured semester dates'}
            </p>
            {config.enabled && testResolution.isOverridden && testResolution.overrideReason && (
              <p className="text-[11px] text-[#2850be] dark:text-[#9cb7ff]">
                Override: {testResolution.overrideReason}
              </p>
            )}
            {config.enabled && testResolution.isSpecialWorkingDay && testResolution.specialLabel && (
              <p className="text-[11px] text-[#2850be] dark:text-[#9cb7ff]">
                {testResolution.specialLabel}
              </p>
            )}
          </div>
          <input
            type="date"
            aria-label="Test date for Day Order calculation"
            value={testDate}
            onChange={(e) => setTestDate(e.target.value)}
            className="rounded-lg border border-[#c7d7fe] dark:border-[#34498a] bg-white dark:bg-[#131629] px-3 py-2 text-xs font-mono text-[#131629] dark:text-[#eef0fa] shrink-0"
          />
        </div>
      </section>

      {/* Grid for Holidays, Special Working Days, and Overrides */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Holidays Manager */}
        <section className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
                Holidays ({config.holidays.length})
              </h3>
              <p className="mt-0.5 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                {calendarHolidayCount > 0 || manualHolidayCount > 0
                  ? `${calendarHolidayCount} from academic calendar · ${manualHolidayCount} manual. `
                  : ''}
                {academicCalendars.length === 0 && calendarHolidayCount === 0
                  ? 'Upload your academic calendar in Settings to detect holidays automatically. '
                  : ''}
                Holidays pause Day Order without skipping any day.
              </p>
            </div>
            {academicCalendars.length > 0 && onSyncHolidaysFromCalendars && (
              <button
                type="button"
                onClick={() => {
                  const res = onSyncHolidaysFromCalendars();
                  onNotify(
                    res.changed
                      ? `Synced ${res.detectedCount} ${res.detectedCount === 1 ? 'holiday' : 'holidays'} from academic calendar`
                      : `Holidays already in sync (${res.detectedCount} from academic calendar)`
                  );
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6dae8] dark:border-[#313659] px-2.5 py-1.5 text-[11px] font-medium text-[#131629] dark:text-[#eef0fa] hover:bg-[#f5f6fa] dark:hover:bg-[#232745] transition-colors shrink-0 min-h-[34px] whitespace-nowrap"
              >
                <RefreshCw className="h-3 w-3 shrink-0" />
                <span>Sync</span>
              </button>
            )}
          </div>

          <form onSubmit={handleSaveHoliday} className="space-y-3">
            <input
              type="text"
              maxLength={MAX_HOLIDAY_NAME_LENGTH}
              value={holName}
              onChange={(e) => setHolName(e.target.value)}
              placeholder="Holiday name (e.g. Pongal Holidays)"
              className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm text-[#131629] dark:text-[#eef0fa]"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#585e7a] dark:text-[#9ba1bf] mb-1">
                  Start date
                </label>
                <input
                  type="date"
                  value={holDate}
                  onChange={(e) => setHolDate(e.target.value)}
                  className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-2.5 py-2 text-xs font-mono text-[#131629] dark:text-[#eef0fa]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#585e7a] dark:text-[#9ba1bf] mb-1">
                  End date (optional)
                </label>
                <input
                  type="date"
                  value={holEndDate}
                  onChange={(e) => setHolEndDate(e.target.value)}
                  className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-2.5 py-2 text-xs font-mono text-[#131629] dark:text-[#eef0fa]"
                />
              </div>
            </div>
            {holError && <p className="text-xs text-[#c92a2a] dark:text-[#ff8787]">{holError}</p>}
            <div className="flex items-center justify-end gap-2">
              {editingHolId && (
                <button
                  type="button"
                  onClick={resetHolidayForm}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#d6dae8] dark:border-[#313659] px-3 py-2 text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf]"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Cancel</span>
                </button>
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#2f5ee0] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#244ec4] min-h-[38px]"
              >
                {editingHolId ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                <span>{editingHolId ? 'Update holiday' : 'Add holiday'}</span>
              </button>
            </div>
          </form>

          {config.holidays.length === 0 ? (
            <p className="text-xs text-[#585e7a] dark:text-[#9ba1bf] pt-2 border-t border-[#eef0f6] dark:border-[#232745]">
              No holidays added yet.
            </p>
          ) : (
            <ul className="divide-y divide-[#eef0f6] dark:divide-[#232745] border-t border-[#eef0f6] dark:border-[#232745] max-h-72 overflow-y-auto">
              {config.holidays.map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#131629] dark:text-[#eef0fa] truncate">
                      {formatDayOrderHolidayLabel(h.name, h.date, h.endDate)}
                    </p>
                    <p
                      className={`mt-0.5 inline-flex items-center gap-1 text-[11px] max-w-full ${
                        h.source === 'academic_calendar'
                          ? 'text-[#2850be] dark:text-[#9cb7ff]'
                          : 'text-[#585e7a] dark:text-[#9ba1bf]'
                      }`}
                    >
                      {h.source === 'academic_calendar' && (
                        <Calendar className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">
                        {h.source === 'academic_calendar'
                          ? `From ${h.sourceCalendarTitle || 'Academic Calendar'}`
                          : 'Manual'}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStartEditHoliday(h)}
                      aria-label={`Edit ${h.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e4e7f0] dark:border-[#2a2f52] text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteHoliday(h.id, h.name)}
                      aria-label={`Delete ${h.name}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e4e7f0] dark:border-[#2a2f52] text-[#c92a2a] dark:text-[#ff8787] hover:bg-[#fff5f5] dark:hover:bg-[#3a1a1d]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Special Working Days & Overrides */}
        <div className="space-y-6">
          <section className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
                Special working days ({config.specialWorkingDays.length})
              </h3>
              <p className="mt-0.5 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                Mark special working Saturdays or working days overriding a holiday.
              </p>
            </div>

            <form onSubmit={handleSaveSwd} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="date"
                  value={swdDate}
                  onChange={(e) => setSwdDate(e.target.value)}
                  className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-2.5 py-2 text-xs font-mono text-[#131629] dark:text-[#eef0fa]"
                />
                <select
                  value={swdOrder}
                  onChange={(e) => setSwdOrder(e.target.value)}
                  aria-label="Optional Day Order"
                  className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-2.5 py-2 text-xs text-[#131629] dark:text-[#eef0fa]"
                >
                  <option value="">Auto-continue Day Order</option>
                  {DAY_ORDER_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      Force Day {n} ({DAY_NAMES[n - 1]})
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                maxLength={MAX_SPECIAL_LABEL_LENGTH}
                value={swdLabel}
                onChange={(e) => setSwdLabel(e.target.value)}
                placeholder="Label (e.g. Special Working Saturday)"
                className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm text-[#131629] dark:text-[#eef0fa]"
              />
              {swdError && <p className="text-xs text-[#c92a2a] dark:text-[#ff8787]">{swdError}</p>}
              <div className="flex items-center justify-end gap-2">
                {editingSwdId && (
                  <button
                    type="button"
                    onClick={resetSwdForm}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#d6dae8] dark:border-[#313659] px-3 py-2 text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf]"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Cancel</span>
                  </button>
                )}
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2f5ee0] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#244ec4] min-h-[38px]"
                >
                  {editingSwdId ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  <span>{editingSwdId ? 'Update day' : 'Add working day'}</span>
                </button>
              </div>
            </form>

            {config.specialWorkingDays.length > 0 && (
              <ul className="divide-y divide-[#eef0f6] dark:divide-[#232745] border-t border-[#eef0f6] dark:border-[#232745]">
                {config.specialWorkingDays.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#131629] dark:text-[#eef0fa] truncate">
                        {s.label}
                      </p>
                      <p className="text-[11px] font-mono text-[#585e7a] dark:text-[#9ba1bf]">
                        {s.date}
                        {s.dayOrderOverride ? ` · Day ${s.dayOrderOverride}` : ' · Auto order'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleStartEditSwd(s)}
                        aria-label={`Edit ${s.label}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e4e7f0] dark:border-[#2a2f52] text-[#585e7a] dark:text-[#9ba1bf]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSwd(s.id, s.label)}
                        aria-label={`Delete ${s.label}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e4e7f0] dark:border-[#2a2f52] text-[#c92a2a] dark:text-[#ff8787]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
                Official Day Order overrides ({config.overrides.length})
              </h3>
              <p className="mt-0.5 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
                Override a date's Day Order from an official circular. Subsequent working days continue from the new order.
              </p>
            </div>

            <form onSubmit={handleSaveOverride} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="date"
                  value={ovrDate}
                  onChange={(e) => setOvrDate(e.target.value)}
                  className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-2.5 py-2 text-xs font-mono text-[#131629] dark:text-[#eef0fa]"
                />
                <select
                  value={ovrOrder}
                  onChange={(e) => setOvrOrder(Number(e.target.value) as DayOrderNumber)}
                  aria-label="Override Day Order"
                  className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-2.5 py-2 text-xs text-[#131629] dark:text-[#eef0fa]"
                >
                  {DAY_ORDER_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      Day {n} — {DAY_NAMES[n - 1]} Timetable
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                maxLength={MAX_OVERRIDE_REASON_LENGTH}
                value={ovrReason}
                onChange={(e) => setOvrReason(e.target.value)}
                placeholder="Reason (e.g. KLU Circular #14)"
                className="w-full rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#131629] px-3 py-2 text-sm text-[#131629] dark:text-[#eef0fa]"
              />
              {ovrError && <p className="text-xs text-[#c92a2a] dark:text-[#ff8787]">{ovrError}</p>}
              <div className="flex items-center justify-end gap-2">
                {editingOvrId && (
                  <button
                    type="button"
                    onClick={resetOverrideForm}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#d6dae8] dark:border-[#313659] px-3 py-2 text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf]"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>Cancel</span>
                  </button>
                )}
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2f5ee0] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#244ec4] min-h-[38px]"
                >
                  {editingOvrId ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  <span>{editingOvrId ? 'Update override' : 'Add override'}</span>
                </button>
              </div>
            </form>

            {config.overrides.length > 0 && (
              <ul className="divide-y divide-[#eef0f6] dark:divide-[#232745] border-t border-[#eef0f6] dark:border-[#232745]">
                {config.overrides.map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#131629] dark:text-[#eef0fa]">
                        Day {o.dayOrder} — {DAY_NAMES[o.dayOrder - 1]} Timetable
                      </p>
                      <p className="text-[11px] text-[#585e7a] dark:text-[#9ba1bf] truncate">
                        <span className="font-mono">{o.date}</span> · {o.reason}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleStartEditOvr(o)}
                        aria-label={`Edit override ${o.date}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e4e7f0] dark:border-[#2a2f52] text-[#585e7a] dark:text-[#9ba1bf]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteOvr(o.id, o.date)}
                        aria-label={`Delete override ${o.date}`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#e4e7f0] dark:border-[#2a2f52] text-[#c92a2a] dark:text-[#ff8787]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
