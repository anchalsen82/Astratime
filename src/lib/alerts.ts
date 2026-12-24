import {
  DEFAULT_TIMETABLE_META,
  DEFAULT_WORKING_DAYS,
  cloneDefaultSchedule,
  cloneDefaultSubjects,
  normalizeSchedule,
  type ClassSession,
  type SubjectInfo,
  type SubjectKey,
  type TimetableMeta,
  type WorkingDaysConfig,
} from '../data/timetable';

export type ThemePreference = 'system' | 'light' | 'dark';
export type AlarmTone = 'chime' | 'loud';

export interface AlertSettings {
  enabled: boolean;
  leadMinutes: number; // Default 15 to match source HTML
  alertDurationSeconds: number; // Minimum 60 seconds (1 minute)
  alarmTone: AlarmTone;
  wakeLockEnabled: boolean;
  alertAtStart: boolean;
  includeLunch: boolean;
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  browserNotifications: boolean;
  use24h: boolean;
  mutedSubjects: SubjectKey[];
}

export const DEFAULT_ALERT_SETTINGS: AlertSettings = {
  enabled: true,
  leadMinutes: 15,
  alertDurationSeconds: 60,
  alarmTone: 'loud',
  wakeLockEnabled: false,
  alertAtStart: true,
  includeLunch: true,
  soundEnabled: true,
  vibrationEnabled: true,
  browserNotifications: true,
  use24h: false,
  mutedSubjects: [],
};

const SETTINGS_KEY = '24s20-alert-settings';
const CUSTOM_NAMES_KEY = '24s20-custom-names';
const FIRED_ALERTS_KEY = '24s20-fired-alerts';
const THEME_KEY = '24s20-theme';
const NOTES_KEY = '24s20-subject-notes';
const SUBJECTS_KEY = '24s20-subjects';
const SCHEDULE_KEY = '24s20-schedule';
const WORKING_DAYS_KEY = '24s20-working-days';
const META_KEY = '24s20-meta';

export function loadTimetableMeta(): TimetableMeta {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return { ...DEFAULT_TIMETABLE_META };
    const parsed = JSON.parse(raw) as Partial<TimetableMeta>;
    const savedAppName = parsed.appName?.trim();
    const isOldDefault = savedAppName === 'AstraTime' || savedAppName === 'Astra Time';
    return {
      sectionName: parsed.sectionName?.trim() || DEFAULT_TIMETABLE_META.sectionName,
      yearLabel: parsed.yearLabel ?? DEFAULT_TIMETABLE_META.yearLabel,
      subtitle: parsed.subtitle ?? DEFAULT_TIMETABLE_META.subtitle,
      appName: savedAppName && !isOldDefault ? savedAppName : DEFAULT_TIMETABLE_META.appName,
    };
  } catch {
    return { ...DEFAULT_TIMETABLE_META };
  }
}

export function saveTimetableMeta(meta: TimetableMeta): void {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    // ignore quota errors
  }
}

export function loadSubjects(): Record<SubjectKey, SubjectInfo> {
  try {
    const raw = localStorage.getItem(SUBJECTS_KEY);
    if (!raw) return cloneDefaultSubjects();
    const parsed = JSON.parse(raw) as Record<SubjectKey, SubjectInfo>;
    if (!parsed || typeof parsed !== 'object' || Object.keys(parsed).length === 0) {
      return cloneDefaultSubjects();
    }
    return parsed;
  } catch {
    return cloneDefaultSubjects();
  }
}

export function saveSubjects(subjects: Record<SubjectKey, SubjectInfo>): void {
  if (!subjects || typeof subjects !== 'object' || Object.keys(subjects).length === 0) {
    return;
  }
  try {
    localStorage.setItem(SUBJECTS_KEY, JSON.stringify(subjects));
  } catch {
    // ignore quota errors
  }
}

export function loadSchedule(): ClassSession[][] {
  try {
    const raw = localStorage.getItem(SCHEDULE_KEY);
    if (!raw) return cloneDefaultSchedule();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length < 5 || parsed.length > 7) {
      return cloneDefaultSchedule();
    }
    return normalizeSchedule(parsed);
  } catch {
    return cloneDefaultSchedule();
  }
}

