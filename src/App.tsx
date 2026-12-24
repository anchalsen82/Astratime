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
  DEFAULT_WORKING_DAYS,
  SATURDAY_DAY_INDEX,
  SUNDAY_DAY_INDEX,
  cloneDefaultSchedule,
  cloneDefaultSubjects,
  formatHourWithPeriod,
  getAppTitle,
  getSessionTitle,
  getWeekdayIndex,
  isDayWorking,
  isValidClassSession,
  normalizeSchedule,
  sortScheduleDay,
  type ClassSession,
  type SubjectInfo,
  type SubjectKey,
  type TimetableMeta,
  type WorkingDaysConfig,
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
  loadWorkingDays,
  requestNotificationPermission,
  saveAlertSettings,
  saveCustomNames,
  saveFiredAlerts,
  saveSchedule,
  saveSubjectNotes,
  saveSubjects,
  saveThemePreference,
  saveTimetableMeta,
  saveWorkingDays,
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
import { SplashScreen } from './components/SplashScreen';
import { UpdateCompleteScreen } from './components/UpdateCompleteScreen';
import { WebUpdateModal } from './components/WebUpdateModal';
import { loadPinConfig, savePinConfig, type StoredPinConfig } from './lib/adminPin';
import {
  stopNativeAlarm,
  syncNativeAlarms,
  triggerNativeTestAlarm,
} from './lib/nativeBridge';
import { useMandatoryUpdate } from './hooks/useMandatoryUpdate';
import type { User } from 'firebase/auth';
import {
  getEventsForDate,
  loadAcademicCalendars,
  mergeAcademicCalendar,
  saveAcademicCalendars,
  toLocalDateKey,
  type SavedAcademicCalendar,
} from './lib/academicCalendar';
import {
  loadDayOrderConfig,
  resolveDayOrderForDate,
  saveDayOrderConfigLocal,
  syncDayOrderHolidaysWithCalendars,
  type DayOrderConfig,
} from './lib/dayOrder';
import { isNativeAndroid } from './lib/nativeBridge';
import {
  checkIsCloudAdmin,
  reconnectFirestoreNetwork,
  saveDayOrderConfigToCloud,
  signInWithGoogle,
  signOutAdmin,
  subscribeAuthState,
  subscribeDayOrderConfig,
} from './lib/firebase';
import {
  loadAllOfflineRecords,
  saveAllOfflineRecords,
} from './lib/offlineDb';
import {
  enqueueDayOrderSync,
  flushDayOrderSyncQueue,
  getPendingDayOrderSync,
  hasPendingDayOrderSync,
  hydrateSyncQueueFromIdb,
  markDayOrderSyncCompleted,
} from './lib/offlineSyncQueue';
import { CURRENT_VERSION_NAME } from './lib/webAppUpdate';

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
  const [selectedDay, setSelectedDay] = useState(() => todayIndex);
  const [weekOffset, setWeekOffset] = useState(0);
  const [activeTab, setActiveTab] = useState<TabId>('today');

  const [meta, setMeta] = useState<TimetableMeta>(() => loadTimetableMeta());
  const [subjects, setSubjects] = useState<Record<SubjectKey, SubjectInfo>>(() => loadSubjects());
  const [schedule, setSchedule] = useState<ClassSession[][]>(() => loadSchedule());
  const [workingDays, setWorkingDays] = useState<WorkingDaysConfig>(() => loadWorkingDays());
  const [academicCalendars, setAcademicCalendars] = useState<SavedAcademicCalendar[]>(() =>
    loadAcademicCalendars()
  );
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
  const [activeSessionDate, setActiveSessionDate] = useState<Date | null>(null);
  const [activeSessionDayOrderLabel, setActiveSessionDayOrderLabel] = useState<string | undefined>(
    undefined
  );
  const [banner, setBanner] = useState<ActiveBanner | null>(null);
  const [alarmRemainingSeconds, setAlarmRemainingSeconds] = useState(0);
  const [offlineReady, setOfflineReady] = useState(false);

  const [dayOrderConfig, setDayOrderConfig] = useState<DayOrderConfig>(() => {
    const loaded = loadDayOrderConfig();
    const cals = loadAcademicCalendars();
    const synced = syncDayOrderHolidaysWithCalendars(loaded, cals);
    if (synced.changed) {
      saveDayOrderConfigLocal(synced.config);
    }
    return synced.config;
  });
  const academicCalendarsRef = useRef<SavedAcademicCalendar[]>(academicCalendars);
  const dayOrderConfigRef = useRef<DayOrderConfig>(dayOrderConfig);
  useEffect(() => {
    academicCalendarsRef.current = academicCalendars;
  }, [academicCalendars]);
  useEffect(() => {
    dayOrderConfigRef.current = dayOrderConfig;
  }, [dayOrderConfig]);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [isCloudAdmin, setIsCloudAdmin] = useState(false);
  const [cloudSynced, setCloudSynced] = useState(false);
  const [lastCloudUpdateIso, setLastCloudUpdateIso] = useState<string | null>(null);
  const [cloudSaving, setCloudSaving] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const isOnline = useOnlineStatus();
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [showSplash, setShowSplash] = useState(true);
  const handleSplashFinish = useCallback(() => {
    setShowSplash(false);
  }, []);

  const {
    isCheckingBootVersion,
    latestWebManifest,
    isWebUpdating,
    webUpdateProgress,
    webUpdateError,
    shouldShowWebUpdateModal,
    showUpdateComplete,
    isMandatoryUpdateBlocking,
    handleWebUpdateNow,
  } = useMandatoryUpdate({ isCloudAdmin, isOnline });

  const [pinConfig, setPinConfig] = useState<StoredPinConfig | null>(() => loadPinConfig());
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const offlineHydratedRef = useRef(false);
  const idbLoadSucceededRef = useRef(false);
  const latestOfflineStateRef = useRef({
    meta,
    subjects,
    schedule,
    workingDays,
    academicCalendars,
    dayOrderConfig,
    settings,
    customNames,
    subjectNotes,
    theme,
  });

  useEffect(() => {
    latestOfflineStateRef.current = {
      meta,
      subjects,
      schedule,
      workingDays,
      academicCalendars,
      dayOrderConfig,
      settings,
      customNames,
      subjectNotes,
      theme,
    };
  }, [
    meta,
    subjects,
    schedule,
    workingDays,
    academicCalendars,
    dayOrderConfig,
    settings,
    customNames,
    subjectNotes,
    theme,
  ]);

  // Hydrate from IndexedDB on boot (recovers saved data if localStorage was cleared)
  // and immediately seed IndexedDB so offline reopening always has complete local data.
  useEffect(() => {
    let active = true;
    const hasLocalKey = (key: string) => {
      try {
        return localStorage.getItem(key) !== null;
      } catch {
        return false;
      }
    };

    void loadAllOfflineRecords()
      .then((stored) => {
        if (!active) return;

        if (!hasLocalKey('24s20-meta') && stored.meta) {
          setMeta(stored.meta);
          saveTimetableMeta(stored.meta);
        }
        if (
          !hasLocalKey('24s20-subjects') &&
          stored.subjects &&
          Object.keys(stored.subjects).length > 0
        ) {
          setSubjects(stored.subjects);
          saveSubjects(stored.subjects);
        }
        if (
          !hasLocalKey('24s20-schedule') &&
          Array.isArray(stored.schedule) &&
          stored.schedule.length > 0
        ) {
          const normalized = normalizeSchedule(stored.schedule);
          setSchedule(normalized);
          saveSchedule(normalized);
        }
        if (!hasLocalKey('24s20-working-days') && stored.workingDays) {
          setWorkingDays(stored.workingDays);
          saveWorkingDays(stored.workingDays);
        }
        if (
          !hasLocalKey('24s20-academic-calendars') &&
          Array.isArray(stored.academicCalendars)
        ) {
          academicCalendarsRef.current = stored.academicCalendars;
          setAcademicCalendars(stored.academicCalendars);
          saveAcademicCalendars(stored.academicCalendars);
        }
        if (!hasLocalKey('24s20-day-order-config') && stored.dayOrderConfig) {
          dayOrderConfigRef.current = stored.dayOrderConfig;
          setDayOrderConfig(stored.dayOrderConfig);
          saveDayOrderConfigLocal(stored.dayOrderConfig);
        }
        if (!hasLocalKey('24s20-alert-settings') && stored.alertSettings) {
          setSettings(stored.alertSettings);
          saveAlertSettings(stored.alertSettings);
        }
        if (
          !hasLocalKey('24s20-custom-names') &&
          stored.customNames &&
          Object.keys(stored.customNames).length > 0
        ) {
          setCustomNames(stored.customNames);
          saveCustomNames(stored.customNames);
        }
        if (
          !hasLocalKey('24s20-subject-notes') &&
          stored.subjectNotes &&
          Object.keys(stored.subjectNotes).length > 0
        ) {
          setSubjectNotes(stored.subjectNotes);
          saveSubjectNotes(stored.subjectNotes);
        }
        if (!hasLocalKey('24s20-theme') && stored.theme) {
          setTheme(stored.theme);
          saveThemePreference(stored.theme);
        }
        void hydrateSyncQueueFromIdb();
        idbLoadSucceededRef.current = true;
        offlineHydratedRef.current = true;
        const curr = latestOfflineStateRef.current;
        void saveAllOfflineRecords({
          meta: curr.meta,
          subjects: curr.subjects,
          schedule: curr.schedule,
          workingDays: curr.workingDays,
          academicCalendars: curr.academicCalendars,
          dayOrderConfig: curr.dayOrderConfig,
          alertSettings: curr.settings,
          customNames: curr.customNames,
          subjectNotes: curr.subjectNotes,
          theme: curr.theme,
          lastSyncedAt: stored.lastSyncedAt || new Date().toISOString(),
        });
      })
      .catch(() => {
        // Never overwrite valid existing IndexedDB data when a read fails transiently.
        idbLoadSucceededRef.current = false;
        offlineHydratedRef.current = true;
      });

    return () => {
      active = false;
    };
  }, []);

  // Debounce mirroring all timetable, subject, Day Order, holiday, and setting changes
  // into IndexedDB, with an immediate flush on pagehide/background for zero data loss.
  useEffect(() => {
    if (!offlineHydratedRef.current || !idbLoadSucceededRef.current) return;

    const persistSnapshot = () => {
      const curr = latestOfflineStateRef.current;
      void saveAllOfflineRecords({
        meta: curr.meta,
        subjects: curr.subjects,
        schedule: curr.schedule,
        workingDays: curr.workingDays,
        academicCalendars: curr.academicCalendars,
        dayOrderConfig: curr.dayOrderConfig,
        alertSettings: curr.settings,
        customNames: curr.customNames,
        subjectNotes: curr.subjectNotes,
        theme: curr.theme,
        lastSyncedAt: lastCloudUpdateIso || new Date().toISOString(),
      });
    };

    const timer = window.setTimeout(persistSnapshot, 250);
    const onHide = () => {
      window.clearTimeout(timer);
      persistSnapshot();
    };
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') {
        onHide();
      }
    };

    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }, [
    meta,
    subjects,
    schedule,
    workingDays,
    academicCalendars,
    dayOrderConfig,
    settings,
    customNames,
    subjectNotes,
    theme,
    lastCloudUpdateIso,
  ]);

  // Subscribe to Firebase Auth and check Admin role for shared cloud settings
  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeAuthState((user) => {
      if (!active) return;
      setAuthUser(user);
      setCloudError(null);
      if (!user) {
        setIsCloudAdmin(false);
        return;
      }
      void checkIsCloudAdmin(user)
        .then((adminOk) => {
          if (active) setIsCloudAdmin(adminOk);
        })
        .catch(() => {
          if (active) setIsCloudAdmin(false);
        });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Automatically reconnect cloud sync and flush queued offline edits when internet returns
  useEffect(() => {
    if (!syncNotice) return;
    const t = window.setTimeout(() => setSyncNotice(null), 3200);
    return () => window.clearTimeout(t);
  }, [syncNotice]);

  useEffect(() => {
    if (!isOnline) return;
    let active = true;
    void reconnectFirestoreNetwork();

    const tryFlush = () => {
      if (!active || !isCloudAdmin || !authUser || !hasPendingDayOrderSync()) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      setCloudSaving(true);
      void flushDayOrderSyncQueue(saveDayOrderConfigToCloud)
        .then((res) => {
          if (!active) return;
          if (res.syncedCount > 0) {
            setCloudSynced(true);
            setCloudError(null);
            setLastCloudUpdateIso(new Date().toISOString());
            setSyncNotice('Back online · Changes synced');
          }
        })
        .finally(() => {
          if (active) setCloudSaving(false);
        });
    };

    tryFlush();
    const onVisible = () => {
      if (document.visibilityState === 'visible') tryFlush();
    };
    window.addEventListener('online', tryFlush);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      active = false;
      window.removeEventListener('online', tryFlush);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [authUser, isCloudAdmin, isOnline]);

  // Live-subscribe to shared Continuous Day Order config only when online so offline launches
  // stay instant with zero unnecessary Firebase network traffic.
  useEffect(() => {
    if (!isOnline) return;
    const unsubscribe = subscribeDayOrderConfig(
      (payload) => {
        if (payload) {
          // Never overwrite newer unsynced local Admin changes with stale remote data.
          if (hasPendingDayOrderSync()) {
            return;
          }
          const synced = syncDayOrderHolidaysWithCalendars(
            payload.config,
            academicCalendarsRef.current
          );
          dayOrderConfigRef.current = synced.config;
          setDayOrderConfig(synced.config);
          saveDayOrderConfigLocal(synced.config);
          setLastCloudUpdateIso(payload.updatedAtIso);
          setCloudSynced(true);
        } else {
          setCloudSynced(true);
        }
      },
      (err) => {
        console.warn('Day order sync notice:', err.message);
      }
    );
    return unsubscribe;
  }, [isOnline]);



  // Block browser Back button, Escape key, and scrolling only during mandatory update screen
  useEffect(() => {
    if (isMandatoryUpdateBlocking) {
      document.body.style.overflow = 'hidden';

      const guardState = { ...(window.history.state || {}), kluMandatoryUpdateLock: true };
      if (!window.history.state?.kluMandatoryUpdateLock) {
        window.history.pushState(guardState, '', window.location.href);
      }

      const onPopState = () => {
        window.history.pushState(guardState, '', window.location.href);
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
        }
      };

      window.addEventListener('popstate', onPopState);
      window.addEventListener('keydown', onKeyDown, true);
      return () => {
        document.body.style.overflow = '';
        window.removeEventListener('popstate', onPopState);
        window.removeEventListener('keydown', onKeyDown, true);
      };
    }

    document.body.style.overflow = '';
    return undefined;
  }, [isMandatoryUpdateBlocking]);



  const handleSaveDayOrderConfig = useCallback(
    async (next: DayOrderConfig) => {
      dayOrderConfigRef.current = next;
      setDayOrderConfig(next);
      saveDayOrderConfigLocal(next);
      setCloudError(null);

      if (!isCloudAdmin || !authUser) {
        setCloudError(
          'Saved locally on this device. Sign in with the Admin Google account to publish to all users.'
        );
        return;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        enqueueDayOrderSync(next, 'Saved offline. Will sync automatically when online.');
        setCloudError('Saved offline. Changes will sync automatically when internet returns.');
        return;
      }

      setCloudSaving(true);
      const revBeforeSave = getPendingDayOrderSync()?.revision ?? 0;
      try {
        await saveDayOrderConfigToCloud(next);
        if (revBeforeSave > 0) {
          markDayOrderSyncCompleted(revBeforeSave);
        }
        setCloudSynced(true);
        setLastCloudUpdateIso(new Date().toISOString());
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to save to database.';
        enqueueDayOrderSync(next, msg);
        setCloudError('Saved locally. Will retry syncing automatically when internet returns.');
      } finally {
        setCloudSaving(false);
      }
    },
    [authUser, isCloudAdmin]
  );

  const handleAdminSignIn = useCallback(async () => {
    setCloudError(null);
    try {
      const user = await signInWithGoogle();
      const ok = await checkIsCloudAdmin(user);
      setIsCloudAdmin(ok);
      if (!ok) {
        setCloudError('This Google account does not have Admin permissions to publish shared settings.');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled or failed.';
      setCloudError(msg);
    }
  }, []);

  const handleAdminSignOut = useCallback(async () => {
    await signOutAdmin();
    setIsCloudAdmin(false);
    setCloudError(null);
  }, []);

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
    syncNativeAlarms(
      schedule,
      subjects,
      settings,
      customNames,
      academicCalendars,
      workingDays,
      dayOrderConfig
    );
  }, [schedule, subjects, settings, customNames, academicCalendars, workingDays, dayOrderConfig]);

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

  // Automatic alert checker reading live dynamic subjects, schedule & Continuous Day Order
  useEffect(() => {
    if (!settings.enabled) return;
    const dayIdx = getWeekdayIndex(now);
    let scheduleDayIdx = dayIdx;

    if (dayOrderConfig.enabled) {
      const res = resolveDayOrderForDate(dayOrderConfig, toLocalDateKey(now));
      if (!res.isWorkingDay || res.timetableDayIndex === null) return;
      scheduleDayIdx = res.timetableDayIndex;
    } else if (!isDayWorking(dayIdx, workingDays)) {
      return;
    }

    const dateKey = now.toDateString();
    if (firedRef.current.date !== dateKey) {
      firedRef.current = { date: dateKey, keys: loadFiredAlerts(dateKey) };
    }

    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const sessions = sortScheduleDay(schedule[scheduleDayIdx] ?? []);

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
  }, [
    now,
    settings,
    subjects,
    schedule,
    workingDays,
    dayOrderConfig,
    customNames,
    academicCalendars,
    triggerAlert,
  ]);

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

  const handleUpdateWorkingDays = (patch: Partial<WorkingDaysConfig>) => {
    setWorkingDays((prev) => {
      const next = { ...prev, ...patch };
      saveWorkingDays(next);
      return next;
    });
  };

  const handleAddSession = (sess: Omit<ClassSession, 'id'>) => {
    const cleanRoom = sess.room.trim();
    if (!subjects[sess.subjectKey] || sess.endHour <= sess.startHour) return;
    const targetDay = Math.max(0, Math.min(6, Math.trunc(sess.dayIndex)));
    const id = `${targetDay}-${sess.startHour}-${sess.subjectKey}-${Date.now().toString(36)}`;
    const newSession: ClassSession = {
      ...sess,
      dayIndex: targetDay,
      room: cleanRoom,
      isLab: Boolean(sess.isLab),
      id,
    };
    if (!isValidClassSession(newSession)) return;

    setSchedule((prev) => {
      const normalized = normalizeSchedule(prev);
      const next = normalized.map((day, idx) =>
        idx === targetDay ? sortScheduleDay([...day, newSession]) : day
      );
      saveSchedule(next);
      return next;
    });

    if (targetDay === SATURDAY_DAY_INDEX && !workingDays.saturdayWorking) {
      handleUpdateWorkingDays({ saturdayWorking: true });
    } else if (targetDay === SUNDAY_DAY_INDEX && !workingDays.sundayWorking) {
      handleUpdateWorkingDays({ sundayWorking: true });
    }
  };

  const handleSaveMeta = (nextMeta: TimetableMeta) => {
    setMeta(nextMeta);
    saveTimetableMeta(nextMeta);
  };

  const handleUpdateSession = (id: string, patch: Partial<Omit<ClassSession, 'id'>>) => {
    const existingSession = schedule.flat().find((s) => s.id === id) ?? null;
    if (existingSession) {
      const candidate: ClassSession = {
        ...existingSession,
        ...patch,
        room: (patch.room ?? existingSession.room).trim(),
      };
      if (!subjects[candidate.subjectKey] || !isValidClassSession(candidate)) return;
      if (candidate.dayIndex === SATURDAY_DAY_INDEX && !workingDays.saturdayWorking) {
        handleUpdateWorkingDays({ saturdayWorking: true });
      } else if (candidate.dayIndex === SUNDAY_DAY_INDEX && !workingDays.sundayWorking) {
        handleUpdateWorkingDays({ sundayWorking: true });
      }
    }

    setSchedule((prev) => {
      const normalized = normalizeSchedule(prev);
      let moved: ClassSession | null = null;
      const without = normalized.map((day) => {
        const idx = day.findIndex((s) => s.id === id);
        if (idx === -1) return day;
        const candidate: ClassSession = {
          ...day[idx],
          ...patch,
          room: (patch.room ?? day[idx].room).trim(),
        };
        if (!subjects[candidate.subjectKey] || !isValidClassSession(candidate)) {
          return day;
        }
        moved = candidate;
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
      const normalized = normalizeSchedule(prev);
      const next = normalized.map((day, idx) =>
        idx === dayIndex ? day.filter((s) => s.id !== id) : day
      );
      saveSchedule(next);
      return next;
    });
    if (activeSession?.id === id) {
      setActiveSession(null);
    }
  };

  const syncHolidaysForCalendars = useCallback(
    (nextCalendars: SavedAcademicCalendar[], options?: { removedCalendarId?: string }) => {
      const synced = syncDayOrderHolidaysWithCalendars(
        dayOrderConfigRef.current,
        nextCalendars,
        options
      );
      if (!synced.changed) return synced;
      dayOrderConfigRef.current = synced.config;
      setDayOrderConfig(synced.config);
      saveDayOrderConfigLocal(synced.config);
      if (isCloudAdmin && authUser) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          enqueueDayOrderSync(synced.config, 'Saved offline. Will sync when online.');
          return synced;
        }
        setCloudSaving(true);
        setCloudError(null);
        void saveDayOrderConfigToCloud(synced.config)
          .then(() => {
            setCloudSynced(true);
            setLastCloudUpdateIso(new Date().toISOString());
          })
          .catch((err) => {
            const msg = err instanceof Error ? err.message : 'Failed to sync holidays to database.';
            enqueueDayOrderSync(synced.config, msg);
            setCloudError('Saved locally. Holidays will sync automatically when online.');
          })
          .finally(() => setCloudSaving(false));
      }
      return synced;
    },
    [authUser, isCloudAdmin]
  );

  const handleSaveAcademicCalendar = (calendar: SavedAcademicCalendar) => {
    const next = mergeAcademicCalendar(academicCalendarsRef.current, calendar);
    academicCalendarsRef.current = next;
    setAcademicCalendars(next);
    saveAcademicCalendars(next);
    syncHolidaysForCalendars(next);
  };

  const handleDeleteAcademicCalendar = (calendarId: string) => {
    const next = academicCalendarsRef.current.filter((c) => c.id !== calendarId);
    academicCalendarsRef.current = next;
    setAcademicCalendars(next);
    saveAcademicCalendars(next);
    syncHolidaysForCalendars(next, { removedCalendarId: calendarId });
  };

  const handleSyncHolidaysFromCalendars = useCallback(() => {
    const synced = syncHolidaysForCalendars(academicCalendarsRef.current);
    return { changed: synced.changed, detectedCount: synced.detectedCount };
  }, [syncHolidaysForCalendars]);

  const handleOpenSession = (session: ClassSession, date?: Date, dayOrderLabel?: string) => {
    setActiveSession(session);
    setActiveSessionDate(date ?? null);
    setActiveSessionDayOrderLabel(dayOrderLabel);
  };

  const handleResetDefaults = () => {
    const defMeta = { ...DEFAULT_TIMETABLE_META };
    const defSubjects = cloneDefaultSubjects();
    const defSchedule = cloneDefaultSchedule();
    const defWorkingDays = { ...DEFAULT_WORKING_DAYS };
    setMeta(defMeta);
    saveTimetableMeta(defMeta);
    setSubjects(defSubjects);
    setSchedule(defSchedule);
    saveSubjects(defSubjects);
    saveSchedule(defSchedule);
    setWorkingDays(defWorkingDays);
    saveWorkingDays(defWorkingDays);
    setAcademicCalendars([]);
    saveAcademicCalendars([]);
    setCustomNames({});
    saveCustomNames({});
    setSubjectNotes({});
    saveSubjectNotes({});
    handleUpdateSettings({ mutedSubjects: [] });
    setActiveSession(null);
    setActiveSessionDate(null);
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

  // Strict pre-dashboard gate: completely unmount student dashboard whenever a newer
  // published build is required or being verified.
  if (shouldShowWebUpdateModal) {
    return (
      <div className="min-h-screen bg-[#40287d] text-white">
        <WebUpdateModal
          latestManifest={latestWebManifest}
          isUpdating={isWebUpdating}
          progress={webUpdateProgress}
          isOnline={isOnline}
          errorMessage={webUpdateError}
          onUpdateNow={handleWebUpdateNow}
        />
      </div>
    );
  }

  if (showUpdateComplete) {
    return <UpdateCompleteScreen versionName={CURRENT_VERSION_NAME} />;
  }

  // Strictly keep the home screen unmounted until Firestore version verification completes.
  // Reuses a single SplashScreen instance so the 1.2s animation plays smoothly once.
  return (
    <div className="min-h-screen bg-[#f5f6fa] text-[#131629] dark:bg-[#0f1120] dark:text-[#eef0fa] flex flex-col">
      {(showSplash || isCheckingBootVersion) && (
        <SplashScreen onFinish={handleSplashFinish} hold={isCheckingBootVersion} />
      )}
      {!isCheckingBootVersion && (
      <div className="flex flex-1 flex-col">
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

          {/* Zone 3: Actions */}
          <div className="flex items-center gap-2 shrink-0">
            {showInstallInHeader && <PWAInstallButton variant="primary" />}
            <button
              type="button"
              onClick={handleToggleQuickTheme}
              aria-label="Toggle light or dark theme"
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#e4e7f0] dark:border-[#2a2f52] bg-white dark:bg-[#171a2f] text-[#131629] dark:text-[#eef0fa] hover:bg-[#eef0f8] dark:hover:bg-[#232745] transition-colors shrink-0"
            >
              <Sun className="h-4 w-4 hidden dark:block" />
              <Moon className="h-4 w-4 block dark:hidden" />
            </button>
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
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-6 md:pb-10">
        {!isOnline && (
          <div
            role="status"
            aria-live="polite"
            className="mb-5 flex items-center gap-2.5 rounded-xl border border-[#e4c462] dark:border-[#78611a] bg-[#fff6d6] dark:bg-[#3a2f10] px-4 py-2.5 text-xs sm:text-sm font-medium text-[#5c4807] dark:text-[#ffe082]"
          >
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>You&apos;re Offline – Using Saved Data</span>
          </div>
        )}
        {isOnline && syncNotice && (
          <div
            role="status"
            aria-live="polite"
            className="mb-5 flex items-center gap-2.5 rounded-xl border border-[#b7e4c7] dark:border-[#1e5c38] bg-[#e9f9ee] dark:bg-[#102c1c] px-4 py-2.5 text-xs sm:text-sm font-medium text-[#165b33] dark:text-[#9ae6b4]"
          >
            <span>{syncNotice}</span>
          </div>
        )}

        {activeTab === 'today' && (
          <TodayView
            now={now}
            todayIndex={todayIndex}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
            weekOffset={weekOffset}
            onChangeWeekOffset={setWeekOffset}
            academicCalendars={academicCalendars}
            workingDays={workingDays}
            dayOrderConfig={dayOrderConfig}
            meta={meta}
            subjects={subjects}
            schedule={schedule}
            settings={settings}
            customNames={customNames}
            onOpenSession={handleOpenSession}
            onNavigateAlerts={() => navigateTab('alerts')}
            onNavigateAdmin={() => navigateTab('admin')}
          />
        )}

        {activeTab === 'week' && (
          <WeekView
            now={now}
            todayIndex={todayIndex}
            weekOffset={weekOffset}
            onChangeWeekOffset={setWeekOffset}
            academicCalendars={academicCalendars}
            workingDays={workingDays}
            dayOrderConfig={dayOrderConfig}
            meta={meta}
            subjects={subjects}
            schedule={schedule}
            use24h={settings.use24h}
            customNames={customNames}
            onOpenSession={handleOpenSession}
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
            workingDays={workingDays}
            dayOrderConfig={dayOrderConfig}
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
            academicCalendars={academicCalendars}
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
              workingDays={workingDays}
              onUpdateWorkingDays={handleUpdateWorkingDays}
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
              academicCalendars={academicCalendars}
              onSaveAcademicCalendar={handleSaveAcademicCalendar}
              onDeleteAcademicCalendar={handleDeleteAcademicCalendar}
              onSyncHolidaysFromCalendars={handleSyncHolidaysFromCalendars}
              dayOrderConfig={dayOrderConfig}
              onSaveDayOrderConfig={handleSaveDayOrderConfig}
              authUser={authUser}
              isCloudAdmin={isCloudAdmin}
              cloudSynced={cloudSynced}
              lastCloudUpdateIso={lastCloudUpdateIso}
              cloudSaving={cloudSaving}
              cloudError={cloudError}
              onAdminSignIn={handleAdminSignIn}
              onAdminSignOut={handleAdminSignOut}
            />
          ))}
      </main>

      {/* Footer Credit */}
      <footer className="border-t border-[#d8dde6] dark:border-[#232745] bg-white dark:bg-[#14172b] mb-[calc(3.5rem+env(safe-area-inset-bottom))] md:mb-0">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 lg:px-8 py-3.5 sm:py-4 flex flex-row items-center justify-between gap-2">
          <p className="text-[9.5px] min-[380px]:text-[10.5px] sm:text-sm font-bold text-[#333333] dark:text-[#e6e9f5] leading-none whitespace-nowrap tracking-[-0.01em] sm:tracking-normal">
            © 2026 KLU TimeTable. Designed &amp; Developed by{' '}
            <span className="text-[#2b82b8] dark:text-[#6cb8f0]">Anchal Singh</span>.
          </p>
          <span className="text-[9.5px] min-[380px]:text-[10.5px] sm:text-xs font-mono tabular-nums text-[#585e7a] dark:text-[#9ba1bf] leading-none whitespace-nowrap shrink-0">
            v{CURRENT_VERSION_NAME}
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
          sessionDate={activeSessionDate}
          dayOrderLabel={activeSessionDayOrderLabel}
          dayEvents={
            activeSessionDate
              ? getEventsForDate(academicCalendars, toLocalDateKey(activeSessionDate))
              : []
          }
          subjects={subjects}
          settings={settings}
          customNames={customNames}
          subjectNotes={subjectNotes}
          onUpdateSubjectNote={handleUpdateSubjectNote}
          onToggleMuteSubject={handleToggleMuteSubject}
          onClose={() => {
            setActiveSession(null);
            setActiveSessionDate(null);
            setActiveSessionDayOrderLabel(undefined);
          }}
        />
      )}

      </div>
      )}
    </div>
  );
}
