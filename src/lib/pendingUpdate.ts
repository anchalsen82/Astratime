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
