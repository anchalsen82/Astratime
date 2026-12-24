import { useCallback, useEffect, useRef, useState } from 'react';
import { compareVersionNames } from '../lib/appUpdate';
import {
  fetchPublishedVersionFromCloud,
  publishLatestVersionToCloud,
  subscribePublishedVersion,
  type RemotePublishedVersion,
} from '../lib/firebase';
import {
  clearNativeRequiredVersionIfInstalled,
  getNativeAppInfo,
  getNativeRequiredVersion,
  isNativeAndroid,
  reportNativeRunningWebVersion,
  saveNativeRequiredVersion,
  setNativeUpdateLock,
  subscribeNativeVersionLock,
} from '../lib/nativeBridge';
import {
  PENDING_UPDATE_STORAGE_KEY,
  REQUIRED_VERSION_STORAGE_KEY,
  SW_UPDATE_PLACEHOLDER_VERSION,
  VERIFIED_BUILD_STORAGE_KEY,
  clearRequiredVersionRecord,
  hydratePendingUpdateFromIdb,
  hydrateRequiredVersionFromIdb,
  hydrateVerifiedBuildFromIdb,
  isSamePendingTarget,
  isWebBuildOutdatedByRequired,
  loadPendingUpdate,
  loadRequiredVersion,
  loadVerifiedBuild,
  pickHigherRequiredVersion,
  reassertRequiredVersionLock,
  savePendingUpdate,
  saveRequiredVersionMonotonic,
  saveVerifiedBuild,
  type PendingMandatoryUpdate,
  type RequiredVersionRecord,
  type VerifiedBuildRecord,
} from '../lib/pendingUpdate';
import {
  CURRENT_BUILD_ID,
  CURRENT_BUILD_TIME,
  CURRENT_VERSION_NAME,
  applyWebAppUpdate,
  fetchLatestWebVersion,
  hasSwRefreshDetected,
  isNewerWebBuild,
  isRunningBuildVerified,
  isStrictlyNewerTimestamp,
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

const UNVERIFIED_VERSION_MESSAGE =
  'Could not verify the latest version of KLU Time. Connect to Wi-Fi or mobile data and tap Retry Update.';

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

function loadInitialRequiredVersion(): RequiredVersionRecord | null {
  let result = loadRequiredVersion();
  if (!isNativeAndroid()) return result;

  const installed = getNativeAppInfo();
  if (
    installed.requiredVersionName ||
    (installed.requiredVersionCode && installed.requiredVersionCode > 0)
  ) {
    const infoRec: RequiredVersionRecord = {
      versionName: installed.requiredVersionName || result?.versionName || '1.0.0',
      ...(installed.requiredVersionCode && installed.requiredVersionCode > 0
        ? { versionCode: installed.requiredVersionCode }
        : {}),
      buildId: result?.buildId || '',
      builtAt: result?.builtAt || '',
      source: 'firestore',
      updatedAt: new Date().toISOString(),
    };
    result = pickHigherRequiredVersion(result, infoRec);
  }

  const fromNative = getNativeRequiredVersion();
  if (!fromNative) return result;

  const nativeRec: RequiredVersionRecord = {
    versionName: fromNative.versionName || result?.versionName || '1.0.0',
    ...(fromNative.versionCode > 0 ? { versionCode: fromNative.versionCode } : {}),
    buildId: fromNative.buildId || result?.buildId || '',
    builtAt: fromNative.builtAt || result?.builtAt || '',
    source: 'firestore',
    updatedAt: new Date().toISOString(),
  };
  return pickHigherRequiredVersion(result, nativeRec);
}

function normalizeInitialPending(
  initialRequired: RequiredVersionRecord | null
): PendingMandatoryUpdate | null {
  const stored = loadPendingUpdate();

  if (
    initialRequired &&
    isWebBuildOutdatedByRequired(
      CURRENT_VERSION_NAME,
      CURRENT_BUILD_ID,
      CURRENT_BUILD_TIME,
      initialRequired
    )
  ) {
    if (stored?.kind === 'web') {
      const merged: PendingMandatoryUpdate = {
        ...stored,
        status: stored.status === 'updating' ? 'failed' : stored.status,
        currentVersion: CURRENT_BUILD_ID,
        versionName:
          compareVersionNames(stored.versionName || '0.0.0', initialRequired.versionName) < 0
            ? initialRequired.versionName
            : stored.versionName,
        targetVersion:
          stored.targetVersion === SW_UPDATE_PLACEHOLDER_VERSION && initialRequired.buildId
            ? initialRequired.buildId
            : stored.targetVersion,
        lastError:
          stored.status === 'updating' ? stored.lastError || STALE_ATTEMPT_ERROR : stored.lastError,
        userInitiated: false,
        initiatedFromBuildId: null,
      };
      savePendingUpdate(merged);
      return merged;
    }

    const synthesized: PendingMandatoryUpdate = {
      kind: 'web',
      status: 'pending',
      currentVersion: CURRENT_BUILD_ID,
      targetVersion: initialRequired.buildId || `v${initialRequired.versionName}`,
      versionName: initialRequired.versionName,
      builtAt: initialRequired.builtAt,
      detectedAt: initialRequired.updatedAt,
      lastAttemptAt: null,
      attemptCount: 0,
      lastError: null,
      userInitiated: false,
      initiatedFromBuildId: null,
    };
    savePendingUpdate(synthesized);
    return synthesized;
  }

  if (!stored || stored.kind !== 'web') return null;
  if (stored.targetVersion === SW_UPDATE_PLACEHOLDER_VERSION && !stored.userInitiated) {
    // Drop legacy spurious SW placeholder locks created without a verified Firestore version.
    savePendingUpdate(null);
    return null;
  }
  if (stored.status === 'updating') {
    const reloadedToTarget =
      CURRENT_BUILD_ID !== 'dev' &&
      stored.targetVersion !== SW_UPDATE_PLACEHOLDER_VERSION &&
      stored.targetVersion === CURRENT_BUILD_ID &&
      Boolean(stored.userInitiated);

    if (reloadedToTarget) {
      // User tapped Update Now and the browser reloaded straight into the target build.
      // Keep userInitiated intact so live Firestore verification shows "Update complete".
      const awaitingVerify: PendingMandatoryUpdate = {
        ...stored,
        status: 'pending',
        lastError: null,
      };
      savePendingUpdate(awaitingVerify);
      return awaitingVerify;
    }

    const failed: PendingMandatoryUpdate = {
      ...stored,
      status: 'failed',
      currentVersion: CURRENT_BUILD_ID,
      lastError: stored.lastError || STALE_ATTEMPT_ERROR,
      userInitiated: false,
      initiatedFromBuildId: null,
    };
    savePendingUpdate(failed);
    return failed;
  }
  return stored;
}

export interface MandatoryUpdateController {
  pendingUpdate: PendingMandatoryUpdate | null;
  isCheckingBootVersion: boolean;
  latestWebManifest: WebVersionManifest | null;
  isWebUpdating: boolean;
  webUpdateProgress: WebUpdateProgress | null;
  webUpdateError: string | null;
  shouldShowWebUpdateModal: boolean;
  showUpdateComplete: boolean;
  isMandatoryUpdateBlocking: boolean;
  handleWebUpdateNow: () => void;
}

export function useMandatoryUpdate(options?: {
  isCloudAdmin?: boolean;
  isOnline?: boolean;
}): MandatoryUpdateController {
  const isNative = isNativeAndroid();
  const isCloudAdmin = Boolean(options?.isCloudAdmin);
  const isOnline = options?.isOnline ?? (typeof navigator !== 'undefined' ? navigator.onLine : true);

  const initialRequiredRef = useRef<RequiredVersionRecord | null | undefined>(undefined);
  if (initialRequiredRef.current === undefined) {
    initialRequiredRef.current = loadInitialRequiredVersion();
  }

  const initialVerifiedRef = useRef<VerifiedBuildRecord | null | undefined>(undefined);
  if (initialVerifiedRef.current === undefined) {
    initialVerifiedRef.current = loadVerifiedBuild();
  }

  const [requiredVersion, setRequiredVersion] = useState<RequiredVersionRecord | null>(
    () => initialRequiredRef.current ?? null
  );
  const [verifiedBuild, setVerifiedBuild] = useState<VerifiedBuildRecord | null>(
    () => initialVerifiedRef.current ?? null
  );
  const [pendingUpdate, setPendingUpdate] = useState<PendingMandatoryUpdate | null>(() =>
    normalizeInitialPending(initialRequiredRef.current ?? null)
  );
  const [isWebUpdating, setIsWebUpdating] = useState(false);
  const [webUpdateProgress, setWebUpdateProgress] = useState<WebUpdateProgress | null>(null);
  const [showUpdateComplete, setShowUpdateComplete] = useState(false);
  const [unverifiedLockMessage, setUnverifiedLockMessage] = useState<string | null>(null);
  const [isCheckingBootVersion, setIsCheckingBootVersion] = useState<boolean>(
    () =>
      !pendingUpdate ||
      (pendingUpdate.kind === 'web' &&
        Boolean(pendingUpdate.userInitiated) &&
        pendingUpdate.targetVersion === CURRENT_BUILD_ID)
  );

  const pendingRef = useRef<PendingMandatoryUpdate | null>(pendingUpdate);
  const requiredRef = useRef<RequiredVersionRecord | null>(requiredVersion);
  const verifiedRef = useRef<VerifiedBuildRecord | null>(verifiedBuild);
  const isWebUpdatingRef = useRef<boolean>(false);
  const syncedCloudBuildRef = useRef<string | null>(null);
  const latestCloudVersionRef = useRef<RemotePublishedVersion | null>(null);
  const lastSwCheckAtRef = useRef<number>(0);
  const celebratedBuildIdRef = useRef<string | null>(null);

  // Inform native Android shell which live web build is running immediately.
  useEffect(() => {
    if (!isNative || CURRENT_BUILD_ID === 'dev') return;
    reportNativeRunningWebVersion(CURRENT_VERSION_NAME, CURRENT_BUILD_ID);
  }, [isNative]);

  useEffect(() => {
    isWebUpdatingRef.current = isWebUpdating;
  }, [isWebUpdating]);

  useEffect(() => {
    requiredRef.current = requiredVersion;
  }, [requiredVersion]);

  useEffect(() => {
    verifiedRef.current = verifiedBuild;
  }, [verifiedBuild]);

  const commitPending = useCallback((next: PendingMandatoryUpdate | null) => {
    pendingRef.current = next;
    setPendingUpdate(next);
    savePendingUpdate(next);
  }, []);

  const commitVerifiedBuild = useCallback((next: VerifiedBuildRecord | null) => {
    verifiedRef.current = next;
    setVerifiedBuild(next);
    saveVerifiedBuild(next);
  }, []);

  /**
   * Monotonically persists a required version into localStorage, IndexedDB, CacheStorage,
   * cookie, and (on Android) native SharedPreferences. Never downgrades a higher required version.
   */
  const recordRequiredVersion = useCallback(
    (candidate: RequiredVersionRecord): RequiredVersionRecord => {
      const winner = saveRequiredVersionMonotonic(candidate);
      requiredRef.current = winner;
      setRequiredVersion(winner);
      if (isNative) {
        saveNativeRequiredVersion(winner.versionName, winner.versionCode ?? 0);
      }
      if (
        isWebBuildOutdatedByRequired(
          CURRENT_VERSION_NAME,
          CURRENT_BUILD_ID,
          CURRENT_BUILD_TIME,
          winner
        )
      ) {
        commitVerifiedBuild(null);
      }
      return winner;
    },
    [commitVerifiedBuild, isNative]
  );

  const triggerUpdateCompleteCelebration = useCallback(() => {
    const key = CURRENT_BUILD_ID || 'current';
    if (celebratedBuildIdRef.current === key) return;
    celebratedBuildIdRef.current = key;
    setShowUpdateComplete(true);
  }, []);

  useEffect(() => {
    if (!showUpdateComplete) return;
    const timer = window.setTimeout(() => {
      setShowUpdateComplete(false);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [showUpdateComplete]);

  const applyWebDecision = useCallback(
    (manifest: WebVersionManifest | null, verifiedFromCloud: boolean) => {
      if (!manifest) return;

      // Record any valid Firestore/origin manifest monotonically when its semver is >= current.
      let effectiveRequired = requiredRef.current;
      if (
        manifest.versionName &&
        manifest.versionName.toLowerCase() !== 'latest' &&
        (compareVersionNames(CURRENT_VERSION_NAME, manifest.versionName) <= 0 ||
          (effectiveRequired &&
            compareVersionNames(effectiveRequired.versionName, manifest.versionName) < 0))
      ) {
        const staleFirestore =
          manifest.source === 'firestore' &&
          CURRENT_BUILD_TIME &&
          manifest.builtAt &&
          !isStrictlyNewerTimestamp(manifest.builtAt, CURRENT_BUILD_TIME) &&
          compareVersionNames(CURRENT_VERSION_NAME, manifest.versionName) === 0;

        if (!staleFirestore) {
          effectiveRequired = recordRequiredVersion({
            versionName: manifest.versionName,
            versionCode: manifest.versionCode,
            buildId: manifest.buildId,
            builtAt: manifest.builtAt,
            source: manifest.source === 'firestore' ? 'firestore' : 'origin',
            updatedAt: new Date().toISOString(),
          });
        }
      }

      const outdatedByRequired = isWebBuildOutdatedByRequired(
        CURRENT_VERSION_NAME,
        CURRENT_BUILD_ID,
        CURRENT_BUILD_TIME,
        effectiveRequired
      );
      const outdatedByBuildId =
        isNewerWebBuild(CURRENT_BUILD_ID, manifest.buildId) &&
        !(
          manifest.source === 'firestore' &&
          CURRENT_BUILD_TIME &&
          manifest.builtAt &&
          !isStrictlyNewerTimestamp(manifest.builtAt, CURRENT_BUILD_TIME)
        );

      const latestPending = pendingRef.current;

      if (outdatedByRequired || outdatedByBuildId) {
        commitVerifiedBuild(null);
        setUnverifiedLockMessage(null);
        const targetVersionName =
          effectiveRequired &&
          compareVersionNames(effectiveRequired.versionName, manifest.versionName || '0.0.0') >= 0
            ? effectiveRequired.versionName
            : manifest.versionName;
        const targetBuildId =
          effectiveRequired?.buildId && outdatedByRequired
            ? effectiveRequired.buildId
            : manifest.buildId;

        if (isSamePendingTarget(latestPending, 'web', targetBuildId)) {
          if (
            latestPending &&
            (latestPending.versionName !== targetVersionName ||
              latestPending.builtAt !== (effectiveRequired?.builtAt || manifest.builtAt))
          ) {
            commitPending({
              ...latestPending,
              versionName: targetVersionName,
              builtAt: effectiveRequired?.builtAt || manifest.builtAt,
            });
          }
          return;
        }

        commitPending({
          kind: 'web',
          status: 'pending',
          currentVersion: CURRENT_BUILD_ID,
          targetVersion: targetBuildId,
          versionName: targetVersionName,
          builtAt: effectiveRequired?.builtAt || manifest.builtAt,
          detectedAt: new Date().toISOString(),
          lastAttemptAt: null,
          attemptCount: 0,
          lastError: null,
        });
        return;
      }

      // NEVER clear while downloading/installing OR while offline OR while installed < required.
      if (
        isWebUpdatingRef.current ||
        latestPending?.status === 'updating' ||
        (typeof navigator !== 'undefined' && navigator.onLine === false) ||
        isWebBuildOutdatedByRequired(
          CURRENT_VERSION_NAME,
          CURRENT_BUILD_ID,
          CURRENT_BUILD_TIME,
          effectiveRequired
        )
      ) {
        return;
      }

      // Only live Firebase Firestore (/settings/publishedVersion) may verify and unlock.
      if (verifiedFromCloud) {
        const hadPendingLock = Boolean(latestPending?.kind === 'web');
        const userCompletedUpdate = Boolean(
          latestPending?.kind === 'web' &&
            latestPending.userInitiated === true &&
            latestPending.targetVersion !== SW_UPDATE_PLACEHOLDER_VERSION &&
            CURRENT_BUILD_ID !== 'dev' &&
            latestPending.initiatedFromBuildId &&
            latestPending.initiatedFromBuildId !== CURRENT_BUILD_ID
        );

        if (isNative && CURRENT_BUILD_ID !== 'dev') {
          reportNativeRunningWebVersion(CURRENT_VERSION_NAME, CURRENT_BUILD_ID);
          clearNativeRequiredVersionIfInstalled();
        }
        if (CURRENT_BUILD_ID !== 'dev') {
          commitVerifiedBuild({
            buildId: CURRENT_BUILD_ID,
            versionName: CURRENT_VERSION_NAME,
            builtAt: CURRENT_BUILD_TIME,
            verifiedAt: new Date().toISOString(),
          });
        }
        setUnverifiedLockMessage(null);
        if (effectiveRequired) {
          clearRequiredVersionRecord();
          requiredRef.current = null;
          setRequiredVersion(null);
        }
        if (hadPendingLock) {
          commitPending(null);
          setIsWebUpdating(false);
          setWebUpdateProgress(null);
          // STRICT RULE: ONLY show "Update complete" when the user explicitly pressed Update Now
          // on an older build and we reloaded into a newer Firestore-verified build.
          if (userCompletedUpdate) {
            triggerUpdateCompleteCelebration();
          }
        }
      }
    },
    [
      commitPending,
      commitVerifiedBuild,
      isNative,
      recordRequiredVersion,
      triggerUpdateCompleteCelebration,
    ]
  );

  // Sync a newer production build into Firestore /settings/publishedVersion when an Admin opens it.
  useEffect(() => {
    if (!isCloudAdmin || !isOnline) return;
    if (!import.meta.env.PROD || isPreviewOrLocalHost()) return;
    if (CURRENT_BUILD_ID === 'dev' || syncedCloudBuildRef.current === CURRENT_BUILD_ID) return;

    const remote = latestCloudVersionRef.current;
    if (remote && remote.buildId === CURRENT_BUILD_ID) {
      syncedCloudBuildRef.current = CURRENT_BUILD_ID;
      return;
    }

    const shouldPublish =
      !remote ||
      compareVersionNames(remote.versionName || '0.0.0', CURRENT_VERSION_NAME) < 0 ||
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
  }, [isCloudAdmin, isOnline]);

  const runVersionCheck = useCallback(async (): Promise<boolean> => {
    // Never falsely mark an outdated or unverified app as updated when offline.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return false;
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

    const cloudManifest: WebVersionManifest | null =
      cloudVersion && cloudVersion.buildId && cloudVersion.buildId !== 'dev'
        ? {
            buildId: cloudVersion.buildId,
            versionName: cloudVersion.versionName || 'latest',
            builtAt: cloudVersion.builtAt || cloudVersion.updatedAtIso || '',
            source: 'firestore',
          }
        : null;

    // Compare BOTH Firestore /settings/publishedVersion AND origin manifest; ALWAYS pick the HIGHER
    // semver (or newer build timestamp when semvers match) so a stale endpoint can NEVER downgrade
    // or clear a Firestore-published required version.
    let authoritative: WebVersionManifest | null = null;
    if (backendManifest && cloudManifest) {
      const cmp = compareVersionNames(backendManifest.versionName, cloudManifest.versionName);
      if (cmp > 0) {
        authoritative = backendManifest;
      } else if (cmp < 0) {
        authoritative = cloudManifest;
      } else if (
        backendManifest.builtAt &&
        cloudManifest.builtAt &&
        isStrictlyNewerTimestamp(backendManifest.builtAt, cloudManifest.builtAt)
      ) {
        authoritative = backendManifest;
      } else {
        authoritative = cloudManifest;
      }
    } else {
      authoritative = cloudManifest || backendManifest;
    }

    if (!authoritative) return false;
    const verifiedFromCloud = Boolean(cloudManifest);
    applyWebDecision(authoritative, verifiedFromCloud);
    return verifiedFromCloud;
  }, [applyWebDecision]);

  // STRICT PRE-HOME BOOT GATE: Hydrate all persistent stores and verify against live Firestore
  // BEFORE the home screen is allowed to mount. Fail closed if unverified.
  useEffect(() => {
    let active = true;

    const runBootGate = async () => {
      try {
        const [hydratedRequired, hydratedPending, hydratedVerified] = await Promise.all([
          hydrateRequiredVersionFromIdb(),
          hydratePendingUpdateFromIdb(),
          hydrateVerifiedBuildFromIdb(),
        ]);
        if (!active) return;

        if (hydratedVerified && !verifiedRef.current) {
          verifiedRef.current = hydratedVerified;
          setVerifiedBuild(hydratedVerified);
        }

        if (hydratedRequired) {
          const merged = recordRequiredVersion(hydratedRequired);
          if (
            isWebBuildOutdatedByRequired(
              CURRENT_VERSION_NAME,
              CURRENT_BUILD_ID,
              CURRENT_BUILD_TIME,
              merged
            )
          ) {
            const existing = pendingRef.current;
            if (!existing || existing.kind !== 'web') {
              commitPending({
                kind: 'web',
                status: 'pending',
                currentVersion: CURRENT_BUILD_ID,
                targetVersion: merged.buildId || `v${merged.versionName}`,
                versionName: merged.versionName,
                builtAt: merged.builtAt,
                detectedAt: merged.updatedAt,
                lastAttemptAt: null,
                attemptCount: 0,
                lastError: null,
              });
            }
            if (active) setIsCheckingBootVersion(false);
          }
        }

        if (hydratedPending?.kind === 'web') {
          const isLegacySpuriousPlaceholder =
            hydratedPending.targetVersion === SW_UPDATE_PLACEHOLDER_VERSION &&
            !hydratedPending.userInitiated;
          if (isLegacySpuriousPlaceholder) {
            commitPending(null);
          } else {
            const existing = pendingRef.current;
            if (!existing || existing.targetVersion === SW_UPDATE_PLACEHOLDER_VERSION) {
              const reloadedToTarget =
                CURRENT_BUILD_ID !== 'dev' &&
                hydratedPending.targetVersion !== SW_UPDATE_PLACEHOLDER_VERSION &&
                hydratedPending.targetVersion === CURRENT_BUILD_ID &&
                Boolean(hydratedPending.userInitiated);

              commitPending(
                hydratedPending.status === 'updating'
                  ? reloadedToTarget
                    ? {
                        ...hydratedPending,
                        status: 'pending',
                        lastError: null,
                      }
                    : {
                        ...hydratedPending,
                        status: 'failed',
                        currentVersion: CURRENT_BUILD_ID,
                        lastError: hydratedPending.lastError || STALE_ATTEMPT_ERROR,
                        userInitiated: false,
                        initiatedFromBuildId: null,
                      }
                  : hydratedPending
              );
            }
            if (active && !(hydratedPending.userInitiated && hydratedPending.targetVersion === CURRENT_BUILD_ID)) {
              setIsCheckingBootVersion(false);
            }
          }
        }

        let cloudVerified = false;
        const verifyWithRetry = async () => {
          cloudVerified = await runVersionCheck();
          if (cloudVerified || !active) return;
          if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
          await new Promise<void>((r) => window.setTimeout(r, 700));
          if (!active) return;
          cloudVerified = await runVersionCheck();
        };

        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          await Promise.race([
            verifyWithRetry(),
            new Promise<void>((r) => window.setTimeout(r, 10000)),
          ]);
        }

        if (!active) return;

        // FAIL-CLOSED RULE: If Firestore verification did NOT succeed (offline, error, or timeout),
        // ONLY allow the home screen to open when this EXACT buildId was previously verified
        // against live Firestore AND no requiredVersion or pendingUpdate lock exists.
        const currentVerified = verifiedRef.current;
        const previouslyVerifiedThisBuild = Boolean(
          currentVerified &&
            CURRENT_BUILD_ID !== 'dev' &&
            currentVerified.buildId === CURRENT_BUILD_ID
        );
        const hasActiveLock = Boolean(
          pendingRef.current?.kind === 'web' ||
            isWebBuildOutdatedByRequired(
              CURRENT_VERSION_NAME,
              CURRENT_BUILD_ID,
              CURRENT_BUILD_TIME,
              requiredRef.current
            )
        );

        if (!cloudVerified && CURRENT_BUILD_ID !== 'dev' && !previouslyVerifiedThisBuild && !hasActiveLock) {
          setUnverifiedLockMessage(
            typeof navigator !== 'undefined' && navigator.onLine === false
              ? OFFLINE_PENDING_MESSAGE
              : UNVERIFIED_VERSION_MESSAGE
          );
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
  }, [commitPending, recordRequiredVersion, runVersionCheck]);

  // Android WebView: immediately react when Kotlin's direct Firestore check reports a required version.
  useEffect(() => {
    if (!isNative) return;
    return subscribeNativeVersionLock((req) => {
      const merged = recordRequiredVersion({
        versionName: req.versionName || CURRENT_VERSION_NAME,
        ...(req.versionCode > 0 ? { versionCode: req.versionCode } : {}),
        buildId: req.buildId || requiredRef.current?.buildId || '',
        builtAt: req.builtAt || requiredRef.current?.builtAt || '',
        source: 'firestore',
        updatedAt: new Date().toISOString(),
      });
      if (
        isWebBuildOutdatedByRequired(
          CURRENT_VERSION_NAME,
          CURRENT_BUILD_ID,
          CURRENT_BUILD_TIME,
          merged
        )
      ) {
        setNativeUpdateLock(true);
        setIsCheckingBootVersion(false);
        const existing = pendingRef.current;
        if (!existing || existing.kind !== 'web') {
          commitPending({
            kind: 'web',
            status: 'pending',
            currentVersion: CURRENT_BUILD_ID,
            targetVersion: merged.buildId || `v${merged.versionName}`,
            versionName: merged.versionName,
            builtAt: merged.builtAt,
            detectedAt: merged.updatedAt,
            lastAttemptAt: null,
            attemptCount: 0,
            lastError: null,
          });
        }
      }
    });
  }, [commitPending, isNative, recordRequiredVersion]);

  // Unified live Firestore server subscription + focus/visibility/online reconnect/periodic checks.
  // Skips unnecessary Firebase listeners and polling requests while offline without ever unlocking.
  useEffect(() => {
    let active = true;

    const check = () => {
      if (!active || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
      void runVersionCheck();
    };

    if (!isOnline) {
      window.addEventListener('online', check);
      return () => {
        active = false;
        window.removeEventListener('online', check);
      };
    }

    const unsubscribeCloud = subscribePublishedVersion((remote) => {
      if (!active || !remote) return;
      latestCloudVersionRef.current = remote;
      void runVersionCheck();
    });

    const onNeedRefresh = () => {
      if (!active) return;
      // Never lock with a fake placeholder or trigger "Update complete" before verifying
      // against live Firestore + origin version endpoints.
      check();
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        check();
      }
    };

    if (hasSwRefreshDetected()) {
      onNeedRefresh();
    } else {
      check();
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
  }, [isOnline, runVersionCheck]);

  const handleWebUpdateNow = useCallback(() => {
    const current = pendingRef.current;
    const req = requiredRef.current;
    const baseRecord: PendingMandatoryUpdate =
      current && current.kind === 'web'
        ? current
        : {
            kind: 'web',
            status: 'pending',
            currentVersion: CURRENT_BUILD_ID,
            targetVersion: req?.buildId || SW_UPDATE_PLACEHOLDER_VERSION,
            versionName: req?.versionName || 'latest',
            builtAt: req?.builtAt || '',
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
      setUnverifiedLockMessage(OFFLINE_PENDING_MESSAGE);
      setIsWebUpdating(false);
      setWebUpdateProgress(null);
      return;
    }

    const attempting: PendingMandatoryUpdate = {
      ...baseRecord,
      status: 'updating',
      lastAttemptAt: new Date().toISOString(),
      attemptCount: baseRecord.attemptCount + 1,
      lastError: null,
      userInitiated: true,
      initiatedFromBuildId: CURRENT_BUILD_ID,
    };
    commitPending(attempting);
    setUnverifiedLockMessage(null);
    isWebUpdatingRef.current = true;
    setIsWebUpdating(true);
    setWebUpdateProgress({
      stage: 'checking',
      progress: 5,
      downloadedBytes: 0,
      totalBytes: 0,
      message: 'Checking latest version…',
    });

    void applyWebAppUpdate(
      baseRecord.targetVersion,
      (p) => {
        setWebUpdateProgress(p);
      },
      req?.versionName,
      req?.buildId
    )
      .then(async (result) => {
        const targetManifest = result.verifiedManifest;
        const resolvedTarget = targetManifest?.buildId || attempting.targetVersion;
        const resolvedName = targetManifest?.versionName || attempting.versionName;
        const resolvedBuiltAt = targetManifest?.builtAt || attempting.builtAt;

        if (!result.ok) {
          isWebUpdatingRef.current = false;
          setIsWebUpdating(false);
          setWebUpdateProgress(null);
          commitPending({
            ...attempting,
            targetVersion: resolvedTarget,
            versionName: resolvedName,
            builtAt: resolvedBuiltAt,
            status: 'failed',
            lastError: result.error || DEFAULT_WEB_RETRY_ERROR,
            userInitiated: false,
            initiatedFromBuildId: null,
          });
          return;
        }

        // Re-verify against live Firestore before EVER unlocking on alreadyLatest.
        if (result.alreadyLatest) {
          const freshCloud = await fetchPublishedVersionFromCloud();
          if (!freshCloud) {
            isWebUpdatingRef.current = false;
            setIsWebUpdating(false);
            setWebUpdateProgress(null);
            commitPending({
              ...attempting,
              targetVersion: resolvedTarget,
              versionName: resolvedName,
              builtAt: resolvedBuiltAt,
              status: 'failed',
              lastError: UNVERIFIED_VERSION_MESSAGE,
            });
            return;
          }

          latestCloudVersionRef.current = freshCloud;
          let latestRequired = requiredRef.current;
          const staleFreshCloud =
            CURRENT_BUILD_TIME &&
            freshCloud.builtAt &&
            !isStrictlyNewerTimestamp(freshCloud.builtAt, CURRENT_BUILD_TIME) &&
            compareVersionNames(CURRENT_VERSION_NAME, freshCloud.versionName || '0.0.0') === 0;

          if (
            freshCloud.versionName &&
            freshCloud.versionName.toLowerCase() !== 'latest' &&
            !staleFreshCloud &&
            compareVersionNames(CURRENT_VERSION_NAME, freshCloud.versionName) <= 0
          ) {
            latestRequired = recordRequiredVersion({
              versionName: freshCloud.versionName,
              buildId: freshCloud.buildId,
              builtAt: freshCloud.builtAt || freshCloud.updatedAtIso || '',
              source: 'firestore',
              updatedAt: new Date().toISOString(),
            });
          }

          const stillOutdatedByRequired = isWebBuildOutdatedByRequired(
            CURRENT_VERSION_NAME,
            CURRENT_BUILD_ID,
            CURRENT_BUILD_TIME,
            latestRequired
          );
          const stillOutdatedByCloud =
            Boolean(freshCloud.buildId && freshCloud.buildId !== 'dev') &&
            isNewerWebBuild(CURRENT_BUILD_ID, freshCloud.buildId) &&
            !staleFreshCloud;

          if (!stillOutdatedByRequired && !stillOutdatedByCloud) {
            if (isNative && CURRENT_BUILD_ID !== 'dev') {
              reportNativeRunningWebVersion(CURRENT_VERSION_NAME, CURRENT_BUILD_ID);
              clearNativeRequiredVersionIfInstalled();
            }
            if (CURRENT_BUILD_ID !== 'dev') {
              commitVerifiedBuild({
                buildId: CURRENT_BUILD_ID,
                versionName: CURRENT_VERSION_NAME,
                builtAt: CURRENT_BUILD_TIME,
                verifiedAt: new Date().toISOString(),
              });
            }
            clearRequiredVersionRecord();
            requiredRef.current = null;
            setRequiredVersion(null);
            setUnverifiedLockMessage(null);
            isWebUpdatingRef.current = false;
            setIsWebUpdating(false);
            setWebUpdateProgress(null);
            commitPending(null);
            triggerUpdateCompleteCelebration();
            return;
          }

          isWebUpdatingRef.current = false;
          setIsWebUpdating(false);
          setWebUpdateProgress(null);
          commitPending({
            ...attempting,
            targetVersion: latestRequired?.buildId || freshCloud.buildId || resolvedTarget,
            versionName: latestRequired?.versionName || freshCloud.versionName || resolvedName,
            builtAt: latestRequired?.builtAt || freshCloud.builtAt || resolvedBuiltAt,
            status: 'failed',
            lastError: 'The latest version has not finished loading yet. Please tap Retry Update.',
            userInitiated: false,
            initiatedFromBuildId: null,
          });
          return;
        }

        commitPending({
          ...attempting,
          targetVersion: resolvedTarget,
          versionName: resolvedName,
          builtAt: resolvedBuiltAt,
          status: 'updating',
          lastError: null,
          userInitiated: true,
          initiatedFromBuildId: CURRENT_BUILD_ID,
        });
      })
      .catch(() => {
        isWebUpdatingRef.current = false;
        setIsWebUpdating(false);
        setWebUpdateProgress(null);
        commitPending({
          ...attempting,
          status: 'failed',
          lastError: DEFAULT_WEB_RETRY_ERROR,
          userInitiated: false,
          initiatedFromBuildId: null,
        });
      });
  }, [
    commitPending,
    commitVerifiedBuild,
    isNative,
    recordRequiredVersion,
    triggerUpdateCompleteCelebration,
  ]);

  const isWebOutdatedByRequired = isWebBuildOutdatedByRequired(
    CURRENT_VERSION_NAME,
    CURRENT_BUILD_ID,
    CURRENT_BUILD_TIME,
    requiredVersion
  );

  const shouldShowWebUpdateModal =
    isWebOutdatedByRequired ||
    isWebUpdating ||
    Boolean(unverifiedLockMessage) ||
    (pendingUpdate?.kind === 'web' &&
      (pendingUpdate.status === 'updating' ||
        pendingUpdate.targetVersion === SW_UPDATE_PLACEHOLDER_VERSION ||
        !isRunningBuildVerified(CURRENT_BUILD_ID, pendingUpdate.targetVersion)));

  const isMandatoryUpdateBlocking = Boolean(shouldShowWebUpdateModal);

  // Strictly lock Android hardware back, browser back gesture, Escape key, and storage tampering.
  useEffect(() => {
    setNativeUpdateLock(isMandatoryUpdateBlocking);
    if (!isMandatoryUpdateBlocking) {
      if (!isCheckingBootVersion && typeof document !== 'undefined') {
        delete document.documentElement.dataset.updateLocked;
        document.documentElement.style.backgroundColor = '';
      }
      return () => {
        setNativeUpdateLock(false);
      };
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    try {
      window.history.pushState({ kluUpdateLock: true }, '', window.location.href);
    } catch {
      // ignore history errors
    }

    const onPopState = () => {
      try {
        window.history.pushState({ kluUpdateLock: true }, '', window.location.href);
      } catch {
        // ignore history errors
      }
    };

    const onStorage = (e: StorageEvent) => {
      if (
        (e.key === REQUIRED_VERSION_STORAGE_KEY ||
          e.key === PENDING_UPDATE_STORAGE_KEY ||
          e.key === VERIFIED_BUILD_STORAGE_KEY ||
          e.key === null) &&
        requiredRef.current
      ) {
        reassertRequiredVersionLock(requiredRef.current);
        if (pendingRef.current) {
          savePendingUpdate(pendingRef.current);
        }
        saveVerifiedBuild(null);
      }
    };

    const persistOnHide = () => {
      if (requiredRef.current) {
        reassertRequiredVersionLock(requiredRef.current);
      }
      if (pendingRef.current) {
        savePendingUpdate(pendingRef.current);
      }
    };

    const onVisibilityHide = () => {
      if (document.visibilityState === 'hidden') {
        persistOnHide();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('popstate', onPopState);
    window.addEventListener('storage', onStorage);
    window.addEventListener('pagehide', persistOnHide);
    document.addEventListener('visibilitychange', onVisibilityHide);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pagehide', persistOnHide);
      document.removeEventListener('visibilitychange', onVisibilityHide);
      setNativeUpdateLock(false);
    };
  }, [isCheckingBootVersion, isMandatoryUpdateBlocking]);

  const latestWebManifest: WebVersionManifest | null = (() => {
    if (requiredVersion && isWebOutdatedByRequired) {
      return {
        buildId:
          requiredVersion.buildId || pendingUpdate?.targetVersion || `v${requiredVersion.versionName}`,
        versionName: requiredVersion.versionName,
        builtAt: requiredVersion.builtAt || pendingUpdate?.builtAt || '',
      };
    }
    if (
      pendingUpdate?.kind === 'web' &&
      pendingUpdate.targetVersion !== SW_UPDATE_PLACEHOLDER_VERSION
    ) {
      return {
        buildId: pendingUpdate.targetVersion,
        versionName: pendingUpdate.versionName,
        builtAt: pendingUpdate.builtAt,
      };
    }
    return null;
  })();

  const webUpdateError =
    pendingUpdate?.kind === 'web' && pendingUpdate.status === 'failed'
      ? pendingUpdate.lastError || DEFAULT_WEB_RETRY_ERROR
      : unverifiedLockMessage
        ? unverifiedLockMessage
        : !isOnline && shouldShowWebUpdateModal
          ? OFFLINE_PENDING_MESSAGE
          : null;

  return {
    pendingUpdate,
    isCheckingBootVersion,
    latestWebManifest,
    isWebUpdating,
    webUpdateProgress,
    webUpdateError,
    shouldShowWebUpdateModal,
    showUpdateComplete,
    isMandatoryUpdateBlocking,
    handleWebUpdateNow,
  };
}
