import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDoc,
  getDocFromServer,
  initializeFirestore,
  memoryLocalCache,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  serverTimestamp,
  setDoc,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  sanitizeDayOrderConfig,
  type DayOrderConfig,
} from './dayOrder';
import {
  sanitizeAppUpdateConfig,
  type AppUpdateConfig,
} from './appUpdate';

const app = initializeApp(firebaseConfig);

function createFirestoreInstance() {
  const canUseIndexedDb = typeof window !== 'undefined' && 'indexedDB' in window;
  if (canUseIndexedDb) {
    try {
      return initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
          ignoreUndefinedProperties: true,
          localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
        },
        firebaseConfig.firestoreDatabaseId
      );
    } catch {
      // Fall back to in-memory cache if IndexedDB is unavailable in sandboxed WebViews/iframes
    }
  }
  return initializeFirestore(
    app,
    {
      experimentalForceLongPolling: true,
      ignoreUndefinedProperties: true,
      localCache: memoryLocalCache(),
    },
    firebaseConfig.firestoreDatabaseId
  );
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);

export const BOOTSTRAPPED_ADMIN_EMAIL = 'anchalsen82@gmail.com';
const DAY_ORDER_DOC_PATH = 'settings/dayOrder';
const APP_UPDATE_DOC_PATH = 'settings/appUpdate';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'settings', 'dayOrder'));
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function reconnectFirestoreNetwork(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  try {
    await enableNetwork(db);
  } catch {
    // Firestore reconnects automatically when connectivity stabilizes
  }
}

export function subscribeAuthState(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signOutAdmin(): Promise<void> {
  await signOut(auth);
}

export async function checkIsCloudAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
      return false;
    }
    console.warn(`Could not verify admin membership at ${path}:`, msg);
    return false;
  }
}

export interface RemoteDayOrderPayload {
  config: DayOrderConfig;
  updatedAtIso: string | null;
  updatedBy: string | null;
}

/**
 * Live-subscribes to the shared non-PII /settings/dayOrder document so every user
 * immediately receives Admin updates. Falls back silently to cached localStorage offline.
 */
export function subscribeDayOrderConfig(
  onUpdate: (payload: RemoteDayOrderPayload | null) => void,
  onError?: (error: Error) => void
): () => void {
  const ref = doc(db, 'settings', 'dayOrder');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const data = snap.data() as Partial<DayOrderConfig> & {
        updatedAt?: Timestamp | string | null;
        updatedBy?: string | null;
      };
      let updatedAtIso: string | null = null;
      if (data.updatedAt && typeof data.updatedAt === 'object' && 'toDate' in data.updatedAt) {
        try {
          updatedAtIso = data.updatedAt.toDate().toISOString();
        } catch {
          updatedAtIso = null;
        }
      }
      onUpdate({
        config: sanitizeDayOrderConfig(data),
        updatedAtIso,
        updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : null,
      });
    },
    (error) => {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('unavailable') || msg.includes('offline')) {
        return;
      }
      try {
        handleFirestoreError(error, OperationType.GET, DAY_ORDER_DOC_PATH);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

/**
 * Saves sanitized Continuous Day Order configuration to Firestore (/settings/dayOrder).
 * Strictly enforces Admin auth + blueprint key/type/size validation prior to write.
 */
export async function saveDayOrderConfigToCloud(config: DayOrderConfig): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with an Admin Google account to publish changes to all users.');
  }
  const clean = sanitizeDayOrderConfig(config);
  const payload = {
    enabled: clean.enabled,
    semesterName: clean.semesterName,
    semesterStartDate: clean.semesterStartDate,
    semesterEndDate: clean.semesterEndDate,
    startDayOrder: clean.startDayOrder,
    saturdayDefaultWorking: clean.saturdayDefaultWorking,
    sundayDefaultWorking: clean.sundayDefaultWorking,
    holidays: clean.holidays,
    specialWorkingDays: clean.specialWorkingDays,
    overrides: clean.overrides,
    updatedAt: serverTimestamp(),
    updatedBy: user.uid,
  };

  try {
    await setDoc(doc(db, 'settings', 'dayOrder'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, DAY_ORDER_DOC_PATH);
  }
}

export interface RemoteAppUpdatePayload {
  config: AppUpdateConfig;
  updatedAtIso: string | null;
  updatedBy: string | null;
}

/**
 * Live-subscribes to the shared non-PII /settings/appUpdate document so every student
 * automatically detects new APK releases when opening the app.
 */
export function subscribeAppUpdateConfig(
  onUpdate: (payload: RemoteAppUpdatePayload | null) => void,
  onError?: (error: Error) => void
): () => void {
  const ref = doc(db, 'settings', 'appUpdate');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const data = snap.data() as Partial<AppUpdateConfig> & {
        updatedAt?: Timestamp | string | null;
        updatedBy?: string | null;
      };
      let updatedAtIso: string | null = null;
      if (data.updatedAt && typeof data.updatedAt === 'object' && 'toDate' in data.updatedAt) {
        try {
          updatedAtIso = data.updatedAt.toDate().toISOString();
        } catch {
          updatedAtIso = null;
        }
      }
      onUpdate({
        config: sanitizeAppUpdateConfig(data),
        updatedAtIso,
        updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : null,
      });
    },
    (error) => {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('unavailable') || msg.includes('offline')) {
        return;
      }
      try {
        handleFirestoreError(error, OperationType.GET, APP_UPDATE_DOC_PATH);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

/**
 * Saves sanitized Android APK release metadata to Firestore (/settings/appUpdate).
 * Strictly enforces Admin auth and blueprint constraints prior to write.
 */
export async function saveAppUpdateConfigToCloud(config: AppUpdateConfig): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with an Admin Google account to publish an app update to students.');
  }
  const clean = sanitizeAppUpdateConfig(config);
  const payload = {
    enabled: clean.enabled,
    latestVersionCode: clean.latestVersionCode,
    latestVersionName: clean.latestVersionName,
    downloadUrl: clean.downloadUrl,
    releaseNotes: clean.releaseNotes,
    mandatory: clean.mandatory,
    updatedAt: serverTimestamp(),
    updatedBy: user.uid,
  };

  try {
    await setDoc(doc(db, 'settings', 'appUpdate'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, APP_UPDATE_DOC_PATH);
  }
}

