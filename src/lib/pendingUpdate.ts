import { loadOfflineRecord, saveOfflineRecord } from './offlineDb';

export type PendingUpdateKind = 'web' | 'native';
export type PendingUpdateStatus = 'pending' | 'updating' | 'failed';

export const PENDING_UPDATE_STORAGE_KEY = 'klu-time-pending-update-v1';
export const SW_UPDATE_PLACEHOLDER_VERSION = 'sw-pending-update';

export interface PendingMandatoryUpdate {
  kind: PendingUpdateKind;
  status: PendingUpdateStatus;
  currentVersion: string;
  targetVersion: string;
  targetVersionCode?: number;
  versionName: string;
  builtAt: string;
  releaseNotes?: string;
  detectedAt: string;
  lastAttemptAt: string | null;
  attemptCount: number;
  lastError: string | null;
  userInitiated?: boolean;
  initiatedFromBuildId?: string | null;
}

function isValidStatus(value: unknown): value is PendingUpdateStatus {
  return value === 'pending' || value === 'updating' || value === 'failed';
}

function isValidKind(value: unknown): value is PendingUpdateKind {
  return value === 'web' || value === 'native';
}

export function sanitizePendingUpdate(raw: unknown): PendingMandatoryUpdate | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Partial<PendingMandatoryUpdate>;

  if (!isValidKind(item.kind)) return null;
  if (typeof item.targetVersion !== 'string' || !item.targetVersion.trim()) return null;

  const targetVersionCode =
    typeof item.targetVersionCode === 'number' &&
    Number.isFinite(item.targetVersionCode) &&
    item.targetVersionCode > 0
      ? Math.round(item.targetVersionCode)
      : undefined;

  if (item.kind === 'native' && !targetVersionCode) return null;

  return {
    kind: item.kind,
    status: isValidStatus(item.status) ? item.status : 'pending',
    currentVersion:
      typeof item.currentVersion === 'string' && item.currentVersion.trim()
        ? item.currentVersion.trim()
        : 'unknown',
    targetVersion: item.targetVersion.trim(),
    ...(targetVersionCode !== undefined ? { targetVersionCode } : {}),
    versionName:
      typeof item.versionName === 'string' && item.versionName.trim()
        ? item.versionName.trim()
        : 'latest',
    builtAt: typeof item.builtAt === 'string' ? item.builtAt : '',
    ...(typeof item.releaseNotes === 'string' && item.releaseNotes.trim()
      ? { releaseNotes: item.releaseNotes.trim() }
      : {}),
    detectedAt:
      typeof item.detectedAt === 'string' && item.detectedAt.trim()
        ? item.detectedAt
        : new Date().toISOString(),
    lastAttemptAt: typeof item.lastAttemptAt === 'string' ? item.lastAttemptAt : null,
    attemptCount:
      typeof item.attemptCount === 'number' && Number.isFinite(item.attemptCount) && item.attemptCount >= 0
        ? Math.floor(item.attemptCount)
        : 0,
    lastError: typeof item.lastError === 'string' && item.lastError.trim() ? item.lastError.trim() : null,
    userInitiated: Boolean(item.userInitiated),
    initiatedFromBuildId:
      typeof item.initiatedFromBuildId === 'string' && item.initiatedFromBuildId.trim()
        ? item.initiatedFromBuildId.trim()
        : null,
  };
}

/**
 * Synchronously reads the persisted pending update record from localStorage so the
 * mandatory popup renders on Frame 1 with zero flash of the old app.
 */
export function loadPendingUpdate(): PendingMandatoryUpdate | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PENDING_UPDATE_STORAGE_KEY);
    if (!raw) return null;
    return sanitizePendingUpdate(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * Persists pending update state to both localStorage (synchronous fast boot)
 * and IndexedDB (resilient against localStorage clears).
 */
export function savePendingUpdate(record: PendingMandatoryUpdate | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!record) {
      window.localStorage.removeItem(PENDING_UPDATE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(PENDING_UPDATE_STORAGE_KEY, JSON.stringify(record));
    }
  } catch {
    // ignore quota/storage restrictions; IndexedDB fallback still runs below
  }
  void saveOfflineRecord('pendingUpdate', record);
}

/**
 * Hydrates pending update state from IndexedDB on boot so clearing localStorage
 * cannot bypass or cancel a pending mandatory update.
 */
