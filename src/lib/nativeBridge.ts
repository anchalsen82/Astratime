import {
  getSessionTitle,
  sortScheduleDay,
  type ClassSession,
  type SubjectInfo,
  type SubjectKey,
} from '../data/timetable';
import type { AlarmTone, AlertSettings } from './alerts';

export interface NativeAlarmItem {
  id: string;
  dayIndex: number; // 0 = Mon .. 4 = Fri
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
}

declare global {
  interface Window {
    AstraTimeNative?: AstraTimeNativeInterface;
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
  customNames: Partial<Record<SubjectKey, string>>
): NativeAlarmPayload {
  const alarms: NativeAlarmItem[] = [];
  const safeDuration = Math.max(60, Math.round(settings.alertDurationSeconds || 60));

  for (let dayIndex = 0; dayIndex < 5; dayIndex++) {
    const daySessions = sortScheduleDay(schedule[dayIndex] ?? []);
    for (const session of daySessions) {
      const subject = subjects[session.subjectKey];
      if (!subject) continue;
      if (!settings.includeLunch && subject.isBreak) continue;
      if (settings.mutedSubjects.includes(session.subjectKey)) continue;

      const titleName = getSessionTitle(session, subjects, customNames);
      const roomText = session.room ? ` · Room ${session.room}` : '';
      const startMinute = session.startHour * 60;

      if (settings.leadMinutes > 0) {
        alarms.push({
          id: `pre-${session.id}`,
          dayIndex,
          triggerMinute: startMinute - settings.leadMinutes,
          title: `Get ready · ${titleName}`,
          body: `Starts in ${settings.leadMinutes} min${roomText}`,
          isStartAlert: false,
        });
      }

      if (settings.alertAtStart) {
        alarms.push({
          id: `start-${session.id}`,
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
  customNames: Partial<Record<SubjectKey, string>>
): boolean {
  if (!isNativeAndroid()) return false;
  try {
    const payload = buildNativeAlarmPayload(schedule, subjects, settings, customNames);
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
