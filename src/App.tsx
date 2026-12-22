import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  CalendarDays,
  LayoutGrid,
  Moon,
  ShieldCheck,
  Square,
  Sun,
  WifiOff,
  X,
} from 'lucide-react';
import {
  DEFAULT_TIMETABLE_META,
  cloneDefaultSchedule,
  cloneDefaultSubjects,
  formatHourWithPeriod,
  getAppTitle,
  getSessionTitle,
  getWeekdayIndex,
  sortScheduleDay,
  type ClassSession,
  type SubjectInfo,
  type SubjectKey,
  type TimetableMeta,
} from './data/timetable';
import {
  applyTheme,
  getNotificationPermissionState,
  loadAlertSettings,
  loadCustomNames,
  loadFiredAlerts,
  loadSchedule,
  loadSubjectNotes,
  loadSubjects,
  loadThemePreference,
  loadTimetableMeta,
  requestNotificationPermission,
  saveAlertSettings,
  saveCustomNames,
  saveFiredAlerts,
  saveSchedule,
  saveSubjectNotes,
  saveSubjects,
  saveThemePreference,
  saveTimetableMeta,
  showSystemNotification,
  startActiveAlarm,
  stopActiveAlarm,
  unlockAlertAudio,
  type AlertSettings,
  type ThemePreference,
} from './lib/alerts';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { usePWAInstall } from './hooks/usePWAInstall';
import { PWAInstallButton } from './components/PWAInstallButton';
import { TodayView } from './components/TodayView';
import { WeekView } from './components/WeekView';
import { SubjectsView } from './components/SubjectsView';
import { AlertsView } from './components/AlertsView';
import { AdminView } from './components/AdminView';
import { AdminPinGate } from './components/AdminPinGate';
import { SessionDetailModal } from './components/SessionDetailModal';
import { loadPinConfig, savePinConfig, type StoredPinConfig } from './lib/adminPin';
import {
  isNativeAndroid,
  stopNativeAlarm,
  syncNativeAlarms,
  triggerNativeTestAlarm,
} from './lib/nativeBridge';

type TabId = 'today' | 'week' | 'subjects' | 'alerts' | 'admin';

interface ActiveBanner {
  id: string;
  title: string;
  body: string;
  accentColor: string;
}

const NAV_ITEMS: { id: TabId; label: string; Icon: React.FC<{ className?: string }> }[] = [
  { id: 'today', label: 'Today', Icon: CalendarDays },
  { id: 'week', label: 'Week', Icon: LayoutGrid },
  { id: 'subjects', label: 'Subjects', Icon: BookOpen },
  { id: 'alerts', label: 'Alerts', Icon: Bell },
  { id: 'admin', label: 'Admin', Icon: ShieldCheck },
];