export function saveSchedule(schedule: ClassSession[][]): void {
  if (!Array.isArray(schedule) || schedule.length < 5 || schedule.length > 7) {
    return;
  }
  try {
    localStorage.setItem(SCHEDULE_KEY, JSON.stringify(normalizeSchedule(schedule)));
  } catch {
    // ignore quota errors
  }
}

export function loadWorkingDays(): WorkingDaysConfig {
  try {
    const raw = localStorage.getItem(WORKING_DAYS_KEY);
    if (!raw) return { ...DEFAULT_WORKING_DAYS };
    const parsed = JSON.parse(raw) as Partial<WorkingDaysConfig>;
    return {
      saturdayWorking: Boolean(parsed?.saturdayWorking),
      sundayWorking: Boolean(parsed?.sundayWorking),
    };
  } catch {
    return { ...DEFAULT_WORKING_DAYS };
  }
}

export function saveWorkingDays(config: WorkingDaysConfig): void {
  try {
    localStorage.setItem(WORKING_DAYS_KEY, JSON.stringify(config));
  } catch {
    // ignore quota errors
  }
}

const VALID_LEAD_MINUTES = new Set([5, 10, 15, 20, 30]);

export function loadAlertSettings(): AlertSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_ALERT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AlertSettings>;
    const rawDuration = Number(parsed.alertDurationSeconds ?? DEFAULT_ALERT_SETTINGS.alertDurationSeconds);
    const alertDurationSeconds = Number.isFinite(rawDuration)
      ? Math.max(60, Math.round(rawDuration))
      : 60;
    const rawLead = Number(parsed.leadMinutes ?? DEFAULT_ALERT_SETTINGS.leadMinutes);
    const leadMinutes = VALID_LEAD_MINUTES.has(rawLead)
      ? rawLead
      : DEFAULT_ALERT_SETTINGS.leadMinutes;
    return { ...DEFAULT_ALERT_SETTINGS, ...parsed, alertDurationSeconds, leadMinutes };
  } catch {
    return DEFAULT_ALERT_SETTINGS;
  }
}

export function saveAlertSettings(settings: AlertSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota errors
  }
}

export function loadCustomNames(): Partial<Record<SubjectKey, string>> {
  try {
    const raw = localStorage.getItem(CUSTOM_NAMES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveCustomNames(names: Partial<Record<SubjectKey, string>>): void {
  try {
    localStorage.setItem(CUSTOM_NAMES_KEY, JSON.stringify(names));
  } catch {
    // ignore
  }
}

export function loadSubjectNotes(): Partial<Record<SubjectKey, string>> {
  try {
    const raw = localStorage.getItem(NOTES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveSubjectNotes(notes: Partial<Record<SubjectKey, string>>): void {
  try {
    localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
  } catch {
    // ignore
  }
}

export function loadThemePreference(): ThemePreference {
  try {
    const val = localStorage.getItem(THEME_KEY);
    if (val === 'light' || val === 'dark' || val === 'system') return val;
    return 'system';
  } catch {
    return 'system';
  }
}

export function saveThemePreference(theme: ThemePreference): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // ignore
  }
}

export function applyTheme(theme: ThemePreference): void {
  const isDark =
    theme === 'dark' ||
    (theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', isDark);
}

export function loadFiredAlerts(dateKey: string): Set<string> {
  try {
    const raw = localStorage.getItem(FIRED_ALERTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as { date: string; keys: string[] };
    if (parsed.date !== dateKey) return new Set();
    return new Set(parsed.keys);
  } catch {
    return new Set();
  }
}

export function saveFiredAlerts(dateKey: string, keys: Set<string>): void {
  try {
    localStorage.setItem(
      FIRED_ALERTS_KEY,
      JSON.stringify({ date: dateKey, keys: Array.from(keys) })
    );
  } catch {
    // ignore
  }
}

let audioCtx: AudioContext | null = null;
let vibrationIntervalId: number | null = null;
let soundIntervalId: number | null = null;
let alarmTickIntervalId: number | null = null;

function getOrCreateAudioContext(): AudioContext | null {
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    return audioCtx;
  } catch {
    return null;
  }
}

export function unlockAlertAudio(): void {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // ignore autoplay restrictions
  }
}

export function playAlertChime(isStartAlert = false, tone: AlarmTone = 'loud'): void {
  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;

    if (tone === 'loud') {
      // Classic unmistakable multi-beep alarm clock burst
      const baseFreq = isStartAlert ? 987.77 : 880;
      const offsets = [0, 0.22, 0.44, 0.88, 1.1, 1.32];
      offsets.forEach((offset, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(idx % 2 === 0 ? baseFreq : baseFreq * 1.12, now + offset);

        gain.gain.setValueAtTime(0.0001, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.24, now + offset + 0.015);
        gain.gain.setValueAtTime(0.22, now + offset + 0.14);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.18);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.2);
      });
      return;
    }

    const notes = isStartAlert ? [587.33, 880, 1174.66] : [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.45);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.5);
    });
  } catch {
    // Audio may be blocked before user gesture
  }
}