export interface RemotePublishedVersion {
  buildId: string;
  versionName: string;
  builtAt: string;
  updatedAtIso: string | null;
  updatedBy: string | null;
}

const PUBLISHED_VERSION_DOC_PATH = 'settings/publishedVersion';

function parseRemotePublishedVersion(raw: unknown): RemotePublishedVersion | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as {
    buildId?: unknown;
    versionName?: unknown;
    builtAt?: unknown;
    updatedAt?: Timestamp | string | null;
    updatedBy?: unknown;
  };
  if (typeof data.buildId !== 'string' || !data.buildId.trim()) return null;
  let updatedAtIso: string | null = null;
  if (data.updatedAt && typeof data.updatedAt === 'object' && 'toDate' in data.updatedAt) {
    try {
      updatedAtIso = data.updatedAt.toDate().toISOString();
    } catch {
      updatedAtIso = null;
    }
  }
  return {
    buildId: data.buildId.trim().slice(0, 80),
    versionName:
      typeof data.versionName === 'string' && data.versionName.trim()
        ? data.versionName.trim().slice(0, 40)
        : '1.0.0',
    builtAt: typeof data.builtAt === 'string' ? data.builtAt.slice(0, 64) : '',
    updatedAtIso,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : null,
  };
}

function parseRestPublishedVersion(raw: unknown): RemotePublishedVersion | null {
  if (!raw || typeof raw !== 'object') return null;
  const fields = (raw as { fields?: Record<string, { stringValue?: string; timestampValue?: string }> })
    .fields;
  if (!fields || typeof fields !== 'object') return null;
  const buildId = fields.buildId?.stringValue?.trim();
  if (!buildId) return null;
  return {
    buildId: buildId.slice(0, 80),
    versionName: fields.versionName?.stringValue?.trim().slice(0, 40) || '1.0.0',
    builtAt: fields.builtAt?.stringValue?.slice(0, 64) || '',
    updatedAtIso: fields.updatedAt?.timestampValue || null,
    updatedBy: fields.updatedBy?.stringValue || null,
  };
}

/** Fetches the latest published build version from Firestore without triggering WebChannel 10s timeouts. */
export async function fetchPublishedVersionFromCloud(): Promise<RemotePublishedVersion | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  // Prefer direct REST fetch (fast, uncached, immune to WebChannel streaming hangs)
  const controller = new AbortController();
  const timer = typeof window !== 'undefined' ? window.setTimeout(() => controller.abort(), 4000) : null;
  try {
    const restUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(
      firebaseConfig.firestoreDatabaseId
    )}/documents/settings/publishedVersion?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const res = await fetch(restUrl, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (res.ok) {
      const json = await res.json();
      return parseRestPublishedVersion(json);
    }
    if (res.status === 404) {
      return null;
    }
  } catch {
    // Fall back to Firestore SDK read below
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
  }

  try {
    const snap = await getDoc(doc(db, 'settings', 'publishedVersion'));
    if (!snap.exists()) return null;
    return parseRemotePublishedVersion(snap.data());
  } catch {
    return null;
  }
}

/** Live-subscribes to /settings/publishedVersion so open apps lock immediately on new publishes. */
export function subscribePublishedVersion(
  onUpdate: (payload: RemotePublishedVersion | null) => void
): () => void {
  const ref = doc(db, 'settings', 'publishedVersion');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(parseRemotePublishedVersion(snap.data()));
    },
    () => {
      // ignore offline/transient snapshot notices; never clear pending updates on error
    }
  );
}

/**
 * Automatically publishes the running build version to Firestore (/settings/publishedVersion)
 * when a verified Admin opens a newly published build. Strictly guarded by Admin auth + rules.
 */
export async function publishLatestVersionToCloud(manifest: {
  buildId: string;
  versionName: string;
  builtAt: string;
}): Promise<boolean> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return false;
  const cleanBuildId = manifest.buildId.trim().slice(0, 80);
  if (!cleanBuildId || cleanBuildId === 'dev' || !/^[a-zA-Z0-9._-]+$/.test(cleanBuildId)) {
    return false;
  }

  const payload = {
    buildId: cleanBuildId,
    versionName: (manifest.versionName || '1.0.0').trim().slice(0, 40),
    builtAt: (manifest.builtAt || new Date().toISOString()).slice(0, 64),
    updatedAt: serverTimestamp(),
    updatedBy: user.uid,
  };

  try {
    await setDoc(doc(db, 'settings', 'publishedVersion'), payload);
    return true;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (!msg.includes('permission-denied') && !msg.includes('Missing or insufficient permissions')) {
      console.warn(`Could not sync ${PUBLISHED_VERSION_DOC_PATH}:`, msg);
    }
    return false;
  }
}