export default function App() {
  const [now, setNow] = useState(() => new Date());
  const todayIndex = getWeekdayIndex(now);
  const [selectedDay, setSelectedDay] = useState(() => (todayIndex >= 0 ? todayIndex : 0));
  const [activeTab, setActiveTab] = useState<TabId>('today');

  const [meta, setMeta] = useState<TimetableMeta>(() => loadTimetableMeta());
  const [subjects, setSubjects] = useState<Record<SubjectKey, SubjectInfo>>(() => loadSubjects());
  const [schedule, setSchedule] = useState<ClassSession[][]>(() => loadSchedule());
  const [settings, setSettings] = useState<AlertSettings>(() => loadAlertSettings());
  const [customNames, setCustomNames] = useState<Partial<Record<SubjectKey, string>>>(() =>
    loadCustomNames()
  );
  const [subjectNotes, setSubjectNotes] = useState<Partial<Record<SubjectKey, string>>>(() =>
    loadSubjectNotes()
  );
  const [theme, setTheme] = useState<ThemePreference>(() => loadThemePreference());
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getNotificationPermissionState());
  const [activeSession, setActiveSession] = useState<ClassSession | null>(null);
  const [banner, setBanner] = useState<ActiveBanner | null>(null);
  const [alarmRemainingSeconds, setAlarmRemainingSeconds] = useState(0);
  const [offlineReady, setOfflineReady] = useState(false);

  const [pinConfig, setPinConfig] = useState<StoredPinConfig | null>(() => loadPinConfig());
  const [adminUnlocked, setAdminUnlocked] = useState(false);

  const navigateTab = useCallback(
    (nextTab: TabId) => {
      if (activeTab === 'admin' && nextTab !== 'admin' && pinConfig?.autoLock) {
        setAdminUnlocked(false);
      }
      setActiveTab(nextTab);
    },
    [activeTab, pinConfig]
  );

  const handleSavePinConfig = (config: StoredPinConfig | null) => {
    setPinConfig(config);
    savePinConfig(config);
    if (!config) {
      setAdminUnlocked(false);
    } else {
      setAdminUnlocked(true);
    }
  };

  const handleResetAllIncludingPin = () => {
    handleResetDefaults();
    setPinConfig(null);
    savePinConfig(null);
    setAdminUnlocked(false);
  };

  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS } = usePWAInstall();

  const firedRef = useRef<{ date: string; keys: Set<string> }>({
    date: now.toDateString(),
    keys: loadFiredAlerts(now.toDateString()),
  });

  useEffect(() => {
    const onOfflineReady = () => setOfflineReady(true);
    window.addEventListener('pwa-offline-ready', onOfflineReady);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (reg?.active) setOfflineReady(true);
        })
        .catch(() => {});
    }
    return () => window.removeEventListener('pwa-offline-ready', onOfflineReady);
  }, []);

  const appTitle = getAppTitle(meta);

  useEffect(() => {
    document.title = appTitle;
  }, [appTitle]);

  useEffect(() => {
    applyTheme(theme);
    saveThemePreference(theme);

    if (theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = () => applyTheme('system');
      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
    }
  }, [theme]);

  // Unlock AudioContext on first user interaction and catch up immediately when tab wakes
  useEffect(() => {
    const onUnlock = () => unlockAlertAudio();
    const onWake = () => {
      if (document.visibilityState === 'visible') {
        setNow(new Date());
      }
    };
    window.addEventListener('pointerdown', onUnlock, { passive: true });
    window.addEventListener('keydown', onUnlock);
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
    const id = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => {
      window.removeEventListener('pointerdown', onUnlock);
      window.removeEventListener('keydown', onUnlock);
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
      window.clearInterval(id);
      stopActiveAlarm();
    };
  }, []);

  const handleStopAlert = useCallback(() => {
    stopActiveAlarm();
    stopNativeAlarm();
    setAlarmRemainingSeconds(0);
    setBanner(null);
  }, []);

  // Automatically sync timetable alarms with Android AlarmManager when running inside the APK
  useEffect(() => {
    if (!isNativeAndroid()) return;
    syncNativeAlarms(schedule, subjects, settings, customNames);
  }, [schedule, subjects, settings, customNames]);

  // Keep screen awake when enabled so the OS doesn't sleep and pause scheduled alarms
  useEffect(() => {
    if (!settings.enabled || !settings.wakeLockEnabled) return;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock) return;

    let active = true;
    let sentinel: { release: () => Promise<void> } | null = null;

    const acquire = async () => {
      if (!active || document.visibilityState !== 'visible') return;
      try {
        sentinel = await nav.wakeLock!.request('screen');
      } catch {
        // Wake lock may be denied by battery saver or browser policy
      }
    };

    void acquire();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void acquire();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      if (sentinel) {
        void sentinel.release().catch(() => {});
      }
    };
  }, [settings.enabled, settings.wakeLockEnabled]);

  const triggerAlert = useCallback(
    (title: string, body: string, tag: string, accentColor: string, isStartAlert: boolean) => {
      setBanner({ id: tag, title, body, accentColor });
      if (settings.soundEnabled || settings.vibrationEnabled) {
        startActiveAlarm({
          soundEnabled: settings.soundEnabled,
          vibrationEnabled: settings.vibrationEnabled,
          durationSeconds: Math.max(60, settings.alertDurationSeconds || 60),
          alarmTone: settings.alarmTone ?? 'loud',
          isStartAlert,
          onTick: (remaining) => setAlarmRemainingSeconds(remaining),
          onFinish: () => setAlarmRemainingSeconds(0),
        });
      } else {
        setAlarmRemainingSeconds(0);
      }
      if (settings.browserNotifications && notificationPermission === 'granted') {
        void showSystemNotification(title, body, tag);
      }
    },
    [
      notificationPermission,
      settings.alarmTone,
      settings.alertDurationSeconds,
      settings.browserNotifications,
      settings.soundEnabled,
      settings.vibrationEnabled,
    ]
  );

  // Automatic alert checker reading live dynamic subjects & schedule
  useEffect(() => {
    if (!settings.enabled) return;
    const dayIdx = getWeekdayIndex(now);
    if (dayIdx < 0) return;

    const dateKey = now.toDateString();
    if (firedRef.current.date !== dateKey) {
      firedRef.current = { date: dateKey, keys: loadFiredAlerts(dateKey) };
    }

    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const sessions = sortScheduleDay(schedule[dayIdx] ?? []);

    for (const session of sessions) {
      const subject = subjects[session.subjectKey];
      if (!subject) continue;
      if (!settings.includeLunch && subject.isBreak) continue;
      if (settings.mutedSubjects.includes(session.subjectKey)) continue;

      const startMin = session.startHour * 60;
      const minsLeft = startMin - currentMinutes;
      const titleName = getSessionTitle(session, subjects, customNames);
      const roomText = session.room ? ` in Room ${session.room}` : '';

      if (minsLeft > 0 && minsLeft <= settings.leadMinutes) {
        const key = `${dateKey}-pre-${session.id}`;
        if (!firedRef.current.keys.has(key)) {
          firedRef.current.keys.add(key);
          saveFiredAlerts(dateKey, firedRef.current.keys);
          triggerAlert(
            `Get ready · ${titleName}`,
            `Starts at ${formatHourWithPeriod(session.startHour, settings.use24h)}${roomText} (${minsLeft} min)`,
            key,
            subject.color,
            false
          );
          break;
        }
      }

      if (settings.alertAtStart && minsLeft === 0) {
        const key = `${dateKey}-start-${session.id}`;
        if (!firedRef.current.keys.has(key)) {
          firedRef.current.keys.add(key);
          saveFiredAlerts(dateKey, firedRef.current.keys);
          triggerAlert(
            `Starting now · ${titleName}`,
            `${formatHourWithPeriod(session.startHour, settings.use24h)}${roomText}`,
            key,
            subject.color,
            true
          );
          break;
        }
      }
    }
  }, [now, settings, subjects, schedule, customNames, triggerAlert]);

  const handleUpdateSettings = (patch: Partial<AlertSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveAlertSettings(next);
      return next;
    });
  };

  const handleToggleMuteSubject = (key: SubjectKey) => {
    setSettings((prev) => {
      const exists = prev.mutedSubjects.includes(key);
      const mutedSubjects = exists
        ? prev.mutedSubjects.filter((k) => k !== key)
        : [...prev.mutedSubjects, key];
      const next = { ...prev, mutedSubjects };
      saveAlertSettings(next);
      return next;
    });
  };

  const handleUpdateCustomName = (key: SubjectKey, name: string) => {
    setCustomNames((prev) => {
      const next = { ...prev };
      if (name) next[key] = name;
      else delete next[key];
      saveCustomNames(next);
      return next;
    });
  };

  const handleUpdateSubjectNote = (key: SubjectKey, note: string) => {
    setSubjectNotes((prev) => {
      const next = { ...prev };
      if (note) next[key] = note;
      else delete next[key];
      saveSubjectNotes(next);
      return next;
    });
  };

  // Admin CRUD handlers
  const handleAddSubject = (info: Omit<SubjectInfo, 'key'>): SubjectKey => {
    const slug = info.code
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '')
      .slice(0, 6) || 'SUB';
    let key = slug;
    let suffix = 2;
    while (subjects[key]) {
      key = `${slug}${suffix++}`;
    }
    const next = { ...subjects, [key]: { ...info, key } };
    setSubjects(next);
    saveSubjects(next);
    return key;
  };

  const handleUpdateSubject = (
    key: SubjectKey,
    patch: Partial<Omit<SubjectInfo, 'key'>>,
    applyRoomToSlots = false
  ) => {
    setSubjects((prev) => {
      const existing = prev[key];
      if (!existing) return prev;
      const next = { ...prev, [key]: { ...existing, ...patch } };
      saveSubjects(next);
      return next;
    });
    if (applyRoomToSlots && patch.defaultRoom !== undefined) {
      const nextRoom = patch.defaultRoom.trim();
      setSchedule((prev) => {
        const next = prev.map((day) =>
          day.map((s) => (s.subjectKey === key ? { ...s, room: nextRoom } : s))
        );
        saveSchedule(next);
        return next;
      });
      setActiveSession((prev) =>
        prev && prev.subjectKey === key ? { ...prev, room: nextRoom } : prev
      );
    }
  };

  const handleDeleteSubject = (key: SubjectKey) => {
    setSubjects((prev) => {
      const next = { ...prev };
      delete next[key];
      saveSubjects(next);
      return next;
    });
    setSchedule((prev) => {
      const next = prev.map((day) => day.filter((s) => s.subjectKey !== key));
      saveSchedule(next);
      return next;
    });
    setSettings((prev) => {
      const mutedSubjects = prev.mutedSubjects.filter((k) => k !== key);
      const next = { ...prev, mutedSubjects };
      saveAlertSettings(next);
      return next;
    });
    setCustomNames((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      saveCustomNames(next);
      return next;
    });
    setSubjectNotes((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      saveSubjectNotes(next);
      return next;
    });
    if (activeSession?.subjectKey === key) {
      setActiveSession(null);
    }
  };

  const handleAddSession = (sess: Omit<ClassSession, 'id'>) => {
    const cleanRoom = sess.room.trim();
    const id = `${sess.dayIndex}-${sess.startHour}-${sess.subjectKey}-${Date.now().toString(36)}`;
    setSchedule((prev) => {
      const next = prev.map((day, idx) =>
        idx === sess.dayIndex ? sortScheduleDay([...day, { ...sess, room: cleanRoom, id }]) : day
      );
      saveSchedule(next);
      return next;
    });
  };

  const handleSaveMeta = (nextMeta: TimetableMeta) => {
    setMeta(nextMeta);
    saveTimetableMeta(nextMeta);
  };

  const handleUpdateSession = (id: string, patch: Partial<Omit<ClassSession, 'id'>>) => {
    setSchedule((prev) => {
      let moved: ClassSession | null = null;
      const without = prev.map((day) => {
        const idx = day.findIndex((s) => s.id === id);
        if (idx === -1) return day;
        const updated = { ...day[idx], ...patch };
        moved = updated;
        return day.filter((s) => s.id !== id);
      });
      if (!moved) return prev;
      const target = moved as ClassSession;
      const next = without.map((day, dIdx) =>
        dIdx === target.dayIndex ? sortScheduleDay([...day, target]) : day
      );
      saveSchedule(next);
      return next;
    });
  };

  const handleDeleteSession = (dayIndex: number, id: string) => {
    setSchedule((prev) => {
      const next = prev.map((day, idx) =>
        idx === dayIndex ? day.filter((s) => s.id !== id) : day
      );
      saveSchedule(next);
      return next;
    });
    if (activeSession?.id === id) {
      setActiveSession(null);
    }
  };

  const handleResetDefaults = () => {
    const defMeta = { ...DEFAULT_TIMETABLE_META };
    const defSubjects = cloneDefaultSubjects();
    const defSchedule = cloneDefaultSchedule();
    setMeta(defMeta);
    saveTimetableMeta(defMeta);
    setSubjects(defSubjects);
    setSchedule(defSchedule);
    saveSubjects(defSubjects);
    saveSchedule(defSchedule);
    setCustomNames({});
    saveCustomNames({});
    setSubjectNotes({});
    saveSubjectNotes({});
    handleUpdateSettings({ mutedSubjects: [] });
    setActiveSession(null);
  };

  const handleRequestPermission = async () => {
    const result = await requestNotificationPermission();
    setNotificationPermission(result);
    if (result === 'granted') {
      handleUpdateSettings({ browserNotifications: true });
    }
  };

  const handleSendTestAlert = () => {
    const sample = schedule[selectedDay]?.[0] ?? schedule.flat()[0];
    const title = sample
      ? `Test alert · ${getSessionTitle(sample, subjects, customNames)}`
      : 'Test alert';
    const body = `Alerts are working. Reminders fire ${settings.leadMinutes} min before class.`;
    const accentColor = sample ? (subjects[sample.subjectKey]?.color ?? '#2f5ee0') : '#2f5ee0';

    if (isNativeAndroid()) {
      triggerNativeTestAlarm(title, body, settings);
      setBanner({ id: `test-${Date.now()}`, title, body, accentColor });
      return;
    }

    triggerAlert(title, body, `test-${Date.now()}`, accentColor, false);
  };

  const handleToggleQuickTheme = () => {
    const isCurrentlyDark = document.documentElement.classList.contains('dark');
    setTheme(isCurrentlyDark ? 'light' : 'dark');
  };

  const showInstallInHeader = !isInstalled && (isInstallable || isIOS);

  return (
    <div className="min-h-screen bg-[#f5f6fa] text-[#131629] dark:bg-[#0f1120] dark:text-[#eef0fa] flex flex-col">
      {/* Top Bar — 3-Zone Contract */}
      <header className="sticky top-0 z-30 border-b border-[#e4e7f0] dark:border-[#232745] bg-[#f5f6fa]/90 dark:bg-[#0f1120]/90 backdrop-blur-md pt-safe">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line wordmark */}
          <button
            type="button"
            onClick={() => navigateTab('today')}
            className="text-lg font-bold tracking-tight text-[#131629] dark:text-[#eef0fa] whitespace-nowrap shrink-0 font-display"
          >
            {appTitle}
          </button>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav
            aria-label="Main navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {NAV_ITEMS.map(({ id, label }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => navigateTab(id)}
                  className={`py-1.5 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                    active
                      ? 'border-[#2f5ee0] text-[#131629] dark:text-[#eef0fa]'
                      : 'border-transparent text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action */}
          <div className="flex items-center shrink-0">
            {showInstallInHeader ? (
              <PWAInstallButton variant="primary" />
            ) : (
              <button
                type="button"
                onClick={handleToggleQuickTheme}
                aria-label="Toggle light or dark theme"
                className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#e4e7f0] dark:border-[#2a2f52] bg-white dark:bg-[#171a2f] text-[#131629] dark:text-[#eef0fa] hover:bg-[#eef0f8] dark:hover:bg-[#232745] transition-colors shrink-0"
              >
                <Sun className="h-4 w-4 hidden dark:block" />
                <Moon className="h-4 w-4 block dark:hidden" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Live Alert Toast Banner */}
      {banner && (
        <div
          role="alert"
          aria-live="assertive"
          className="fixed top-16 right-4 left-4 sm:left-auto sm:w-96 z-50 rounded-2xl border border-[#e4c462] dark:border-[#78611a] bg-[#fff6d6] dark:bg-[#3a2f10] p-4 shadow-lg"
        >
          <div className="flex items-start gap-3">
            <span
              className="mt-1.5 h-2.5 w-2.5 rounded-full shrink-0"
              style={{ backgroundColor: banner.accentColor }}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#131629] dark:text-[#fff6d6]">
                {banner.title}
              </p>
              <p className="mt-0.5 text-xs text-[#4a3e13] dark:text-[#f0dca0] tabular-nums">
                {banner.body}
              </p>
              {alarmRemainingSeconds > 0 && (
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono font-medium tabular-nums text-[#705300] dark:text-[#ffe082]">
                    Alarm active · {alarmRemainingSeconds}s left
                  </span>
                  <button
                    type="button"
                    onClick={handleStopAlert}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#c92a2a] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#a61e1e] transition-colors min-h-[34px]"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span>Stop</span>
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleStopAlert}
              aria-label="Stop and dismiss alert"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#4a3e13] dark:text-[#f0dca0] hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 md:pb-12">
        {!isOnline && (
          <div className="mb-5 flex items-center gap-2.5 rounded-xl border border-[#e4c462] dark:border-[#78611a] bg-[#fff6d6] dark:bg-[#3a2f10] px-4 py-2.5 text-xs sm:text-sm text-[#5c4807] dark:text-[#ffe082]">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>
              Offline mode — showing your cached {meta.sectionName} schedule. Alerts continue working locally.
            </span>
          </div>
        )}

        {activeTab === 'today' && (
          <TodayView
            now={now}
            todayIndex={todayIndex}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
            meta={meta}
            subjects={subjects}
            schedule={schedule}
            settings={settings}
            customNames={customNames}
            onOpenSession={setActiveSession}
            onNavigateAlerts={() => navigateTab('alerts')}
            onNavigateAdmin={() => navigateTab('admin')}
          />
        )}

        {activeTab === 'week' && (
          <WeekView
            now={now}
            todayIndex={todayIndex}
            meta={meta}
            subjects={subjects}
            schedule={schedule}
            use24h={settings.use24h}
            customNames={customNames}
            onOpenSession={setActiveSession}
          />
        )}

        {activeTab === 'subjects' && (
          <SubjectsView
            meta={meta}
            subjects={subjects}
            schedule={schedule}
            settings={settings}
            customNames={customNames}
            subjectNotes={subjectNotes}
            onUpdateCustomName={handleUpdateCustomName}
            onUpdateSubjectNote={handleUpdateSubjectNote}
            onToggleMuteSubject={handleToggleMuteSubject}
            onNavigateAdmin={() => navigateTab('admin')}
          />
        )}

        {activeTab === 'alerts' && (
          <AlertsView
            now={now}
            todayIndex={todayIndex}
            meta={meta}
            subjects={subjects}
            schedule={schedule}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            notificationPermission={notificationPermission}
            onRequestPermission={() => void handleRequestPermission()}
            onSendTestAlert={handleSendTestAlert}
            alarmRemainingSeconds={alarmRemainingSeconds}
            onStopAlert={handleStopAlert}
            theme={theme}
            onChangeTheme={setTheme}
            isOnline={isOnline}
            offlineReady={offlineReady}
            customNames={customNames}
          />
        )}

        {activeTab === 'admin' &&
          (pinConfig && !adminUnlocked ? (
            <AdminPinGate
              pinConfig={pinConfig}
              onUnlock={() => setAdminUnlocked(true)}
              onResetAllData={handleResetAllIncludingPin}
            />
          ) : (
            <AdminView
              meta={meta}
              onSaveMeta={handleSaveMeta}
              subjects={subjects}
              schedule={schedule}
              use24h={settings.use24h}
              pinConfig={pinConfig}
              onSavePinConfig={handleSavePinConfig}
              onLockNow={() => setAdminUnlocked(false)}
              onAddSubject={handleAddSubject}
              onUpdateSubject={handleUpdateSubject}
              onDeleteSubject={handleDeleteSubject}
              onAddSession={handleAddSession}
              onUpdateSession={handleUpdateSession}
              onDeleteSession={handleDeleteSession}
              onResetDefaults={handleResetDefaults}
            />
          ))}
      </main>

      {/* Quiet Desktop Footer */}
      <footer className="hidden md:block border-t border-[#e4e7f0] dark:border-[#232745]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex items-center justify-between text-xs text-[#585e7a] dark:text-[#9ba1bf]">
          <span>
            {meta.appName?.trim()
              ? appTitle
              : [meta.sectionName, meta.yearLabel.trim(), 'Timetable'].filter(Boolean).join(' ')}
          </span>
          <span>
            {offlineReady ? 'Cached for offline use' : 'Works locally in your browser'} · Default
            reminder {settings.leadMinutes} min before class
          </span>
        </div>
      </footer>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 md:hidden border-t border-[#e4e7f0] dark:border-[#232745] bg-white/95 dark:bg-[#14172b]/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-5 h-14">
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => navigateTab(id)}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
                  active
                    ? 'text-[#2f5ee0] dark:text-[#89abff]'
                    : 'text-[#585e7a] dark:text-[#9ba1bf]'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-[10px] font-medium whitespace-nowrap">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Session Detail Modal / Mobile Bottom Sheet */}
      {activeSession && (
        <SessionDetailModal
          session={activeSession}
          subjects={subjects}
          settings={settings}
          customNames={customNames}
          subjectNotes={subjectNotes}
          onUpdateSubjectNote={handleUpdateSubjectNote}
          onToggleMuteSubject={handleToggleMuteSubject}
          onClose={() => setActiveSession(null)}
        />
      )}
    </div>
  );
}
