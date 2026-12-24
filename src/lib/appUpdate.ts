// Automatically synchronized on every production build from version.meta.json
export const APP_PACKAGE_NAME = 'com.astratime.app';
export const APP_VERSION_CODE: number =
  typeof __KLU_VERSION_CODE__ !== 'undefined' ? __KLU_VERSION_CODE__ : 1;
export const APP_VERSION_NAME: string =
  typeof __KLU_VERSION_NAME__ !== 'undefined' ? __KLU_VERSION_NAME__ : '1.0.0';

// Validation constants synchronized verbatim with firebase-blueprint.json & firestore.rules
export const MAX_VERSION_CODE = 999999;
export const MAX_VERSION_NAME_LENGTH = 40;
export const MAX_DOWNLOAD_URL_LENGTH = 512;
export const MAX_RELEASE_NOTES_LENGTH = 1500;

export const APP_UPDATE_CACHE_KEY = '24s20-app-update-config';

export interface AppUpdateConfig {
  enabled: boolean;
  latestVersionCode: number;
  latestVersionName: string;
  downloadUrl: string;
  releaseNotes: string;
  mandatory: boolean;
}

export interface InstalledAppVersion {
  isNative: boolean;
  packageName: string;
  versionCode: number;
  versionName: string;
  canInstallPackages: boolean;
  hasCachedApk: boolean;
  requiredVersionName?: string;
  requiredVersionCode?: number;
}

export const DEFAULT_APP_UPDATE_CONFIG: AppUpdateConfig = {
  enabled: true,
  latestVersionCode: APP_VERSION_CODE,
  latestVersionName: APP_VERSION_NAME,
  downloadUrl: '',
  releaseNotes: '',
  mandatory: true,
};

/** Validates that a URL is empty or a safe public HTTPS URL (no whitespace, localhost, or private IP literals). */
export function isValidHttpsDownloadUrl(rawUrl: string, allowEmpty = true): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return allowEmpty;
  if (trimmed.length > MAX_DOWNLOAD_URL_LENGTH || /\s/.test(trimmed)) return false;
  if (!/^https:\/\/[^\s]+$/i.test(trimmed)) return false;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host) return false;
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.localhost') ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]'
    ) {
      return false;
    }
    const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4) {
      const a = Number(ipv4[1]);
      const b = Number(ipv4[2]);
      if (a === 10 || a === 127 || a === 0) return false;
      if (a === 169 && b === 254) return false;
      if (a === 192 && b === 168) return false;
      if (a === 172 && b >= 16 && b <= 31) return false;
    }
    if (host.startsWith('[fc') || host.startsWith('[fd') || host.startsWith('[fe80')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function sanitizeAppUpdateConfig(
  raw: Partial<AppUpdateConfig> | null | undefined
): AppUpdateConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_APP_UPDATE_CONFIG };
  }

  const parsedCode =
    typeof raw.latestVersionCode === 'number' && Number.isFinite(raw.latestVersionCode)
      ? Math.round(raw.latestVersionCode)
      : APP_VERSION_CODE;
  const latestVersionCode = Math.max(1, Math.min(MAX_VERSION_CODE, parsedCode));

  const latestVersionName =
    typeof raw.latestVersionName === 'string' && raw.latestVersionName.trim().length > 0
      ? raw.latestVersionName.trim().slice(0, MAX_VERSION_NAME_LENGTH)
      : APP_VERSION_NAME;

  const rawUrl = typeof raw.downloadUrl === 'string' ? raw.downloadUrl.trim() : '';
  const downloadUrl = isValidHttpsDownloadUrl(rawUrl, true)
    ? rawUrl.slice(0, MAX_DOWNLOAD_URL_LENGTH)
    : '';

  const releaseNotes =
    typeof raw.releaseNotes === 'string'
      ? raw.releaseNotes.trim().slice(0, MAX_RELEASE_NOTES_LENGTH)
      : '';

  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
    latestVersionCode,
    latestVersionName,
    downloadUrl,
    releaseNotes,
    mandatory: true,
  };
}

/** Compares dotted numeric version strings (e.g. "1.0.0" vs "1.1.0"). */
export function compareVersionNames(current: string, latest: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('.')
      .map((part) => {
        const match = part.match(/^\d+/);
        return match ? Number(match[0]) : 0;
      });
  const a = parse(current);
  const b = parse(latest);
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av < bv ? -1 : 1;
  }
  return 0;
}

/** Returns true when URL points directly to a binary .apk file that can be streamed in-app. */
export function isDirectApkUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!isValidHttpsDownloadUrl(trimmed, false)) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    // WhatsApp, Drive, Dropbox, GitHub release web pages must open externally
    if (
      host === 'wa.me' ||
      host.endsWith('.whatsapp.com') ||
      host === 'whatsapp.com' ||
      host === 'drive.google.com' ||
      host === 'docs.google.com' ||
      host === 'mega.nz'
    ) {
      return false;
    }
    return parsed.pathname.toLowerCase().endsWith('.apk');
  } catch {
    return false;
  }
}

/**
 * Determines whether a newer APK release is available for the currently installed version.
 * Uses Android versionCode as the authoritative signal so installed updates never re-trigger.
 */
export function isUpdateAvailable(
  installed: Pick<InstalledAppVersion, 'versionCode' | 'versionName'>,
  config: AppUpdateConfig
): boolean {
  if (!config.enabled) return false;
  if (!config.downloadUrl || !isValidHttpsDownloadUrl(config.downloadUrl, false)) return false;
  if (config.latestVersionCode > installed.versionCode) return true;
  if (
    config.latestVersionCode === installed.versionCode &&
    compareVersionNames(installed.versionName, config.latestVersionName) < 0
  ) {
    return true;
  }
  return false;
}

/**
 * Checks whether the centralized published web version (Firestore /settings/publishedVersion)
 * is strictly newer than the installed Android APK's versionName.
 */
export function isPublishedVersionNewer(
  installedVersionName: string,
  publishedVersionName: string
): boolean {
  const cleanRemote = publishedVersionName.trim();
  if (!cleanRemote || cleanRemote.toLowerCase() === 'latest') return false;
  return compareVersionNames(installedVersionName, cleanRemote) < 0;
}

export function loadCachedAppUpdateConfig(): AppUpdateConfig {
  try {
    const raw = localStorage.getItem(APP_UPDATE_CACHE_KEY);
    if (!raw) return { ...DEFAULT_APP_UPDATE_CONFIG };
    return sanitizeAppUpdateConfig(JSON.parse(raw) as Partial<AppUpdateConfig>);
  } catch {
    return { ...DEFAULT_APP_UPDATE_CONFIG };
  }
}

export function saveCachedAppUpdateConfig(config: AppUpdateConfig): void {
  try {
    localStorage.setItem(APP_UPDATE_CACHE_KEY, JSON.stringify(sanitizeAppUpdateConfig(config)));
  } catch {
    // ignore quota errors
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function splitReleaseNotesLines(notes: string): string[] {
  return notes
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s•\-*]+/, '').trim())
    .filter(Boolean);
}