export function isWakeLockSupported(): boolean {
  return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
}

export function isVibrationSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

export function triggerVibration(isStartAlert = false): void {
  try {
    if (isVibrationSupported()) {
      // Strong repeating pulse burst (~2.4s) so mobile browsers never cap the vibration early
      navigator.vibrate(isStartAlert ? [900, 200, 900, 200] : [1000, 200, 1000, 200]);
    }
  } catch {
    // ignore unsupported browsers
  }
}

export function stopActiveAlarm(): void {
  if (vibrationIntervalId !== null) {
    window.clearInterval(vibrationIntervalId);
    vibrationIntervalId = null;
  }
  if (soundIntervalId !== null) {
    window.clearInterval(soundIntervalId);
    soundIntervalId = null;
  }
  if (alarmTickIntervalId !== null) {
    window.clearInterval(alarmTickIntervalId);
    alarmTickIntervalId = null;
  }
  try {
    if (isVibrationSupported()) {
      navigator.vibrate(0);
    }
  } catch {
    // ignore
  }
}

export interface StartAlarmOptions {
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  durationSeconds: number;
  alarmTone: AlarmTone;
  isStartAlert: boolean;
  onTick?: (remainingSeconds: number) => void;
  onFinish?: () => void;
}

export function startActiveAlarm({
  soundEnabled,
  vibrationEnabled,
  durationSeconds,
  alarmTone,
  isStartAlert,
  onTick,
  onFinish,
}: StartAlarmOptions): void {
  stopActiveAlarm();

  // Enforce a minimum of 60 seconds (1 minute)
  const safeDuration = Math.max(60, Math.round(durationSeconds || 60));
  const endsAt = Date.now() + safeDuration * 1000;

  onTick?.(safeDuration);

  if (vibrationEnabled) {
    triggerVibration(isStartAlert);
    vibrationIntervalId = window.setInterval(() => {
      if (Date.now() >= endsAt) {
        stopActiveAlarm();
        onTick?.(0);
        onFinish?.();
        return;
      }
      triggerVibration(isStartAlert);
    }, 2450);
  }

  if (soundEnabled) {
    playAlertChime(isStartAlert, alarmTone);
    const repeatMs = alarmTone === 'loud' ? 2100 : 3500;
    soundIntervalId = window.setInterval(() => {
      if (Date.now() >= endsAt) {
        stopActiveAlarm();
        onTick?.(0);
        onFinish?.();
        return;
      }
      playAlertChime(isStartAlert, alarmTone);
    }, repeatMs);
  }

  alarmTickIntervalId = window.setInterval(() => {
    const remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    onTick?.(remaining);
    if (remaining <= 0) {
      stopActiveAlarm();
      onFinish?.();
    }
  }, 500);
}

export async function showSystemNotification(title: string, body: string, tag: string): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const options: NotificationOptions = {
    body,
    tag,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    renotify: true,
    requireInteraction: true,
    vibrate: [800, 300, 800, 300, 800, 300, 800, 300, 800],
  } as NotificationOptions;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return true;
      }
    }
  } catch {
    // fallback to window Notification
  }

  try {
    new Notification(title, options);
    return true;
  } catch {
    return false;
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function getNotificationPermissionState(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}