export async function hydratePendingUpdateFromIdb(): Promise<PendingMandatoryUpdate | null> {
  const local = loadPendingUpdate();
  try {
    const idbRaw = await loadOfflineRecord('pendingUpdate');
    const idbRecord = sanitizePendingUpdate(idbRaw);

    if (!local && idbRecord) {
      try {
        window.localStorage.setItem(PENDING_UPDATE_STORAGE_KEY, JSON.stringify(idbRecord));
      } catch {
        // ignore
      }
      return idbRecord;
    }

    if (local && !idbRecord) {
      void saveOfflineRecord('pendingUpdate', local);
      return local;
    }

    if (local && idbRecord) {
      // If both exist, prefer the most recently detected/attempted record for the same kind,
      // and never let a placeholder override a real target version.
      if (
        local.targetVersion === SW_UPDATE_PLACEHOLDER_VERSION &&
        idbRecord.targetVersion !== SW_UPDATE_PLACEHOLDER_VERSION
      ) {
        try {
          window.localStorage.setItem(PENDING_UPDATE_STORAGE_KEY, JSON.stringify(idbRecord));
        } catch {
          // ignore
        }
        return idbRecord;
      }
      return local;
    }

    return null;
  } catch {
    return local;
  }
}

export function isSamePendingTarget(
  existing: PendingMandatoryUpdate | null,
  kind: PendingUpdateKind,
  targetVersion: string,
  targetVersionCode?: number
): boolean {
  if (!existing || existing.kind !== kind) return false;
  if (kind === 'native') {
    return existing.targetVersionCode === targetVersionCode;
  }
  return existing.targetVersion === targetVersion;
}

// ============================================================================
// PERMANENT REQUIRED VERSION STORE (monotonic: survives close, force-stop,
// phone restart, offline mode, and localStorage clears)
// ============================================================================

export const REQUIRED_VERSION_STORAGE_KEY = 'klu-time-required-version-v1';

export interface RequiredVersionRecord {
  versionName: string;
  versionCode?: number;
  buildId: string;
  builtAt: string;
  source: 'firestore' | 'appUpdate' | 'origin';
  updatedAt: string;
}

function compareSemverStrings(aRaw: string, bRaw: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('.')
      .map((part) => {
        const m = part.match(/^\d+/);
        return m ? Number(m[0]) : 0;
      });
  const a = parse(aRaw);
  const b = parse(bRaw);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av < bv ? -1 : 1;
  }
  return 0;
}

export function sanitizeRequiredVersion(raw: unknown): RequiredVersionRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<RequiredVersionRecord>;
  if (typeof r.versionName !== 'string' || !r.versionName.trim()) return null;
  const versionName = r.versionName.trim().replace(/^v/i, '');
  if (!versionName || versionName.toLowerCase() === 'latest') return null;

  const versionCode =
    typeof r.versionCode === 'number' && Number.isFinite(r.versionCode) && r.versionCode > 0
      ? Math.round(r.versionCode)
      : undefined;

  const source =
    r.source === 'appUpdate' || r.source === 'origin' || r.source === 'firestore'
      ? r.source
      : 'firestore';

  return {
    versionName,
    ...(versionCode !== undefined ? { versionCode } : {}),
    buildId: typeof r.buildId === 'string' ? r.buildId.trim() : '',
    builtAt: typeof r.builtAt === 'string' ? r.builtAt : '',
    source,
    updatedAt: typeof r.updatedAt === 'string' && r.updatedAt ? r.updatedAt : new Date().toISOString(),
  };
}

/** Returns whichever required version record is strictly higher (never downgrades). */
export function pickHigherRequiredVersion(
  a: RequiredVersionRecord | null,
  b: RequiredVersionRecord | null
): RequiredVersionRecord | null {
  if (!a) return b;
  if (!b) return a;
  const cmp = compareSemverStrings(a.versionName, b.versionName);
  if (cmp > 0) return a;
  if (cmp < 0) return b;
  const codeA = a.versionCode ?? 0;
  const codeB = b.versionCode ?? 0;
  if (codeA !== codeB) return codeA > codeB ? a : b;
  const msA = a.builtAt ? Date.parse(a.builtAt) || 0 : 0;
  const msB = b.builtAt ? Date.parse(b.builtAt) || 0 : 0;
  if (msA !== msB) return msA > msB ? a : b;
  return b.buildId && b.buildId !== 'dev' ? b : a;
}

export const REQUIRED_VERSION_COOKIE_NAME = 'klu_req_ver';
export const REQUIRED_VERSION_CACHE_NAME = 'klu-time-lock-v1';
const REQUIRED_VERSION_CACHE_URL = '/__klu_required_version__';
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365; // 1 year

