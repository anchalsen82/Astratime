import React, { useEffect, useState } from 'react';
import { CURRENT_VERSION_NAME } from '../lib/webAppUpdate';
import { Bell, Calendar, Check, Copy, Download, Monitor, Moon, ShieldCheck, Square, Sun, Volume2, Wifi, WifiOff } from 'lucide-react';
import {
  DAY_NAMES,
  DAY_SHORT,
  formatHourWithPeriod,
  formatMinutesAsClock,
  generateICS,
  getSessionTitle,
  isDayWorking,
  sortScheduleDay,
  type ClassSession,
  type SubjectInfo,
  type SubjectKey,
  type TimetableMeta,
  type WorkingDaysConfig,
} from '../data/timetable';
import {
  isVibrationSupported,
  isWakeLockSupported,
  type AlarmTone,
  type AlertSettings,
  type ThemePreference,
} from '../lib/alerts';
import {
  getNativeAlarmStatus,
  isNativeAndroid,
  requestNativeBatteryExemption,
  requestNativeExactAlarmPermission,
  requestNativeNotificationPermission,
  type NativeAlarmStatus,
} from '../lib/nativeBridge';
import { PWAInstallButton } from './PWAInstallButton';
import { toLocalDateKey, type SavedAcademicCalendar } from '../lib/academicCalendar';
import {
  DEFAULT_DAY_ORDER_CONFIG,
  findNextWorkingDayResolution,
  resolveDayOrderForDate,
  type DayOrderConfig,
} from '../lib/dayOrder';

interface AlertsViewProps {
  now: Date;
  todayIndex: number;
  meta: TimetableMeta;
  subjects: Record<SubjectKey, SubjectInfo>;
  schedule: ClassSession[][];
  workingDays: WorkingDaysConfig;
  dayOrderConfig?: DayOrderConfig;
  settings: AlertSettings;
  onUpdateSettings: (next: Partial<AlertSettings>) => void;
  notificationPermission: NotificationPermission | 'unsupported';
  onRequestPermission: () => void;
  onSendTestAlert: () => void;
  alarmRemainingSeconds: number;
  onStopAlert: () => void;
  theme: ThemePreference;
  onChangeTheme: (theme: ThemePreference) => void;
  isOnline: boolean;
  offlineReady: boolean;
  customNames: Partial<Record<SubjectKey, string>>;
  academicCalendars: SavedAcademicCalendar[];
}

const LEAD_OPTIONS = [5, 10, 15, 20, 30];
const DURATION_OPTIONS = [
  { seconds: 60, label: '1 min' },
  { seconds: 120, label: '2 min' },
  { seconds: 180, label: '3 min' },
  { seconds: 300, label: '5 min' },
];

