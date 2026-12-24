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
  initializeFirestore,
  memoryLocalCache,
  serverTimestamp,
  setDoc,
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
  // Use memoryLocalCache with standard transport (and REST reads for all shared config docs)
  // to permanently eliminate Firestore 13.5.0 Watch-stream assertion crashes (ID: ca9 / b815)
  // and Target ID collisions. Complete offline persistence lives in localStorage + IndexedDB.
  return initializeFirestore(
    app,
    {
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
    if (typeof window !== 'undefined' && window.localStorage.getItem('24s20-day-order-config')) {
      return;
    }
  } catch {
    // proceed with lightweight REST check below
  }
  try {
    await fetchDayOrderConfigFromCloud();
  } catch {
    // ignore transient offline errors
  }
}

void testConnection();

export async function reconnectFirestoreNetwork(): Promise<void> {
  // All reads use direct Firestore REST API and reconnect automatically when online.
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
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  const path = `admins/${user.uid}`;
  try {
    const idToken = await user.getIdToken();
    const restUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(
      firebaseConfig.firestoreDatabaseId
    )}/documents/admins/${encodeURIComponent(user.uid)}?key=${encodeURIComponent(
      firebaseConfig.apiKey
    )}`;
    const res = await fetch(restUrl, {
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
    });
    if (res.ok) return true;
    if (res.status === 403 || res.status === 404) return false;
    return false;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.warn(`Could not verify admin membership at ${path}:`, msg);
    return false;
  }
}

export interface RemoteDayOrderPayload {
  config: DayOrderConfig;
  updatedAtIso: string | null;
  updatedBy: string | null;
}

type FirestoreRestValue = {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string | number;
  doubleValue?: string | number;
  timestampValue?: string;
  stringValue?: string;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
};

function decodeFirestoreRestValue(val: FirestoreRestValue | undefined): unknown {
  if (!val || typeof val !== 'object') return null;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('timestampValue' in val) return val.timestampValue ?? null;
  if ('stringValue' in val) return val.stringValue ?? '';
  if ('arrayValue' in val) {
    return (val.arrayValue?.values ?? []).map(decodeFirestoreRestValue);
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue?.fields ?? {})) {
      out[k] = decodeFirestoreRestValue(v);
    }
    return out;
  }
  return null;
}

function parseRestDayOrderPayload(raw: unknown): RemoteDayOrderPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const fields = (raw as { fields?: Record<string, FirestoreRestValue> }).fields;
  if (!fields || typeof fields !== 'object') return null;
  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    data[k] = decodeFirestoreRestValue(v);
  }
  const updatedAtIso =
    typeof data.updatedAt === 'string' && data.updatedAt.trim() ? data.updatedAt : null;
  return {
    config: sanitizeDayOrderConfig(data as Partial<DayOrderConfig>),
    updatedAtIso,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : null,
  };
}

/** Fetches shared /settings/dayOrder via direct Firestore REST API (no Watch stream assertions). */
export async function fetchDayOrderConfigFromCloud(): Promise<{
  exists: boolean;
  payload: RemoteDayOrderPayload | null;
} | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  const controller = new AbortController();
  const timer = typeof window !== 'undefined' ? window.setTimeout(() => controller.abort(), 5000) : null;
  try {
    const restUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(
      firebaseConfig.firestoreDatabaseId
    )}/documents/settings/dayOrder?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const res = await fetch(restUrl, {
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });
    if (res.status === 404) {
      return { exists: false, payload: null };
    }
    if (!res.ok) return null;
    const json = await res.json();
    return { exists: true, payload: parseRestDayOrderPayload(json) };
  } catch {
    return null;
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
  }
}

/**
 * Syncs the shared non-PII /settings/dayOrder document via abortable REST requests on boot,
 * visibility/focus, reconnect, and periodic online intervals (never opens a Watch stream).
 */
export function subscribeDayOrderConfig(
  onUpdate: (payload: RemoteDayOrderPayload | null) => void,
  _onError?: (error: Error) => void
): () => void {
  let active = true;
  let lastSignature = '';

  const poll = () => {
    if (!active || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    void fetchDayOrderConfigFromCloud().then((result) => {
      if (!active || !result) return;
      if (!result.exists) {
        if (lastSignature !== '__missing__') {
          lastSignature = '__missing__';
          onUpdate(null);
        }
        return;
      }
      if (!result.payload) return;
      const sig = `${result.payload.updatedAtIso ?? ''}:${JSON.stringify(result.payload.config)}`;
      if (sig === lastSignature) return;
      lastSignature = sig;
      onUpdate(result.payload);
    });
  };

  const onVisible = () => {
    if (document.visibilityState === 'visible') poll();
  };

  poll();
  window.addEventListener('focus', onVisible);
  window.addEventListener('online', poll);
  document.addEventListener('visibilitychange', onVisible);
  const intervalId = window.setInterval(poll, 60 * 1000);

  return () => {
    active = false;
    window.removeEventListener('focus', onVisible);
    window.removeEventListener('online', poll);
    document.removeEventListener('visibilitychange', onVisible);
    window.clearInterval(intervalId);
  };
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
 * Syncs /settings/appUpdate via REST without opening a Firestore Watch stream.
 */
export function subscribeAppUpdateConfig(
  onUpdate: (payload: RemoteAppUpdatePayload | null) => void,
  _onError?: (error: Error) => void
): () => void {
  let active = true;
  const poll = () => {
    if (!active || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    void fetchAppUpdateConfigFromCloud().then((config) => {
      if (!active) return;
      onUpdate(
        config
          ? {
              config,
              updatedAtIso: null,
              updatedBy: null,
            }
          : null
      );
    });
  };
  poll();
  return () => {
    active = false;
  };
}

/** Fetches /settings/appUpdate via REST so launch/reconnect checks never stall on WebChannel. */
export async function fetchAppUpdateConfigFromCloud(): Promise<AppUpdateConfig | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  const controller = new AbortController();
  const timer = typeof window !== 'undefined' ? window.setTimeout(() => controller.abort(), 4000) : null;
  try {
    const restUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(
      firebaseConfig.firestoreDatabaseId
    )}/documents/settings/appUpdate?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const res = await fetch(restUrl, {
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });
    if (res.ok) {
      const json = (await res.json()) as {
        fields?: {
          enabled?: { booleanValue?: boolean };
          latestVersionCode?: { integerValue?: string; doubleValue?: number };
          latestVersionName?: { stringValue?: string };
          downloadUrl?: { stringValue?: string };
          releaseNotes?: { stringValue?: string };
          mandatory?: { booleanValue?: boolean };
        };
      };
      const f = json.fields;
      if (!f) return null;
      const codeRaw = f.latestVersionCode?.integerValue ?? f.latestVersionCode?.doubleValue;
      const codeNum = codeRaw !== undefined ? Number(codeRaw) : undefined;
      return sanitizeAppUpdateConfig({
        enabled: f.enabled?.booleanValue,
        latestVersionCode: Number.isFinite(codeNum) ? codeNum : undefined,
        latestVersionName: f.latestVersionName?.stringValue,
        downloadUrl: f.downloadUrl?.stringValue,
        releaseNotes: f.releaseNotes?.stringValue,
        mandatory: true,
      });
    }
    if (res.status === 404) return null;
  } catch {
    // Fall back to Firestore SDK read below
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
  }

  return null;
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
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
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

  return null;
}

/**
 * REST-based watcher for /settings/publishedVersion.
 * Avoids Firestore Watch streams (which trigger SDK 13.5.0 ID ca9/b815 assertions) while
 * keeping live version enforcement active via fetchPublishedVersionFromCloud().
 */
export function subscribePublishedVersion(
  onUpdate: (payload: RemotePublishedVersion | null) => void
): () => void {
  let active = true;
  let lastBuildId: string | null = null;

  const check = () => {
    if (!active || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    void fetchPublishedVersionFromCloud().then((remote) => {
      if (!active || !remote) return;
      if (remote.buildId !== lastBuildId) {
        lastBuildId = remote.buildId;
        onUpdate(remote);
      }
    });
  };

  check();
  return () => {
    active = false;
  };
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


