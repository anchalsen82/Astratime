import {
  DEFAULT_WORKING_DAYS,
  getSessionTitle,
  isDayWorking,
  isValidClassSession,
  sortScheduleDay,
  type ClassSession,
  type SubjectInfo,
  type SubjectKey,
  type WorkingDaysConfig,
} from '../data/timetable';
import type { AlarmTone, AlertSettings } from './alerts';
import { toLocalDateKey, type SavedAcademicCalendar } from './academicCalendar';
import {
  DEFAULT_DAY_ORDER_CONFIG,
  resolveDayOrderForDate,
  type DayOrderConfig,
} from './dayOrder';
import {
  APP_PACKAGE_NAME,
  APP_VERSION_CODE,
  APP_VERSION_NAME,
  type InstalledAppVersion,
} from './appUpdate';

export interface NativeAlarmItem {
  id: string;
  dayIndex: number; // 0 = Mon .. 6 = Sun
  triggerMinute: number; // minutes since midnight (may be negative if before 00:00)
  title: string;
  body: string;
  isStartAlert: boolean;
}

export interface NativeAlarmPayload {
  enabled: boolean;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  alarmTone: AlarmTone;
  durationSeconds: number;
  alarms: NativeAlarmItem[];
}

export interface NativeAlarmStatus {
  isNative: boolean;
  exactAlarmAllowed: boolean;
  notificationsAllowed: boolean;
  batteryOptimizationIgnored: boolean;
}

export interface NativeUpdateProgressEvent {
  status: 'downloading' | 'verifying' | 'permission_required' | 'ready_to_install' | 'error';
  progress: number; // 0..100 or -1 if indeterminate
  downloadedBytes: number;
  totalBytes: number;
  message?: string;
}

interface AstraTimeNativeInterface {
  isNative(): boolean;
  syncAlarms(jsonPayload: string): void;
  stopActiveAlarm(): void;
  getAlarmStatus(): string;
  requestExactAlarmPermission(): void;
  requestNotificationPermission(): void;
  requestBatteryOptimizationExemption(): void;
  triggerTestAlarm(
    title: string,
    body: string,
    durationSeconds: number,
    soundEnabled: boolean,
    vibrationEnabled: boolean,
    alarmTone: string
  ): void;
  getAppInfo?(): string;
  startAppUpdate?(downloadUrl: string, targetVersionCode: number): void;
  openExternalUrl?(url: string): void;
  requestInstallUnknownAppsPermission?(): void;
  setUpdateLock?(locked: boolean): void;
  saveRequiredVersion?(versionName: string, versionCode: number): void;
  getRequiredVersion?(): string;
  clearRequiredVersionIfInstalled?(): boolean;
  reportRunningWebVersion?(versionName: string, buildId: string): void;
  clearWebCache?(): void;
}

declare global {
  interface Window {
    AstraTimeNative?: AstraTimeNativeInterface;
    __kluUpdateProgress?: (payload: string | NativeUpdateProgressEvent) => void;
    __kluNativeVersionLock?: (payload: string) => void;
  }
}

export function isNativeAndroid(): boolean {
  try {
    return typeof window !== 'undefined' && Boolean(window.AstraTimeNative?.isNative());
  } catch {
    return false;
  }
}

export function getNativeAlarmStatus(): NativeAlarmStatus | null {
  if (!isNativeAndroid()) return null;
  try {
    const raw = window.AstraTimeNative!.getAlarmStatus();
    const parsed = JSON.parse(raw) as Partial<NativeAlarmStatus>;
    return {
      isNative: true,
      exactAlarmAllowed: Boolean(parsed.exactAlarmAllowed),
      notificationsAllowed: Boolean(parsed.notificationsAllowed),
      batteryOptimizationIgnored: Boolean(parsed.batteryOptimizationIgnored),
    };
  } catch {
    return null;
  }
}

