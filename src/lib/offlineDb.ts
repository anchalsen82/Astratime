import type {
  ClassSession,
  SubjectInfo,
  SubjectKey,
  TimetableMeta,
  WorkingDaysConfig,
} from '../data/timetable';
import type { AlertSettings, ThemePreference } from './alerts';
import type { SavedAcademicCalendar } from './academicCalendar';
import type { AppUpdateConfig } from './appUpdate';
import type { DayOrderConfig } from './dayOrder';
import type { PendingMandatoryUpdate } from './pendingUpdate';

export const OFFLINE_DB_NAME = 'klu-time-offline-db';
const OFFLINE_DB_VERSION = 1;
const STORE_NAME = 'records';

export interface OfflineSnapshot {
  meta: TimetableMeta;
  subjects: Record<SubjectKey, SubjectInfo>;
  schedule: ClassSession[][];
  workingDays: WorkingDaysConfig;
  academicCalendars: SavedAcademicCalendar[];
  dayOrderConfig: DayOrderConfig;
  alertSettings: AlertSettings;
  customNames: Partial<Record<SubjectKey, string>>;
  subjectNotes: Partial<Record<SubjectKey, string>>;
  theme: ThemePreference;
  appUpdateConfig: AppUpdateConfig;
  pendingUpdate: PendingMandatoryUpdate | null;
  requiredVersion: {
    versionName: string;
    versionCode?: number;
    buildId: string;
    builtAt: string;
    source: 'firestore' | 'appUpdate' | 'origin';
    updatedAt: string;
  } | null;
  verifiedBuild?: {
    buildId: string;
    versionName: string;
    builtAt: string;
    verifiedAt: string;
  } | null;
  syncQueue?: unknown;
  lastSyncedAt: string;
}

export type OfflineRecordKey = keyof OfflineSnapshot;

let dbPromise: Promise<IDBDatabase | null> | null = null;

function isIndexedDBAvailable(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
  } catch {
    return false;
  }
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDBAvailable()) {
    return Promise.resolve(null);
  }
  if (dbPromise) {
    return dbPromise;
  }

  dbPromise = new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(OFFLINE_DB_NAME, OFFLINE_DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        dbPromise = null;
        resolve(null);
      };

      request.onblocked = () => {
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

export async function saveOfflineRecord<K extends OfflineRecordKey>(
  key: K,
  value: OfflineSnapshot[K]
): Promise<boolean> {
  const db = await openOfflineDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function saveAllOfflineRecords(snapshot: Partial<OfflineSnapshot>): Promise<boolean> {
  const db = await openOfflineDb();
  if (!db) return false;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const [key, value] of Object.entries(snapshot)) {
        if (value !== undefined) {
          store.put(value, key);
        }
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function loadOfflineRecord<K extends OfflineRecordKey>(
  key: K
): Promise<OfflineSnapshot[K] | null> {
  const db = await openOfflineDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        resolve(req.result !== undefined ? (req.result as OfflineSnapshot[K]) : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadAllOfflineRecords(): Promise<Partial<OfflineSnapshot>> {
  const db = await openOfflineDb();
  if (!db) return {};

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const result: Record<string, unknown> = {};
      const req = store.openCursor();

      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          result[String(cursor.key)] = cursor.value;
          cursor.continue();
        }
      };

      tx.oncomplete = () => resolve(result as Partial<OfflineSnapshot>);
      tx.onerror = () => resolve({});
      tx.onabort = () => resolve({});
    } catch {
      resolve({});
    }
  });
}
