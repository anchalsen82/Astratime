import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isUpdateAvailable,
  loadCachedAppUpdateConfig,
  saveCachedAppUpdateConfig,
  type AppUpdateConfig,
  type InstalledAppVersion,
} from '../lib/appUpdate';
import {
  fetchPublishedVersionFromCloud,
  publishLatestVersionToCloud,
  subscribeAppUpdateConfig,
  subscribePublishedVersion,
  type RemotePublishedVersion,
} from '../lib/firebase';
import {
  getNativeAppInfo,
  isNativeAndroid,
  setNativeUpdateLock,
  startNativeAppUpdate,
  subscribeNativeUpdateProgress,
  type NativeUpdateProgressEvent,
} from '../lib/nativeBridge';
import {
  SW_UPDATE_PLACEHOLDER_VERSION,
  hydratePendingUpdateFromIdb,
  isSamePendingTarget,
  loadPendingUpdate,
  savePendingUpdate,
  type PendingMandatoryUpdate,
} from '../lib/pendingUpdate';
import {
  CURRENT_BUILD_ID,
  CURRENT_BUILD_TIME,
  CURRENT_VERSION_NAME,
  JUST_UPDATED_SESSION_KEY,
  applyWebAppUpdate,
  fetchLatestWebVersion,
  hasSwRefreshDetected,
  isNewerWebBuild,
  isRunningBuildVerified,
  isStrictlyNewerTimestamp,
  pickNewestManifest,
  triggerServiceWorkerUpdateCheck,
  type WebUpdateProgress,
  type WebVersionManifest,
} from '../lib/webAppUpdate';

const STALE_ATTEMPT_ERROR =
  'The previous update did not finish loading. Check your connection and tap Retry Update.';

const DEFAULT_WEB_RETRY_ERROR =
  'Update failed. Check your connection and tap Retry Update.';

const OFFLINE_PENDING_MESSAGE =
  "You're offline. Connect to Wi-Fi or mobile data to download and install the required update.";

function remoteToManifest(remote: RemotePublishedVersion | null): WebVersionManifest | null {
  if (!remote || !remote.buildId || remote.buildId === 'dev') return null;
  return {
    buildId: remote.buildId,
    versionName: remote.versionName || 'latest',
    builtAt: remote.builtAt || remote.updatedAtIso || '',
    source: 'firestore',
  };
}

function isPreviewOrLocalHost(): boolean {
  if (typeof window === 'undefined') return true;
  const host = window.location.hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.startsWith('ais-dev-')
  );
}

function normalizeInitialPending(): PendingMandatoryUpdate | null {
  const stored = loadPendingUpdate();
  if (!stored) return null;

  const isNative = isNativeAndroid();

  if (stored.kind === 'web') {
    if (isNative) return null;

    if (
      stored.targetVersion !== SW_UPDATE_PLACEHOLDER_VERSION &&
      isRunningBuildVerified(CURRENT_BUILD_ID, stored.targetVersion)
    ) {
      if (stored.status === 'updating') {
        const verifying: PendingMandatoryUpdate = {
          ...stored,
          status: 'pending',
          currentVersion: CURRENT_BUILD_ID,
          lastError: null,
        };
        savePendingUpdate(verifying);
        return verifying;
      }
      return stored;
    }

    if (stored.status === 'updating') {
      const failed: PendingMandatoryUpdate = {
        ...stored,
        status: 'failed',
        currentVersion: CURRENT_BUILD_ID,
        lastError: stored.lastError || STALE_ATTEMPT_ERROR,
      };
      savePendingUpdate(failed);
      return failed;
    }

    return stored;
  }

  if (!isNative) return null;
  const installed = getNativeAppInfo();
  if (
    stored.targetVersionCode !== undefined &&
    installed.versionCode >= stored.targetVersionCode
  ) {
    savePendingUpdate(null);
    return null;
  }

  if (stored.status === 'updating') {
    const failed: PendingMandatoryUpdate = {
      ...stored,
      status: 'failed',
      currentVersion: installed.versionName,
      lastError: stored.lastError || STALE_ATTEMPT_ERROR,
    };
    savePendingUpdate(failed);
    return failed;
  }

  return stored;
}