export const AlertsView: React.FC<AlertsViewProps> = ({
  now,
  todayIndex,
  meta,
  subjects,
  schedule,
  workingDays,
  dayOrderConfig = DEFAULT_DAY_ORDER_CONFIG,
  settings,
  onUpdateSettings,
  notificationPermission,
  onRequestPermission,
  onSendTestAlert,
  alarmRemainingSeconds,
  onStopAlert,
  theme,
  onChangeTheme,
  isOnline,
  offlineReady,
  customNames,
}) => {
  const nativeAndroid = isNativeAndroid();
  const vibrationSupported = nativeAndroid || isVibrationSupported();
  const wakeLockSupported = isWakeLockSupported();
  const [nativeStatus, setNativeStatus] = useState<NativeAlarmStatus | null>(() =>
    getNativeAlarmStatus()
  );

  useEffect(() => {
    if (!nativeAndroid) return;
    const refresh = () => setNativeStatus(getNativeAlarmStatus());
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [nativeAndroid]);

  const dayOrderEnabled = dayOrderConfig.enabled;
  const todayDateKey = toLocalDateKey(now);
  const todayDayOrder = dayOrderEnabled
    ? resolveDayOrderForDate(dayOrderConfig, todayDateKey)
    : null;
  const nextWorkingDayOrder =
    dayOrderEnabled && (!todayDayOrder?.isWorkingDay || todayDayOrder.timetableDayIndex === null)
      ? findNextWorkingDayResolution(dayOrderConfig, todayDateKey)
      : null;

  const todayIsWorking = dayOrderEnabled
    ? Boolean(todayDayOrder?.isWorkingDay && todayDayOrder.timetableDayIndex !== null)
    : isDayWorking(todayIndex, workingDays);

  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  const targetDayIndex = dayOrderEnabled
    ? (todayDayOrder?.timetableDayIndex ?? nextWorkingDayOrder?.resolution.timetableDayIndex ?? 0)
    : todayIsWorking
      ? todayIndex
      : 0;

  const alertPlanHeading = dayOrderEnabled
    ? todayIsWorking && todayDayOrder?.dayOrder
      ? `Today's alert plan (Day ${todayDayOrder.dayOrder} · ${todayDayOrder.timetableDayName} TT)`
      : nextWorkingDayOrder?.resolution.dayOrder
        ? `Next working day plan (Day ${nextWorkingDayOrder.resolution.dayOrder} · ${nextWorkingDayOrder.resolution.timetableDayName} TT)`
        : 'Next working day alert plan'
    : todayIsWorking
      ? `Today's alert plan (${DAY_NAMES[todayIndex]})`
      : 'Monday alert plan';

  const targetSessions = sortScheduleDay(schedule[targetDayIndex] ?? []).filter((s) => {
    const sub = subjects[s.subjectKey];
    if (!sub) return false;
    if (!settings.includeLunch && sub.isBreak) return false;
    if (settings.mutedSubjects.includes(s.subjectKey)) return false;
    return true;
  });

  const safeSlug =
    meta.sectionName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'section';
  const icsFilename = `${safeSlug}-timetable.ics`;

  const [copiedAlarms, setCopiedAlarms] = useState(false);

  const handleDownloadICS = () => {
    const ics = generateICS(schedule, subjects, settings.leadMinutes, customNames, meta, {
      alertAtStart: settings.alertAtStart,
      includeLunch: settings.includeLunch,
      mutedSubjects: settings.mutedSubjects,
      workingDays,
    });
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = icsFilename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCopyClockAlarms = async () => {
    const lines: string[] = [
      `${meta.sectionName} Alarm Times (${settings.leadMinutes} min before class)`,
    ];
    for (let d = 0; d < 7; d++) {
      if (!isDayWorking(d, workingDays)) continue;
      const daySessions = sortScheduleDay(schedule[d] ?? []).filter((s) => {
        const sub = subjects[s.subjectKey];
        if (!sub) return false;
        if (!settings.includeLunch && sub.isBreak) return false;
        if (settings.mutedSubjects.includes(s.subjectKey)) return false;
        return true;
      });
      if (daySessions.length === 0) continue;
      lines.push('');
      lines.push(DAY_SHORT[d]);
      for (const s of daySessions) {
        const title = getSessionTitle(s, subjects, customNames);
        const alarmMin = s.startHour * 60 - settings.leadMinutes;
        const room = s.room ? ` · Room ${s.room}` : '';
        lines.push(`• ${formatMinutesAsClock(alarmMin, settings.use24h)} — ${title}${room}`);
      }
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedAlarms(true);
      window.setTimeout(() => setCopiedAlarms(false), 2500);
    } catch {
      // Clipboard may be unavailable inside restricted iframes
    }
  };

  const ToggleRow: React.FC<{
    label: string;
    description: string;
    checked: boolean;
    onChange: (val: boolean) => void;
    disabled?: boolean;
  }> = ({ label, description, checked, onChange, disabled }) => (
    <div className="flex items-center justify-between gap-4 py-3.5">
      <div className="min-w-0">
        <p className={`text-sm font-medium ${disabled ? 'opacity-50' : 'text-[#131629] dark:text-[#eef0fa]'}`}>
          {label}
        </p>
        <p className="text-xs text-[#585e7a] dark:text-[#9ba1bf] mt-0.5">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f5ee0] disabled:opacity-40 ${
          checked ? 'bg-[#2f5ee0]' : 'bg-[#d0d5e4] dark:bg-[#313659]'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#131629] dark:text-[#eef0fa]">
          Alerts & offline
        </h1>
        <p className="mt-1 text-sm text-[#585e7a] dark:text-[#9ba1bf]">
          Configure class reminders, sound, vibration, and offline access for {meta.sectionName}.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Alert Settings */}
        <div className="lg:col-span-7 space-y-6">
          <section className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#eef0f6] dark:border-[#232745]">
              <h2 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
                Reminder timing
              </h2>
              <div className="flex items-center gap-2">
                {alarmRemainingSeconds > 0 && (
                  <button
                    type="button"
                    onClick={onStopAlert}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#c92a2a] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#a61e1e] transition-colors min-h-[38px] tabular-nums"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span>Stop ({alarmRemainingSeconds}s)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSendTestAlert}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-[#f8f9fd] dark:bg-[#1f2340] px-3.5 py-2 text-xs font-medium text-[#131629] dark:text-[#eef0fa] hover:bg-[#eef0f8] dark:hover:bg-[#272c4d] transition-colors min-h-[38px]"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>Test alert</span>
                </button>
              </div>
            </div>

            <div className="divide-y divide-[#eef0f6] dark:divide-[#232745]">
              <ToggleRow
                label="Enable class alerts"
                description={`Trigger reminders automatically based on your weekly ${meta.sectionName} schedule.`}
                checked={settings.enabled}
                onChange={(enabled) => onUpdateSettings({ enabled })}
              />

              <div className="py-4">
                <p className="text-sm font-medium text-[#131629] dark:text-[#eef0fa]">
                  Remind me before class
                </p>
                <p className="text-xs text-[#585e7a] dark:text-[#9ba1bf] mt-0.5 mb-3">
                  Default is 15 minutes before start, matching the original timetable file.
                </p>
                <div className="flex flex-wrap gap-2">
                  {LEAD_OPTIONS.map((min) => {
                    const active = settings.leadMinutes === min;
                    return (
                      <button
                        key={min}
                        type="button"
                        disabled={!settings.enabled}
                        onClick={() => onUpdateSettings({ leadMinutes: min })}
                        className={`rounded-lg px-3.5 py-2 text-sm font-mono tabular-nums transition-colors min-h-[40px] border disabled:opacity-40 ${
                          active
                            ? 'border-[#2f5ee0] bg-[#2f5ee0] text-white'
                            : 'border-[#d6dae8] dark:border-[#313659] text-[#131629] dark:text-[#eef0fa] hover:bg-[#f5f6fa] dark:hover:bg-[#232745]'
                        }`}
                      >
                        {min} min
                      </button>
                    );
                  })}
                </div>
              </div>

              <ToggleRow
                label="Alert when class starts"
                description="Send a quick start reminder right on the hour when a session begins."
                checked={settings.alertAtStart}
                disabled={!settings.enabled}
                onChange={(alertAtStart) => onUpdateSettings({ alertAtStart })}
              />
              <ToggleRow
                label="Include Lunch break"
                description="Notify before your daily Lunch slot alongside classes and labs."
                checked={settings.includeLunch}
                disabled={!settings.enabled}
                onChange={(includeLunch) => onUpdateSettings({ includeLunch })}
              />
              <ToggleRow
                label="Sound alarm"
                description="Play a repeating offline alarm sound using Web Audio."
                checked={settings.soundEnabled}
                disabled={!settings.enabled}
                onChange={(soundEnabled) => onUpdateSettings({ soundEnabled })}
              />

              {settings.soundEnabled && (
                <div className="py-4">
                  <p className="text-sm font-medium text-[#131629] dark:text-[#eef0fa]">
                    Alarm sound style
                  </p>
                  <p className="text-xs text-[#585e7a] dark:text-[#9ba1bf] mt-0.5 mb-3">
                    Choose a sharper repeating alarm beep or a soft chime.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { id: 'loud', label: 'Loud alarm' },
                        { id: 'chime', label: 'Gentle chime' },
                      ] as const satisfies { id: AlarmTone; label: string }[]
                    ).map(({ id, label }) => {
                      const active = (settings.alarmTone ?? 'loud') === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          disabled={!settings.enabled}
                          onClick={() => onUpdateSettings({ alarmTone: id })}
                          className={`rounded-lg px-3.5 py-2 text-sm font-medium transition-colors min-h-[40px] border disabled:opacity-40 ${
                            active
                              ? 'border-[#2f5ee0] bg-[#2f5ee0] text-white'
                              : 'border-[#d6dae8] dark:border-[#313659] text-[#131629] dark:text-[#eef0fa] hover:bg-[#f5f6fa] dark:hover:bg-[#232745]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <ToggleRow
                label="Vibration"
                description={
                  vibrationSupported
                    ? 'Continuously pulses vibration for the full alert duration (minimum 1 minute).'
                    : 'Not supported by this browser (e.g. iOS Safari). Sound alarm and banner still alert you.'
                }
                checked={settings.vibrationEnabled}
                disabled={!settings.enabled}
                onChange={(vibrationEnabled) => onUpdateSettings({ vibrationEnabled })}
              />

              <ToggleRow
                label="Keep screen awake for alarms"
                description={
                  wakeLockSupported
                    ? 'Prevents your phone from locking while KLU Time is open so scheduled alarms fire right on time.'
                    : 'Not supported on this browser.'
                }
                checked={Boolean(settings.wakeLockEnabled)}
                disabled={!settings.enabled || !wakeLockSupported}
                onChange={(wakeLockEnabled) => onUpdateSettings({ wakeLockEnabled })}
              />

              <div className="py-4">
                <p className="text-sm font-medium text-[#131629] dark:text-[#eef0fa]">
                  Alert & vibration duration
                </p>
                <p className="text-xs text-[#585e7a] dark:text-[#9ba1bf] mt-0.5 mb-3">
                  Repeats vibration and sound until this duration finishes or you tap Stop (minimum 1 minute).
                </p>
                <div className="flex flex-wrap gap-2">
                  {DURATION_OPTIONS.map(({ seconds, label }) => {
                    const active = Math.max(60, settings.alertDurationSeconds) === seconds;
                    return (
                      <button
                        key={seconds}
                        type="button"
                        disabled={!settings.enabled}
                        onClick={() => onUpdateSettings({ alertDurationSeconds: seconds })}
                        className={`rounded-lg px-3.5 py-2 text-sm font-mono tabular-nums transition-colors min-h-[40px] border disabled:opacity-40 ${
                          active
                            ? 'border-[#2f5ee0] bg-[#2f5ee0] text-white'
                            : 'border-[#d6dae8] dark:border-[#313659] text-[#131629] dark:text-[#eef0fa] hover:bg-[#f5f6fa] dark:hover:bg-[#232745]'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Browser Notification Permission */}
          <section className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
                  System notifications
                </h2>
                <p className="mt-1 text-sm text-[#585e7a] dark:text-[#9ba1bf]">
                  {notificationPermission === 'granted'
                    ? 'Allowed — alerts can appear as system notifications while the app is open or installed.'
                    : notificationPermission === 'denied'
                      ? 'Blocked in browser settings. In-app banners, sound, and vibration still work.'
                      : notificationPermission === 'unsupported'
                        ? 'Not supported on this browser. In-app alerts and sound still work.'
                        : 'Allow notifications so reminders show even when switching tabs.'}
                </p>
              </div>
              {notificationPermission === 'default' && (
                <button
                  type="button"
                  onClick={onRequestPermission}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#2f5ee0] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#244ec4] transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
                >
                  <Bell className="h-4 w-4" />
                  <span>Allow notifications</span>
                </button>
              )}
              {notificationPermission === 'granted' && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.browserNotifications}
                  onClick={() =>
                    onUpdateSettings({ browserNotifications: !settings.browserNotifications })
                  }
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                    settings.browserNotifications ? 'bg-[#2f5ee0]' : 'bg-[#d0d5e4] dark:bg-[#313659]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                      settings.browserNotifications ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              )}
            </div>
          </section>

          {/* Appearance & Clock */}
          <section className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
                Appearance & clock
              </h2>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'system', label: 'System', Icon: Monitor },
                    { id: 'light', label: 'Light', Icon: Sun },
                    { id: 'dark', label: 'Dark', Icon: Moon },
                  ] as const
                ).map(({ id, label, Icon }) => {
                  const active = theme === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onChangeTheme(id)}
                      className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors min-h-[44px] ${
                        active
                          ? 'border-[#2f5ee0] bg-[#f0f4ff] dark:bg-[#1e284d] text-[#2f5ee0] dark:text-[#89abff]'
                          : 'border-[#d6dae8] dark:border-[#313659] text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa]'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-[#eef0f6] dark:border-[#232745] pt-2">
              <ToggleRow
                label="24-hour time format"
                description="Show 14:00 instead of 2:00 PM across schedules and alerts."
                checked={settings.use24h}
                onChange={(use24h) => onUpdateSettings({ use24h })}
              />
            </div>
          </section>
        </div>

        {/* Right column: Offline, Install, ICS Export, Alert Timeline */}
        <div className="lg:col-span-5 space-y-6">
          <section className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5 space-y-4">
            <div className="flex items-start gap-3">
              {isOnline ? (
                <Wifi className="h-5 w-5 text-[#3a9d50] shrink-0 mt-0.5" />
              ) : (
                <WifiOff className="h-5 w-5 text-[#d97706] shrink-0 mt-0.5" />
              )}
              <div>
                <h2 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
                  {isOnline ? 'Ready for offline use' : 'Currently offline'}
                </h2>
                <p className="mt-1 text-sm text-[#585e7a] dark:text-[#9ba1bf]">
                  {offlineReady
                    ? 'The timetable, scripts, and alert audio are cached locally on this device.'
                    : 'All timetable data runs directly in your browser with no server required.'}
                </p>
              </div>
            </div>

            <div className="pt-2 border-t border-[#eef0f6] dark:border-[#232745] flex flex-col gap-3">
              <PWAInstallButton variant="panel" />
            </div>
          </section>

          {nativeAndroid && nativeStatus ? (
            <section className="rounded-2xl border border-[#c7d7fe] dark:border-[#2a3b7a] bg-[#f4f7ff] dark:bg-[#141c38] p-5 space-y-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="h-5 w-5 text-[#2f5ee0] dark:text-[#89abff] shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
                    Native Android background alarms
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#585e7a] dark:text-[#9ba1bf]">
                    Alarms are scheduled with Android AlarmManager so they ring and vibrate continuously even when KLU Time is closed or your phone is locked.
                  </p>
                </div>
              </div>
              <div className="space-y-2.5 pt-2 border-t border-[#d9e3ff] dark:border-[#233163]">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-[#131629] dark:text-[#eef0fa]">
                    Exact alarms permission
                  </span>
                  {nativeStatus.exactAlarmAllowed ? (
                    <span className="text-xs font-medium text-[#2f8545] dark:text-[#6fd38a]">Allowed</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => requestNativeExactAlarmPermission()}
                      className="rounded-lg bg-[#2f5ee0] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#244ec4] transition-colors min-h-[34px]"
                    >
                      Allow
                    </button>
                  )}
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-[#131629] dark:text-[#eef0fa]">
                    Notifications permission
                  </span>
                  {nativeStatus.notificationsAllowed ? (
                    <span className="text-xs font-medium text-[#2f8545] dark:text-[#6fd38a]">Allowed</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => requestNativeNotificationPermission()}
                      className="rounded-lg bg-[#2f5ee0] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#244ec4] transition-colors min-h-[34px]"
                    >
                      Allow
                    </button>
                  )}
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-[#131629] dark:text-[#eef0fa]">
                    Battery unrestricted
                  </span>
                  {nativeStatus.batteryOptimizationIgnored ? (
                    <span className="text-xs font-medium text-[#2f8545] dark:text-[#6fd38a]">Enabled</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => requestNativeBatteryExemption()}
                      className="rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#1f2340] px-3 py-1.5 text-xs font-medium text-[#131629] dark:text-[#eef0fa] hover:bg-[#f5f6fa] dark:hover:bg-[#272c4d] transition-colors min-h-[34px]"
                    >
                      Disable limits
                    </button>
                  )}
                </div>
              </div>
            </section>
          ) : (
            <section className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5">
              <div className="flex items-start gap-3">
                <Calendar className="h-5 w-5 text-[#2f5ee0] dark:text-[#89abff] shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
                    Alarms when app is closed
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#585e7a] dark:text-[#9ba1bf]">
                    Android and iOS stop web apps from running continuous vibration after you close or swipe them away. For full nonstop vibration with the app closed, import the calendar file, copy these times into your Clock app, or build the included native Android APK project.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadICS}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#1f2340] px-4 py-2.5 text-sm font-medium text-[#131629] dark:text-[#eef0fa] hover:bg-[#f5f6fa] dark:hover:bg-[#272c4d] transition-colors min-h-[44px]"
                    >
                      <Download className="h-4 w-4" />
                      <span>Download {icsFilename}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyClockAlarms()}
                      className="inline-flex items-center gap-2 rounded-lg border border-[#d6dae8] dark:border-[#313659] bg-white dark:bg-[#1f2340] px-4 py-2.5 text-sm font-medium text-[#131629] dark:text-[#eef0fa] hover:bg-[#f5f6fa] dark:hover:bg-[#272c4d] transition-colors min-h-[44px]"
                    >
                      {copiedAlarms ? <Check className="h-4 w-4 text-[#3a9d50]" /> : <Copy className="h-4 w-4" />}
                      <span>{copiedAlarms ? 'Copied!' : 'Copy Clock times'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-5">
            <h2 className="text-base font-semibold text-[#131629] dark:text-[#eef0fa]">
              {alertPlanHeading}
            </h2>
            <p className="mt-1 text-xs text-[#585e7a] dark:text-[#9ba1bf]">
              Reminders scheduled {settings.leadMinutes} min before each active session.
            </p>
            <ul className="mt-3 divide-y divide-[#eef0f6] dark:divide-[#232745]">
                {targetSessions.map((session) => {
                  const triggerMin = session.startHour * 60 - settings.leadMinutes;
                  const passed = todayIsWorking && currentMinutes >= session.startHour * 60;
                  return (
                    <li
                      key={session.id}
                      className={`flex items-center justify-between gap-3 py-2.5 text-sm ${
                        passed ? 'opacity-50' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <span className="block truncate font-medium text-[#131629] dark:text-[#eef0fa]">
                          {getSessionTitle(session, subjects, customNames)}
                        </span>
                        <span className="text-xs text-[#585e7a] dark:text-[#9ba1bf] tabular-nums">
                          Class {formatHourWithPeriod(session.startHour, settings.use24h)}
                          {session.room ? ` · Room ${session.room}` : ''}
                        </span>
                      </div>
                      <span className="font-mono text-xs tabular-nums text-[#2f5ee0] dark:text-[#89abff] shrink-0">
                        {formatMinutesAsClock(triggerMin, settings.use24h)}
                      </span>
                    </li>
                  );
                })}
              </ul>
          </section>

          <p className="text-center text-xs font-mono tabular-nums text-[#585e7a] dark:text-[#9ba1bf] pt-1">
            KLU Time v{CURRENT_VERSION_NAME}
          </p>
        </div>
      </div>
    </div>
  );
};