export function buildNativeAlarmPayload(
  schedule: ClassSession[][],
  subjects: Record<SubjectKey, SubjectInfo>,
  settings: AlertSettings,
  customNames: Partial<Record<SubjectKey, string>>,
  _academicCalendars: SavedAcademicCalendar[] = [],
  workingDays: WorkingDaysConfig = DEFAULT_WORKING_DAYS,
  dayOrderConfig: DayOrderConfig = DEFAULT_DAY_ORDER_CONFIG,
  referenceDate: Date = new Date()
): NativeAlarmPayload {
  const alarms: NativeAlarmItem[] = [];
  const safeDuration = Math.max(60, Math.round(settings.alertDurationSeconds || 60));

  for (let offset = 0; offset < 7; offset++) {
    const date = new Date(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate() + offset
    );
    const dayIndex = (date.getDay() + 6) % 7; // 0 = Mon .. 6 = Sun
    let scheduleDayIndex: number | null = dayIndex;

    if (dayOrderConfig.enabled) {
      const res = resolveDayOrderForDate(dayOrderConfig, toLocalDateKey(date));
      if (!res.isWorkingDay || res.timetableDayIndex === null) {
        continue;
      }
      scheduleDayIndex = res.timetableDayIndex;
    } else if (!isDayWorking(dayIndex, workingDays)) {
      continue;
    }

    const daySessions = sortScheduleDay(schedule[scheduleDayIndex] ?? []);
    for (const session of daySessions) {
      if (!isValidClassSession(session)) continue;
      const subject = subjects[session.subjectKey];
      if (!subject) continue;
      if (!settings.includeLunch && subject.isBreak) continue;
      if (settings.mutedSubjects.includes(session.subjectKey)) continue;

      const titleName = getSessionTitle(session, subjects, customNames);
      const roomText = session.room ? ` · Room ${session.room}` : '';
      const startMinute = session.startHour * 60;

      if (settings.leadMinutes > 0) {
        alarms.push({
          id: `pre-${dayIndex}-${session.id}`,
          dayIndex,
          triggerMinute: startMinute - settings.leadMinutes,
          title: `Get ready · ${titleName}`,
          body: `Starts in ${settings.leadMinutes} min${roomText}`,
          isStartAlert: false,
        });
      }

      if (settings.alertAtStart) {
        alarms.push({
          id: `start-${dayIndex}-${session.id}`,
          dayIndex,
          triggerMinute: startMinute,
          title: `Starting now · ${titleName}`,
          body: `Class is starting now${roomText}`,
          isStartAlert: true,
        });
      }
    }
  }

  return {
    enabled: settings.enabled,
    soundEnabled: settings.soundEnabled,
    vibrationEnabled: settings.vibrationEnabled,
    alarmTone: settings.alarmTone ?? 'loud',
    durationSeconds: safeDuration,
    alarms,
  };
}