export interface MandatoryUpdateController {
  pendingUpdate: PendingMandatoryUpdate | null;
  isCheckingBootVersion: boolean;
  installedAppVersion: InstalledAppVersion;
  appUpdateConfig: AppUpdateConfig;
  updateProgress: NativeUpdateProgressEvent | null;
  latestWebManifest: WebVersionManifest | null;
  isWebUpdating: boolean;
  webUpdateProgress: WebUpdateProgress | null;
  webUpdateServerUnavailable: boolean;
  webUpdateError: string | null;
  shouldShowNativeUpdateModal: boolean;
  shouldShowWebUpdateModal: boolean;
  showUpdateComplete: boolean;
  isMandatoryUpdateBlocking: boolean;
  handleNativeUpdateNow: () => void;
  handleWebUpdateNow: () => void;
  handleContinueWithoutUpdateServer: () => void;
}

export function useMandatoryUpdate(options?: {
  isCloudAdmin?: boolean;
  isOnline?: boolean;
}): MandatoryUpdateController {
  const isNative = isNativeAndroid();
  const isCloudAdmin = Boolean(options?.isCloudAdmin);
  const isOnline = options?.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);

  const [installedAppVersion, setInstalledAppVersion] = useState<InstalledAppVersion>(() =>
    getNativeAppInfo()
  );
  const [appUpdateConfig, setAppUpdateConfig] = useState<AppUpdateConfig>(() =>
    loadCachedAppUpdateConfig()
  );
  const [updateProgress, setUpdateProgress] = useState<NativeUpdateProgressEvent | null>(null);
  const [pendingUpdate, setPendingUpdate] = useState<PendingMandatoryUpdate | null>(() =>
    normalizeInitialPending()
  );
  const [isWebUpdating, setIsWebUpdating] = useState(false);
  const [webUpdateProgress, setWebUpdateProgress] = useState<WebUpdateProgress | null>(null);
  const [webUpdateServerUnavailable, setWebUpdateServerUnavailable] = useState(false);
  const [serverBypassedForSession, setServerBypassedForSession] = useState(false);
  const [showUpdateComplete, setShowUpdateComplete] = useState(false);

  // Block student dashboard on launch until initial IDB hydration + backend check completes.
  const [isCheckingBootVersion, setIsCheckingBootVersion] = useState<boolean>(() => {
    if (!pendingUpdate) return true;
    if (
      !isNative &&
      pendingUpdate.kind === 'web' &&
      pendingUpdate.status !== 'updating' &&
      pendingUpdate.targetVersion !== SW_UPDATE_PLACEHOLDER_VERSION &&
      isRunningBuildVerified(CURRENT_BUILD_ID, pendingUpdate.targetVersion)
    ) {
      return true;
    }
    // Already know an update is pending and blocking — show the mandatory screen immediately.
    return false;
  });

  const pendingRef = useRef<PendingMandatoryUpdate | null>(pendingUpdate);
  const isWebUpdatingRef = useRef<boolean>(false);
  const appUpdateConfigRef = useRef<AppUpdateConfig>(appUpdateConfig);
  const installedRef = useRef<InstalledAppVersion>(installedAppVersion);
  const syncedCloudBuildRef = useRef<string | null>(null);
  const latestCloudVersionRef = useRef<RemotePublishedVersion | null>(null);
  const lastSwCheckAtRef = useRef<number>(0);
  const ignoredCloudBuildIdRef = useRef<string | null>(null);

  useEffect(() => {
    isWebUpdatingRef.current = isWebUpdating;
  }, [isWebUpdating]);

  const commitPending = useCallback((next: PendingMandatoryUpdate | null) => {
    pendingRef.current = next;
    setPendingUpdate(next);
    savePendingUpdate(next);
  }, []);

  const triggerUpdateCompleteCelebration = useCallback(() => {
    setShowUpdateComplete(true);
  }, []);

  useEffect(() => {
    if (!showUpdateComplete) return;
    const timer = window.setTimeout(() => {
      setShowUpdateComplete(false);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [showUpdateComplete]);

  const consumeJustUpdatedFlag = useCallback((verifiedBuildId?: string): boolean => {
    if (typeof window === 'undefined') return false;
    try {
      const flagged = window.sessionStorage.getItem(JUST_UPDATED_SESSION_KEY);
      if (!flagged) return false;
      const matches =
        !verifiedBuildId ||
        flagged === 'latest' ||
        flagged === verifiedBuildId ||
        isRunningBuildVerified(CURRENT_BUILD_ID, flagged);
      if (matches) {
        window.sessionStorage.removeItem(JUST_UPDATED_SESSION_KEY);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    appUpdateConfigRef.current = appUpdateConfig;
  }, [appUpdateConfig]);

  useEffect(() => {
    installedRef.current = installedAppVersion;
  }, [installedAppVersion]);

  const applyManifestDecision = useCallback(
    (manifest: WebVersionManifest | null, verifiedFromBackend: boolean) => {
      if (isNative) return;
      if (!manifest) return;

      const latestPending = pendingRef.current;

      if (isNewerWebBuild(CURRENT_BUILD_ID, manifest.buildId)) {
        // Ignore a stale Firestore record that is strictly older than our running build
        if (
          manifest.source === 'firestore' &&
          CURRENT_BUILD_TIME &&
          manifest.builtAt &&
          !isStrictlyNewerTimestamp(manifest.builtAt, CURRENT_BUILD_TIME)
        ) {
          return;
        }

        if (isSamePendingTarget(latestPending, 'web', manifest.buildId)) {
          if (
            latestPending &&
            (latestPending.versionName !== manifest.versionName ||
              latestPending.builtAt !== manifest.builtAt)
          ) {
            commitPending({
              ...latestPending,
              versionName: manifest.versionName,
              builtAt: manifest.builtAt,
            });
          }
          return;
        }

        commitPending({
          kind: 'web',
          status: 'pending',
          currentVersion: CURRENT_BUILD_ID,
          targetVersion: manifest.buildId,
          versionName: manifest.versionName,
          builtAt: manifest.builtAt,
          detectedAt: new Date().toISOString(),
          lastAttemptAt: null,
          attemptCount: 0,
          lastError: null,
        });
        return;
      }

      // NEVER clear while an update download/install is actively in progress!
      if (isWebUpdatingRef.current || latestPending?.status === 'updating') {
        return;
      }

      // Only clear pending update when online backend verification confirms we are ACTUALLY
      // running the latest build served by this origin.
      if (verifiedFromBackend && latestPending?.kind === 'web') {
        const isAuthoritativeOriginCheck =
          manifest.source === 'api' || manifest.source === 'manifest';
        const targetMatchesRunning =
          isAuthoritativeOriginCheck ||
          latestPending.targetVersion === SW_UPDATE_PLACEHOLDER_VERSION ||
          isRunningBuildVerified(CURRENT_BUILD_ID, latestPending.targetVersion);
        const backendMatchesRunning =
          isRunningBuildVerified(CURRENT_BUILD_ID, manifest.buildId) ||
          CURRENT_BUILD_ID === 'dev';

        if (targetMatchesRunning && backendMatchesRunning) {
          commitPending(null);
          setIsWebUpdating(false);
          setWebUpdateProgress(null);
          if (consumeJustUpdatedFlag(manifest.buildId)) {
            triggerUpdateCompleteCelebration();
          }
        }
      }
    },
    [commitPending, consumeJustUpdatedFlag, isNative, triggerUpdateCompleteCelebration]
  );

  // Automatically sync a newer running build into centralized Firestore /settings/publishedVersion
  // ONLY when a verified Admin opens a true production published build (never from dev/preview!).
  useEffect(() => {
    if (!isCloudAdmin || isNative) return;
    if (!import.meta.env.PROD || isPreviewOrLocalHost()) return;
    if (CURRENT_BUILD_ID === 'dev' || syncedCloudBuildRef.current === CURRENT_BUILD_ID) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    const remote = latestCloudVersionRef.current;
    if (remote && remote.buildId === CURRENT_BUILD_ID) {
      syncedCloudBuildRef.current = CURRENT_BUILD_ID;
      return;
    }

    const shouldPublish =
      !remote ||
      (CURRENT_BUILD_TIME &&
        (!remote.builtAt || isStrictlyNewerTimestamp(CURRENT_BUILD_TIME, remote.builtAt)));

    if (!shouldPublish) return;

    syncedCloudBuildRef.current = CURRENT_BUILD_ID;
    void publishLatestVersionToCloud({
      buildId: CURRENT_BUILD_ID,
      versionName: CURRENT_VERSION_NAME,
      builtAt: CURRENT_BUILD_TIME || new Date().toISOString(),
    }).then((ok) => {
      if (!ok) {
        syncedCloudBuildRef.current = null;
      }
    });
  }, [isCloudAdmin, isNative]);

  const syncNativePendingState = useCallback(
    (installed: InstalledAppVersion, config: AppUpdateConfig) => {
      if (!isNative) return;
      const currentPending = pendingRef.current;

      if (isUpdateAvailable(installed, config)) {
        if (
          isSamePendingTarget(
            currentPending,
            'native',
            config.latestVersionName,
            config.latestVersionCode
          )
        ) {
          return;
        }

        commitPending({
          kind: 'native',
          status: 'pending',
          currentVersion: installed.versionName,
          targetVersion: config.latestVersionName,
          targetVersionCode: config.latestVersionCode,
          versionName: config.latestVersionName,
          builtAt: '',
          releaseNotes: config.releaseNotes,
          detectedAt: new Date().toISOString(),
          lastAttemptAt: null,
          attemptCount: 0,
          lastError: null,
        });
        return;
      }

      if (
        currentPending?.kind === 'native' &&
        currentPending.targetVersionCode !== undefined &&
        installed.versionCode >= currentPending.targetVersionCode
      ) {
        commitPending(null);
        triggerUpdateCompleteCelebration();
      }
    },
    [commitPending, isNative, triggerUpdateCompleteCelebration]
  );

  // Run centralized backend version check (Firestore + /api/version + /version.json)
  const runWebVersionCheck = useCallback(async () => {
    if (isNative) return;

    // Never falsely mark an update completed while offline!
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }

    const nowMs = Date.now();
    if (nowMs - lastSwCheckAtRef.current >= 45_000) {
      lastSwCheckAtRef.current = nowMs;
      void triggerServiceWorkerUpdateCheck();
    }

    const [backendManifest, cloudVersion] = await Promise.all([
      fetchLatestWebVersion(),
      fetchPublishedVersionFromCloud(),
    ]);

    if (cloudVersion) {
      latestCloudVersionRef.current = cloudVersion;
    }

    // Prefer this origin's live /api/version or /version.json as authoritative so a stale
    // or dev-only Firestore build ID can NEVER trap published users in an infinite Retry loop.
    if (backendManifest) {
      ignoredCloudBuildIdRef.current = null;
      setWebUpdateServerUnavailable(false);
      setServerBypassedForSession(false);
      applyManifestDecision(backendManifest, true);
      return;
    }

    const cloudManifest = remoteToManifest(cloudVersion);
    if (!cloudManifest) return;
    if (ignoredCloudBuildIdRef.current && cloudManifest.buildId === ignoredCloudBuildIdRef.current) {
      return;
    }

    applyManifestDecision(pickNewestManifest([cloudManifest]), true);
  }, [applyManifestDecision, isNative]);

  // STRICT PRE-DASHBOARD BOOT CHECK: hydrate IndexedDB + check centralized backend BEFORE dashboard renders
  useEffect(() => {
    let active = true;

    const runBootGate = async () => {
      try {
        const hydrated = await hydratePendingUpdateFromIdb();
        if (!active) return;

        if (hydrated) {
          if (isNative && hydrated.kind === 'native') {
            const installed = getNativeAppInfo();
            setInstalledAppVersion(installed);
            if (
              hydrated.targetVersionCode !== undefined &&
              installed.versionCode >= hydrated.targetVersionCode &&
              !isUpdateAvailable(installed, appUpdateConfigRef.current)
            ) {
              commitPending(null);
              triggerUpdateCompleteCelebration();
            } else {
              commitPending(
                hydrated.status === 'updating'
                  ? {
                      ...hydrated,
                      status: 'failed',
                      currentVersion: installed.versionName,
                      lastError: hydrated.lastError || STALE_ATTEMPT_ERROR,
                    }
                  : hydrated
              );
              return;
            }
          } else if (!isNative && hydrated.kind === 'web') {
            if (
              hydrated.targetVersion !== SW_UPDATE_PLACEHOLDER_VERSION &&
              isRunningBuildVerified(CURRENT_BUILD_ID, hydrated.targetVersion)
            ) {
              if (hydrated.status === 'updating') {
                commitPending({
                  ...hydrated,
                  status: 'pending',
                  currentVersion: CURRENT_BUILD_ID,
                  lastError: null,
                });
              }
              // Keep pending until online backend confirms no even newer version exists
              if (navigator.onLine !== false) {
                await Promise.race([
                  runWebVersionCheck(),
                  new Promise<void>((r) => window.setTimeout(r, 8000)),
                ]);
              }
            } else {
              const existing = pendingRef.current;
              if (!existing || existing.targetVersion === SW_UPDATE_PLACEHOLDER_VERSION) {
                commitPending(
                  hydrated.status === 'updating'
                    ? {
                        ...hydrated,
                        status: 'failed',
                        currentVersion: CURRENT_BUILD_ID,
                        lastError: hydrated.lastError || STALE_ATTEMPT_ERROR,
                      }
                    : hydrated
                );
              }
              if (navigator.onLine === false) {
                return;
              }
            }
          }
        }

        // Check centralized backend before revealing the dashboard (allow slower mobile networks to resolve)
        if (!isNative && navigator.onLine !== false) {
          await Promise.race([
            runWebVersionCheck(),
            new Promise<void>((r) => window.setTimeout(r, 8000)),
          ]);
        }
      } finally {
        if (active) {
          setIsCheckingBootVersion(false);
        }
      }
    };

    void runBootGate();
    return () => {
      active = false;
    };
  }, [commitPending, isNative, runWebVersionCheck]);

  // Native Android: live Firestore /settings/appUpdate subscription
  useEffect(() => {
    if (!isNative) return;
    syncNativePendingState(getNativeAppInfo(), appUpdateConfigRef.current);

    const unsubscribe = subscribeAppUpdateConfig(
      (payload) => {
        if (!payload) return;
        const nextConfig = payload.config;
        appUpdateConfigRef.current = nextConfig;
        setAppUpdateConfig(nextConfig);
        saveCachedAppUpdateConfig(nextConfig);
        const installed = getNativeAppInfo();
        installedRef.current = installed;
        setInstalledAppVersion(installed);
        syncNativePendingState(installed, nextConfig);
      },
      (err) => {
        console.warn('App update sync notice:', err.message);
      }
    );
    return unsubscribe;
  }, [isNative, syncNativePendingState]);

  // Native Android: download/install progress listener
  useEffect(() => {
    if (!isNative) return;
    return subscribeNativeUpdateProgress((event) => {
      setUpdateProgress(event);
      if (event.status === 'error') {
        const current = pendingRef.current;
        if (current?.kind === 'native') {
          commitPending({
            ...current,
            status: 'failed',
            lastError: event.message || 'Update failed. Tap Retry Update.',
          });
        }
      } else if (event.status === 'permission_required' || event.status === 'ready_to_install') {
        const installed = getNativeAppInfo();
        setInstalledAppVersion(installed);
        syncNativePendingState(installed, appUpdateConfigRef.current);
      }
    });
  }, [commitPending, isNative, syncNativePendingState]);

  // Native Android: refresh installed version on focus/visibility
  useEffect(() => {
    if (!isNative) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') {
        const installed = getNativeAppInfo();
        setInstalledAppVersion(installed);
        syncNativePendingState(installed, appUpdateConfigRef.current);
      }
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [isNative, syncNativePendingState]);

  // Web/PWA: live Firestore subscription to /settings/publishedVersion + focus/online/periodic checks
  useEffect(() => {
    if (isNative) return;
    let active = true;

    const unsubscribeCloud = subscribePublishedVersion((remote) => {
      if (!active || !remote) return;
      latestCloudVersionRef.current = remote;
      // Re-verify against this origin's live /api/version & /version.json instead of blindly
      // locking to a Firestore buildId that may belong to another environment (e.g. dev preview).
      void runWebVersionCheck();
    });

    const check = () => {
      if (!active) return;
      void runWebVersionCheck();
    };

    const onNeedRefresh = () => {
      if (!active) return;
      const existing = pendingRef.current;
      if (!existing && CURRENT_BUILD_ID !== 'dev') {
        commitPending({
          kind: 'web',
          status: 'pending',
          currentVersion: CURRENT_BUILD_ID,
          targetVersion: SW_UPDATE_PLACEHOLDER_VERSION,
          versionName: 'latest',
          builtAt: '',
          detectedAt: new Date().toISOString(),
          lastAttemptAt: null,
          attemptCount: 0,
          lastError: null,
        });
      }
      check();
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        check();
      }
    };

    if (hasSwRefreshDetected()) {
      onNeedRefresh();
    }

    window.addEventListener('pwa-need-refresh', onNeedRefresh);
    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('online', check);
    const intervalId = window.setInterval(check, 15 * 1000);

    return () => {
      active = false;
      unsubscribeCloud();
      window.removeEventListener('pwa-need-refresh', onNeedRefresh);
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('online', check);
      window.clearInterval(intervalId);
    };
  }, [applyManifestDecision, commitPending, isNative, runWebVersionCheck]);

  const handleWebUpdateNow = useCallback(() => {
    const current = pendingRef.current;
    const baseRecord: PendingMandatoryUpdate =
      current && current.kind === 'web'
        ? current
        : {
            kind: 'web',
            status: 'pending',
            currentVersion: CURRENT_BUILD_ID,
            targetVersion: SW_UPDATE_PLACEHOLDER_VERSION,
            versionName: 'latest',
            builtAt: '',
            detectedAt: new Date().toISOString(),
            lastAttemptAt: null,
            attemptCount: 0,
            lastError: null,
          };

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      commitPending({
        ...baseRecord,
        status: 'failed',
        lastAttemptAt: new Date().toISOString(),
        attemptCount: baseRecord.attemptCount + 1,
        lastError: OFFLINE_PENDING_MESSAGE,
      });
      setIsWebUpdating(false);
      setWebUpdateProgress(null);
      setWebUpdateServerUnavailable(false);
      return;
    }

    const attempting: PendingMandatoryUpdate = {
      ...baseRecord,
      status: 'updating',
      lastAttemptAt: new Date().toISOString(),
      attemptCount: baseRecord.attemptCount + 1,
      lastError: null,
    };
    commitPending(attempting);
    isWebUpdatingRef.current = true;
    setIsWebUpdating(true);
    setWebUpdateServerUnavailable(false);
    setWebUpdateProgress({
      stage: 'checking',
      progress: 5,
      downloadedBytes: 0,
      totalBytes: 0,
      message: 'Checking latest version…',
    });

    void applyWebAppUpdate(baseRecord.targetVersion, (p) => {
      setWebUpdateProgress(p);
    })
      .then((result) => {
        const targetManifest = result.verifiedManifest;
        const resolvedTarget = targetManifest?.buildId || attempting.targetVersion;
        const resolvedName = targetManifest?.versionName || attempting.versionName;
        const resolvedBuiltAt = targetManifest?.builtAt || attempting.builtAt;

        if (!result.ok) {
          isWebUpdatingRef.current = false;
          setIsWebUpdating(false);
          setWebUpdateProgress(null);
          setWebUpdateServerUnavailable(Boolean(result.serverUnavailable));
          commitPending({
            ...attempting,
            targetVersion: resolvedTarget,
            versionName: resolvedName,
            builtAt: resolvedBuiltAt,
            status: 'failed',
            lastError: result.error || DEFAULT_WEB_RETRY_ERROR,
          });
          return;
        }

        if (result.alreadyLatest) {
          if (attempting.targetVersion && attempting.targetVersion !== SW_UPDATE_PLACEHOLDER_VERSION) {
            ignoredCloudBuildIdRef.current = attempting.targetVersion;
          }
          isWebUpdatingRef.current = false;
          setIsWebUpdating(false);
          setWebUpdateProgress(null);
          setWebUpdateServerUnavailable(false);
          setServerBypassedForSession(false);
          commitPending(null);
          return;
        }

        commitPending({
          ...attempting,
          targetVersion: resolvedTarget,
          versionName: resolvedName,
          builtAt: resolvedBuiltAt,
          status: 'updating',
          lastError: null,
        });
      })
      .catch(() => {
        isWebUpdatingRef.current = false;
        setIsWebUpdating(false);
        setWebUpdateProgress(null);
        setWebUpdateServerUnavailable(true);
        commitPending({
          ...attempting,
          status: 'failed',
          lastError: DEFAULT_WEB_RETRY_ERROR,
        });
      });
  }, [commitPending]);

  const handleContinueWithoutUpdateServer = useCallback(() => {
    // Only permit temporary session continuation when the update server itself is unreachable.
    // Never clear the persistent pending update so the next launch checks again automatically.
    if (!webUpdateServerUnavailable) return;
    setServerBypassedForSession(true);
  }, [webUpdateServerUnavailable]);

  const shouldShowNativeUpdateModal =
    isNative &&
    (isUpdateAvailable(installedAppVersion, appUpdateConfig) ||
      (pendingUpdate?.kind === 'native' &&
        pendingUpdate.targetVersionCode !== undefined &&
        installedAppVersion.versionCode < pendingUpdate.targetVersionCode));

  const shouldShowWebUpdateModal =
    !isNative &&
    !serverBypassedForSession &&
    (isWebUpdating ||
      (pendingUpdate?.kind === 'web' &&
        (pendingUpdate.status === 'updating' ||
          pendingUpdate.targetVersion === SW_UPDATE_PLACEHOLDER_VERSION ||
          !isRunningBuildVerified(CURRENT_BUILD_ID, pendingUpdate.targetVersion))));

  const isMandatoryUpdateBlocking = Boolean(
    shouldShowNativeUpdateModal || shouldShowWebUpdateModal
  );

  // Lock native Android hardware/gesture back button during boot check AND mandatory update screen
  useEffect(() => {
    setNativeUpdateLock(isMandatoryUpdateBlocking || isCheckingBootVersion);
    return () => {
      setNativeUpdateLock(false);
    };
  }, [isCheckingBootVersion, isMandatoryUpdateBlocking]);

  const handleNativeUpdateNow = useCallback(() => {
    if (!shouldShowNativeUpdateModal) return;
    if (!isNative) return;

    const current = pendingRef.current;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setUpdateProgress({
        status: 'error',
        progress: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        message: OFFLINE_PENDING_MESSAGE,
      });
      if (current?.kind === 'native') {
        commitPending({
          ...current,
          status: 'failed',
          lastAttemptAt: new Date().toISOString(),
          attemptCount: current.attemptCount + 1,
          lastError: OFFLINE_PENDING_MESSAGE,
        });
      }
      return;
    }

    if (current?.kind === 'native') {
      commitPending({
        ...current,
        status: 'updating',
        lastAttemptAt: new Date().toISOString(),
        attemptCount: current.attemptCount + 1,
        lastError: null,
      });
    }

    setUpdateProgress({
      status: 'downloading',
      progress: 0,
      downloadedBytes: 0,
      totalBytes: -1,
      message: 'Starting download…',
    });
    const started = startNativeAppUpdate(
      appUpdateConfig.downloadUrl,
      appUpdateConfig.latestVersionCode
    );
    if (!started && current?.kind === 'native') {
      setUpdateProgress({
        status: 'error',
        progress: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        message: 'Could not start the update download. Tap Retry Update.',
      });
      commitPending({
        ...current,
        status: 'failed',
        lastAttemptAt: new Date().toISOString(),
        attemptCount: current.attemptCount + 1,
        lastError: 'Could not start the update download. Tap Retry Update.',
      });
    }
  }, [
    appUpdateConfig.downloadUrl,
    appUpdateConfig.latestVersionCode,
    commitPending,
    isNative,
    shouldShowNativeUpdateModal,
  ]);

  const latestWebManifest: WebVersionManifest | null =
    pendingUpdate?.kind === 'web' &&
    pendingUpdate.targetVersion !== SW_UPDATE_PLACEHOLDER_VERSION
      ? {
          buildId: pendingUpdate.targetVersion,
          versionName: pendingUpdate.versionName,
          builtAt: pendingUpdate.builtAt,
        }
      : null;

  const webUpdateError =
    pendingUpdate?.kind === 'web' && pendingUpdate.status === 'failed'
      ? pendingUpdate.lastError || DEFAULT_WEB_RETRY_ERROR
      : !isOnline && shouldShowWebUpdateModal
        ? OFFLINE_PENDING_MESSAGE
        : null;

  return {
    pendingUpdate,
    isCheckingBootVersion,
    installedAppVersion,
    appUpdateConfig,
    updateProgress,
    latestWebManifest,
    isWebUpdating,
    webUpdateProgress,
    webUpdateServerUnavailable,
    webUpdateError,
    shouldShowNativeUpdateModal,
    shouldShowWebUpdateModal,
    showUpdateComplete,
    isMandatoryUpdateBlocking,
    handleNativeUpdateNow,
    handleWebUpdateNow,
    handleContinueWithoutUpdateServer,
  };
}