function encodeCookieValue(record: RequiredVersionRecord): string {
  return encodeURIComponent(
    JSON.stringify({
      v: record.versionName,
      c: record.versionCode ?? 0,
      b: record.buildId,
      t: record.builtAt,
      s: record.source,
    })
  );
}

function readRequiredVersionCookie(): RequiredVersionRecord | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  try {
    const parts = document.cookie.split(';');
    for (const part of parts) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      const key = part.slice(0, idx).trim();
      if (key !== REQUIRED_VERSION_COOKIE_NAME) continue;
      const raw = decodeURIComponent(part.slice(idx + 1).trim());
      const parsed = JSON.parse(raw) as {
        v?: string;
        c?: number;
        b?: string;
        t?: string;
        s?: RequiredVersionRecord['source'];
      };
      return sanitizeRequiredVersion({
        versionName: parsed.v,
        versionCode: parsed.c && parsed.c > 0 ? parsed.c : undefined,
        buildId: parsed.b || '',
        builtAt: parsed.t || '',
        source: parsed.s || 'firestore',
        updatedAt: new Date().toISOString(),
      });
    }
    return null;
  } catch {
    return null;
  }
}

function writeRequiredVersionCookie(record: RequiredVersionRecord | null): void {
  if (typeof document === 'undefined') return;
  try {
    if (!record) {
      document.cookie = `${REQUIRED_VERSION_COOKIE_NAME}=; Max-Age=0; Path=/; SameSite=Lax`;
      return;
    }
    const encoded = encodeCookieValue(record);
    if (encoded.length < 3500) {
      document.cookie = `${REQUIRED_VERSION_COOKIE_NAME}=${encoded}; Max-Age=${COOKIE_MAX_AGE_SECONDS}; Path=/; SameSite=Lax`;
    }
  } catch {
    // ignore cookie restrictions
  }
}

async function readRequiredVersionCache(): Promise<RequiredVersionRecord | null> {
  if (typeof window === 'undefined' || !('caches' in window)) return null;
  try {
    const cache = await window.caches.open(REQUIRED_VERSION_CACHE_NAME);
    const res = await cache.match(REQUIRED_VERSION_CACHE_URL);
    if (!res) return null;
    const json = (await res.json()) as unknown;
    return sanitizeRequiredVersion(json);
  } catch {
    return null;
  }
}

let cacheWriteEpoch = 0;

async function writeRequiredVersionCache(record: RequiredVersionRecord | null): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  const epoch = ++cacheWriteEpoch;
  try {
    if (!record) {
      await window.caches.delete(REQUIRED_VERSION_CACHE_NAME);
      return;
    }
    const cache = await window.caches.open(REQUIRED_VERSION_CACHE_NAME);
    if (epoch !== cacheWriteEpoch) return;
    const response = new Response(JSON.stringify(record), {
      headers: { 'Content-Type': 'application/json' },
    });
    await cache.put(REQUIRED_VERSION_CACHE_URL, response);
    if (epoch !== cacheWriteEpoch) {
      await window.caches.delete(REQUIRED_VERSION_CACHE_NAME);
    }
  } catch {
    // ignore CacheStorage restrictions
  }
}

export function loadRequiredVersion(): RequiredVersionRecord | null {
  if (typeof window === 'undefined') return null;
  let fromStorage: RequiredVersionRecord | null = null;
  try {
    const raw = window.localStorage.getItem(REQUIRED_VERSION_STORAGE_KEY);
    if (raw) {
      fromStorage = sanitizeRequiredVersion(JSON.parse(raw));
    }
  } catch {
    fromStorage = null;
  }
  const fromCookie = readRequiredVersionCookie();
  return pickHigherRequiredVersion(fromStorage, fromCookie);
}

/** Re-writes the known required version to all persistent client stores (never downgrades). */
export function reassertRequiredVersionLock(record: RequiredVersionRecord): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REQUIRED_VERSION_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // ignore storage quota errors; other layers persist it
  }
  writeRequiredVersionCookie(record);
  void saveOfflineRecord('requiredVersion', record);
  void writeRequiredVersionCache(record);
}

export function saveRequiredVersionMonotonic(
  candidate: RequiredVersionRecord
): RequiredVersionRecord {
  const existing = loadRequiredVersion();
  const winner = pickHigherRequiredVersion(existing, candidate) ?? candidate;
  reassertRequiredVersionLock(winner);
  return winner;
}

