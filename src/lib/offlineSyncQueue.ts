import type { DayOrderConfig } from './dayOrder';
import { loadOfflineRecord, saveOfflineRecord } from './offlineDb';

export const OFFLINE_SYNC_QUEUE_KEY = 'klu-time-sync-queue-v1';

export interface QueuedDayOrderMutation {
  entity: 'dayOrder';
  config: DayOrderConfig;
  revision: number;
  queuedAt: string;
  lastError: string | null;
}

export interface OfflineSyncQueue {
  dayOrder: QueuedDayOrderMutation | null;
}

const EMPTY_QUEUE: OfflineSyncQueue = { dayOrder: null };

let inFlightFlush: Promise<{ syncedCount: number; failed: boolean }> | null = null;

function sanitizeQueue(raw: unknown): OfflineSyncQueue {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_QUEUE };
  const obj = raw as Partial<OfflineSyncQueue>;
  const item = obj.dayOrder;
  if (
    !item ||
    typeof item !== 'object' ||
    item.entity !== 'dayOrder' ||
    !item.config ||
    typeof item.config !== 'object'
  ) {
    return { ...EMPTY_QUEUE };
  }
  const revision =
    typeof item.revision === 'number' && Number.isFinite(item.revision) && item.revision >= 1
      ? Math.floor(item.revision)
      : 1;
  return {
    dayOrder: {
      entity: 'dayOrder',
      config: item.config,
      revision,
      queuedAt:
        typeof item.queuedAt === 'string' && item.queuedAt.trim()
          ? item.queuedAt
          : new Date().toISOString(),
      lastError:
        typeof item.lastError === 'string' && item.lastError.trim() ? item.lastError.trim() : null,
    },
  };
}

export function loadSyncQueue(): OfflineSyncQueue {
  if (typeof window === 'undefined') return { ...EMPTY_QUEUE };
  try {
    const raw = window.localStorage.getItem(OFFLINE_SYNC_QUEUE_KEY);
    if (!raw) return { ...EMPTY_QUEUE };
    return sanitizeQueue(JSON.parse(raw));
  } catch {
    return { ...EMPTY_QUEUE };
  }
}

export function saveSyncQueue(queue: OfflineSyncQueue): void {
  if (typeof window === 'undefined') return;
  try {
    if (!queue.dayOrder) {
      window.localStorage.removeItem(OFFLINE_SYNC_QUEUE_KEY);
    } else {
      window.localStorage.setItem(OFFLINE_SYNC_QUEUE_KEY, JSON.stringify(queue));
    }
  } catch {
    // IndexedDB fallback below still persists the queue
  }
  void saveOfflineRecord('syncQueue', queue.dayOrder ? queue : null);
}

export async function hydrateSyncQueueFromIdb(): Promise<OfflineSyncQueue> {
  const local = loadSyncQueue();
  try {
    const idbRaw = await loadOfflineRecord('syncQueue');
    const idb = sanitizeQueue(idbRaw);
    if (!local.dayOrder && idb.dayOrder) {
      saveSyncQueue(idb);
      return idb;
    }
    if (local.dayOrder && idb.dayOrder) {
      const pick =
        idb.dayOrder.revision > local.dayOrder.revision ||
        (idb.dayOrder.revision === local.dayOrder.revision &&
          Date.parse(idb.dayOrder.queuedAt) > Date.parse(local.dayOrder.queuedAt))
          ? idb
          : local;
      if (pick !== local) {
        saveSyncQueue(pick);
      }
      return pick;
    }
    return local;
  } catch {
    return local;
  }
}

/**
 * Coalesces offline Day Order / holiday edits into a single persistent queue item
 * so repeated offline edits never create duplicate cloud writes or lose changes.
 */
export function enqueueDayOrderSync(
  config: DayOrderConfig,
  lastError: string | null = null
): QueuedDayOrderMutation {
  const current = loadSyncQueue();
  const nextRevision = (current.dayOrder?.revision ?? 0) + 1;
  const entry: QueuedDayOrderMutation = {
    entity: 'dayOrder',
    config,
    revision: nextRevision,
    queuedAt: new Date().toISOString(),
    lastError,
  };
  saveSyncQueue({ dayOrder: entry });
  return entry;
}

export function hasPendingDayOrderSync(): boolean {
  return Boolean(loadSyncQueue().dayOrder);
}

export function getPendingDayOrderSync(): QueuedDayOrderMutation | null {
  return loadSyncQueue().dayOrder;
}

/**
 * Clears the queued entry ONLY if no newer revision was enqueued while the cloud write
 * was in flight, preventing lost edits during concurrent offline/online transitions.
 */
export function markDayOrderSyncCompleted(syncedRevision: number): boolean {
  const current = loadSyncQueue();
  if (!current.dayOrder) return true;
  if (current.dayOrder.revision > syncedRevision) {
    return false;
  }
  saveSyncQueue({ dayOrder: null });
  return true;
}

/**
 * Mutex-guarded flush: concurrent online/focus events can never double-submit
 * the same queued mutation to Firestore.
 */
export function flushDayOrderSyncQueue(
  pushFn: (config: DayOrderConfig) => Promise<void>
): Promise<{ syncedCount: number; failed: boolean }> {
  if (inFlightFlush) return inFlightFlush;

  inFlightFlush = (async () => {
    let syncedCount = 0;
    try {
      while (true) {
        const entry = getPendingDayOrderSync();
        if (!entry) break;
        const targetRevision = entry.revision;
        await pushFn(entry.config);
        syncedCount += 1;
        const cleared = markDayOrderSyncCompleted(targetRevision);
        if (cleared) break;
        // A newer offline edit arrived mid-flight; loop once more to sync the latest revision.
      }
      return { syncedCount, failed: false };
    } catch (err) {
      const current = getPendingDayOrderSync();
      if (current) {
        saveSyncQueue({
          dayOrder: {
            ...current,
            lastError: err instanceof Error ? err.message : 'Sync paused until online.',
          },
        });
      }
      return { syncedCount, failed: true };
    } finally {
      inFlightFlush = null;
    }
  })();

  return inFlightFlush;
}