export function syncNativeAlarms(
  schedule: ClassSession[][],
  subjects: Record<SubjectKey, SubjectInfo>,
  settings: AlertSettings,
  customNames: Partial<Record<SubjectKey, string>>,
  academicCalendars: SavedAcademicCalendar[] = [],
  workingDays: WorkingDaysConfig = DEFAULT_WORKING_DAYS,
  dayOrderConfig: DayOrderConfig = DEFAULT_DAY_ORDER_CONFIG
): boolean {
  if (!isNativeAndroid()) return false;
  try {
    const payload = buildNativeAlarmPayload(
      schedule,
      subjects,
      settings,
      customNames,
      academicCalendars,
      workingDays,
      dayOrderConfig
    );
    window.AstraTimeNative!.syncAlarms(JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function stopNativeAlarm(): void {
  if (!isNativeAndroid()) return;
  try {
    window.AstraTimeNative!.stopActiveAlarm();
  } catch {
    // ignore
  }
}

export function triggerNativeTestAlarm(
  title: string,
  body: string,
  settings: AlertSettings
): boolean {
  if (!isNativeAndroid()) return false;
  try {
    window.AstraTimeNative!.triggerTestAlarm(
      title,
      body,
      Math.max(60, Math.round(settings.alertDurationSeconds || 60)),
      settings.soundEnabled,
      settings.vibrationEnabled,
      settings.alarmTone ?? 'loud'
    );
    return true;
  } catch {
    return false;
  }
}

export function requestNativeExactAlarmPermission(): void {
  try {
    window.AstraTimeNative?.requestExactAlarmPermission();
  } catch {
    // ignore
  }
}

export function requestNativeNotificationPermission(): void {
  try {
    window.AstraTimeNative?.requestNotificationPermission();
  } catch {
    // ignore
  }
}

export function requestNativeBatteryExemption(): void {
  try {
    window.AstraTimeNative?.requestBatteryOptimizationExemption();
  } catch {
    // ignore
  }
}

export function getNativeAppInfo(): InstalledAppVersion {
  const fallback: InstalledAppVersion = {
    isNative: false,
    packageName: APP_PACKAGE_NAME,
    versionCode: APP_VERSION_CODE,
    versionName: APP_VERSION_NAME,
    canInstallPackages: false,
    hasCachedApk: false,
  };
  if (!isNativeAndroid()) return fallback;
  try {
    const raw = window.AstraTimeNative?.getAppInfo?.();
    if (!raw) return { ...fallback, isNative: true };
    const parsed = JSON.parse(raw) as Partial<InstalledAppVersion>;
    const requiredVersionName =
      typeof parsed.requiredVersionName === 'string' && parsed.requiredVersionName.trim()
        ? parsed.requiredVersionName.trim()
        : undefined;
    const requiredVersionCode =
      typeof parsed.requiredVersionCode === 'number' &&
      Number.isFinite(parsed.requiredVersionCode) &&
      parsed.requiredVersionCode > 0
        ? Math.round(parsed.requiredVersionCode)
        : undefined;
    return {
      isNative: true,
      packageName:
        typeof parsed.packageName === 'string' && parsed.packageName.trim()
          ? parsed.packageName.trim()
          : APP_PACKAGE_NAME,
      versionCode:
        typeof parsed.versionCode === 'number' && Number.isFinite(parsed.versionCode)
          ? Math.max(1, Math.round(parsed.versionCode))
          : APP_VERSION_CODE,
      versionName:
        typeof parsed.versionName === 'string' && parsed.versionName.trim()
          ? parsed.versionName.trim()
          : APP_VERSION_NAME,
      canInstallPackages: Boolean(parsed.canInstallPackages),
      hasCachedApk: Boolean(parsed.hasCachedApk),
      ...(requiredVersionName ? { requiredVersionName } : {}),
      ...(requiredVersionCode ? { requiredVersionCode } : {}),
    };
  } catch {
    return { ...fallback, isNative: true };
  }
}

export function startNativeAppUpdate(downloadUrl: string, targetVersionCode: number): boolean {
  if (!isNativeAndroid() || !window.AstraTimeNative?.startAppUpdate) return false;
  try {
    window.AstraTimeNative.startAppUpdate(downloadUrl, Math.round(targetVersionCode));
    return true;
  } catch {
    return false;
  }
}

export function openNativeExternalUrl(url: string): boolean {
  if (!isNativeAndroid() || !window.AstraTimeNative?.openExternalUrl) return false;
  try {
    window.AstraTimeNative.openExternalUrl(url);
    return true;
  } catch {
    return false;
  }
}

export function requestNativeInstallPermission(): void {
  try {
    window.AstraTimeNative?.requestInstallUnknownAppsPermission?.();
  } catch {
    // ignore
  }
}

export function setNativeUpdateLock(locked: boolean): void {
  if (!isNativeAndroid()) return;
  try {
    window.AstraTimeNative?.setUpdateLock?.(Boolean(locked));
  } catch {
    // ignore
  }
}

export function saveNativeRequiredVersion(versionName: string, versionCode = 0): void {
  if (!isNativeAndroid()) return;
  try {
    window.AstraTimeNative?.saveRequiredVersion?.(versionName, Math.max(0, Math.round(versionCode)));
  } catch {
    // ignore
  }
}

export function getNativeRequiredVersion(): {
  versionName: string;
  versionCode: number;
  buildId: string;
  builtAt: string;
} | null {
  if (!isNativeAndroid()) return null;
  try {
    const raw = window.AstraTimeNative?.getRequiredVersion?.();
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      versionName?: string;
      versionCode?: number;
      buildId?: string;
      builtAt?: string;
    };
    const versionName = typeof parsed.versionName === 'string' ? parsed.versionName.trim() : '';
    const versionCode =
      typeof parsed.versionCode === 'number' && Number.isFinite(parsed.versionCode)
        ? Math.max(0, Math.round(parsed.versionCode))
        : 0;
    const buildId = typeof parsed.buildId === 'string' ? parsed.buildId.trim() : '';
    const builtAt = typeof parsed.builtAt === 'string' ? parsed.builtAt.trim() : '';
    if (!versionName && versionCode <= 0 && !buildId) return null;
    return { versionName, versionCode, buildId, builtAt };
  } catch {
    return null;
  }
}

export function clearNativeRequiredVersionIfInstalled(): boolean {
  if (!isNativeAndroid()) return false;
  try {
    return Boolean(window.AstraTimeNative?.clearRequiredVersionIfInstalled?.());
  } catch {
    return false;
  }
}

export function subscribeNativeUpdateProgress(
  listener: (event: NativeUpdateProgressEvent) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (payload: string | NativeUpdateProgressEvent) => {
    try {
      const parsed =
        typeof payload === 'string'
          ? (JSON.parse(payload) as Partial<NativeUpdateProgressEvent>)
          : payload;
      if (!parsed || typeof parsed.status !== 'string') return;
      listener({
        status: parsed.status as NativeUpdateProgressEvent['status'],
        progress: typeof parsed.progress === 'number' ? parsed.progress : 0,
        downloadedBytes: typeof parsed.downloadedBytes === 'number' ? parsed.downloadedBytes : 0,
        totalBytes: typeof parsed.totalBytes === 'number' ? parsed.totalBytes : 0,
        message: typeof parsed.message === 'string' ? parsed.message : undefined,
      });
    } catch {
      // ignore malformed bridge event
    }
  };
  window.__kluUpdateProgress = handler;
  return () => {
    if (window.__kluUpdateProgress === handler) {
      delete window.__kluUpdateProgress;
    }
  };
}

export function subscribeNativeVersionLock(
  listener: (required: {
    versionName: string;
    versionCode: number;
    buildId: string;
    builtAt: string;
  }) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (payload: string) => {
    try {
      const parsed = JSON.parse(payload) as {
        versionName?: string;
        versionCode?: number;
        buildId?: string;
        builtAt?: string;
      };
      const versionName = typeof parsed.versionName === 'string' ? parsed.versionName.trim() : '';
      const versionCode =
        typeof parsed.versionCode === 'number' && Number.isFinite(parsed.versionCode)
          ? Math.max(0, Math.round(parsed.versionCode))
          : 0;
      const buildId = typeof parsed.buildId === 'string' ? parsed.buildId.trim() : '';
      const builtAt = typeof parsed.builtAt === 'string' ? parsed.builtAt.trim() : '';
      if (!versionName && versionCode <= 0 && !buildId) return;
      listener({ versionName, versionCode, buildId, builtAt });
    } catch {
      // ignore malformed bridge event
    }
  };
  window.__kluNativeVersionLock = handler;
  return () => {
    if (window.__kluNativeVersionLock === handler) {
      delete window.__kluNativeVersionLock;
    }
  };
}

export function reportNativeRunningWebVersion(versionName: string, buildId: string): void {
  if (!isNativeAndroid()) return;
  try {
    window.AstraTimeNative?.reportRunningWebVersion?.(versionName, buildId);
  } catch {
    // ignore
  }
}

export function clearNativeWebCache(): void {
  if (!isNativeAndroid()) return;
  try {
    window.AstraTimeNative?.clearWebCache?.();
  } catch {
    // ignore
  }
}