export function clearRequiredVersionRecord(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(REQUIRED_VERSION_STORAGE_KEY);
  } catch {
    // ignore
  }
  writeRequiredVersionCookie(null);
  void saveOfflineRecord('requiredVersion', null);
  void writeRequiredVersionCache(null);
}

export async function hydrateRequiredVersionFromIdb(): Promise<RequiredVersionRecord | null> {
  const local = loadRequiredVersion();
  try {
    const [idbRaw, cacheRecord] = await Promise.all([
      loadOfflineRecord('requiredVersion'),
      readRequiredVersionCache(),
    ]);
    const idbRecord = sanitizeRequiredVersion(idbRaw);
    const merged = pickHigherRequiredVersion(pickHigherRequiredVersion(local, idbRecord), cacheRecord);
    if (merged && typeof window !== 'undefined') {
      reassertRequiredVersionLock(merged);
    }
    return merged;
  } catch {
    return local;
  }
}

export function isWebBuildOutdatedByRequired(
  currentVersionName: string,
  currentBuildId: string,
  currentBuildTime: string,
  required: RequiredVersionRecord | null
): boolean {
  if (!required || currentBuildId === 'dev') return false;
  const cmp = compareSemverStrings(currentVersionName, required.versionName);
  if (cmp < 0) return true;
  if (cmp > 0) return false;
  if (required.buildId && required.buildId !== 'dev' && currentBuildId !== required.buildId) {
    if (required.builtAt && currentBuildTime) {
      const reqMs = Date.parse(required.builtAt);
      const curMs = Date.parse(currentBuildTime);
      if (Number.isFinite(reqMs) && Number.isFinite(curMs) && reqMs !== curMs) {
        return reqMs > curMs;
      }
    }
    return true;
  }
  return false;
}

export function isNativeAppOutdatedByRequired(
  installedVersionName: string,
  installedVersionCode: number,
  required: RequiredVersionRecord | null
): boolean {
  if (!required) return false;
  if (compareSemverStrings(installedVersionName, required.versionName) < 0) return true;
  if (required.versionCode !== undefined && installedVersionCode < required.versionCode) return true;
  return false;
}

// ============================================================================
// PERSISTENT VERIFIED BUILD RECORD (never uses sessionStorage)
// Only allows offline timetable access when the running build was previously
// verified against live Firebase Firestore AND no higher required version exists.
// ============================================================================

export const VERIFIED_BUILD_STORAGE_KEY = 'klu-time-verified-build-v1';

export interface VerifiedBuildRecord {
  buildId: string;
  versionName: string;
  builtAt: string;
  verifiedAt: string;
}

function sanitizeVerifiedBuild(raw: unknown): VerifiedBuildRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<VerifiedBuildRecord>;
  const buildId = typeof r.buildId === 'string' ? r.buildId.trim() : '';
  const versionName = typeof r.versionName === 'string' ? r.versionName.trim().replace(/^v/i, '') : '';
  if (!buildId || buildId === 'dev' || !versionName) return null;
  return {
    buildId,
    versionName,
    builtAt: typeof r.builtAt === 'string' ? r.builtAt : '',
    verifiedAt: typeof r.verifiedAt === 'string' && r.verifiedAt ? r.verifiedAt : new Date().toISOString(),
  };
}

export function loadVerifiedBuild(): VerifiedBuildRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(VERIFIED_BUILD_STORAGE_KEY);
    if (!raw) return null;
    return sanitizeVerifiedBuild(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveVerifiedBuild(record: VerifiedBuildRecord | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!record) {
      window.localStorage.removeItem(VERIFIED_BUILD_STORAGE_KEY);
    } else {
      window.localStorage.setItem(VERIFIED_BUILD_STORAGE_KEY, JSON.stringify(record));
    }
  } catch {
    // ignore storage errors
  }
  void saveOfflineRecord('verifiedBuild', record);
}

export async function hydrateVerifiedBuildFromIdb(): Promise<VerifiedBuildRecord | null> {
  const local = loadVerifiedBuild();
  try {
    const idbRaw = await loadOfflineRecord('verifiedBuild');
    const idbRecord = sanitizeVerifiedBuild(idbRaw);
    if (local && idbRecord) {
      return Date.parse(local.verifiedAt) >= Date.parse(idbRecord.verifiedAt) ? local : idbRecord;
    }
    return local || idbRecord;
  } catch {
    return local;
  }
}
