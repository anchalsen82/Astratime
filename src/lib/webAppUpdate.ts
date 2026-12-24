import { compareVersionNames } from './appUpdate';
import { clearNativeWebCache } from './nativeBridge';

export interface WebVersionManifest {
  buildId: string;
  versionName: string;
  versionCode?: number;
  builtAt: string;
  source?: 'api' | 'manifest' | 'firestore';
}

export const CURRENT_BUILD_ID: string =
  typeof __KLU_BUILD_ID__ !== 'undefined' ? __KLU_BUILD_ID__ : 'dev';

export const CURRENT_BUILD_TIME: string =
  typeof __KLU_BUILD_TIME__ !== 'undefined' ? __KLU_BUILD_TIME__ : '';

export const CURRENT_VERSION_NAME: string =
  typeof __KLU_VERSION_NAME__ !== 'undefined' ? __KLU_VERSION_NAME__ : '1.0.0';

export const CURRENT_VERSION_CODE: number =
  typeof __KLU_VERSION_CODE__ !== 'undefined' ? __KLU_VERSION_CODE__ : 1;

const UPDATE_QUERY_PARAM = '_v';

let pendingUpdateSW: ((reloadPage?: boolean) => Promise<void>) | null = null;
let swRefreshDetected = false;

export function registerUpdateSWCallback(fn: (reloadPage?: boolean) => Promise<void>): void {
  pendingUpdateSW = fn;
}

export function markSwRefreshDetected(): void {
  swRefreshDetected = true;
}

export function hasSwRefreshDetected(): boolean {
  return swRefreshDetected;
}

/** Cleans any temporary cache-busting query param once the new version has loaded. */
export function stripUpdateQueryParam(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    const hasV = url.searchParams.has(UPDATE_QUERY_PARAM);
    const hasT = url.searchParams.has('_t');
    if (!hasV && !hasT) return;
    url.searchParams.delete(UPDATE_QUERY_PARAM);
    url.searchParams.delete('_t');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  } catch {
    // ignore URL errors
  }
}

export function isNewerWebBuild(currentBuildId: string, remoteBuildId: string): boolean {
  const curr = currentBuildId.trim();
  const rem = remoteBuildId.trim();
  if (!curr || !rem || curr === 'dev' || rem === 'dev') return false;
  return curr !== rem;
}

export function isRunningBuildVerified(currentBuildId: string, targetBuildId: string): boolean {
  const curr = currentBuildId.trim();
  const target = targetBuildId.trim();
  if (!curr || !target || curr === 'dev') return false;
  return curr === target;
}

function parseBuiltAtMs(iso: string | undefined | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Picks the newest authoritative published manifest from multiple backend sources
 * (e.g. live /api/version, /version.json, and centralized Firestore /settings/publishedVersion).
 * Never lets an older stale build override a newer buildId.
 */
export function pickNewestManifest(
  candidates: Array<WebVersionManifest | null | undefined>
): WebVersionManifest | null {
  const valid = candidates.filter(
    (item): item is WebVersionManifest =>
      Boolean(item && item.buildId && item.buildId.trim() && item.buildId.trim() !== 'dev')
  );
  if (valid.length === 0) return null;

  valid.sort((a, b) => {
    const msA = parseBuiltAtMs(a.builtAt);
    const msB = parseBuiltAtMs(b.builtAt);
    if (msA !== msB) return msB - msA;
    // Prefer live API over static manifest over Firestore when timestamps tie
    const rank = (s?: WebVersionManifest['source']) =>
      s === 'api' ? 3 : s === 'manifest' ? 2 : 1;
    return rank(b.source) - rank(a.source);
  });

  return valid[0];
}

/** Returns true if candidate build is strictly newer (by builtAt) than baseline. */
export function isStrictlyNewerTimestamp(candidateIso: string, baselineIso: string): boolean {
  const cand = parseBuiltAtMs(candidateIso);
  const base = parseBuiltAtMs(baselineIso);
  if (cand === 0) return false;
  if (base === 0) return true;
  return cand > base;
}

interface ManifestFetchAttempt {
  manifest: WebVersionManifest | null;
  status?: number;
  errorKind?: 'offline' | 'timeout' | 'http' | 'network' | 'invalid';
}

async function fetchJsonManifestOnce(
  path: string,
  source: 'api' | 'manifest',
  timeoutMs: number
): Promise<ManifestFetchAttempt> {
  if (typeof window === 'undefined') return { manifest: null, errorKind: 'offline' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { manifest: null, errorKind: 'offline' };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${path}?t=${Date.now()}`, {
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });
    if (!response.ok) {
      return { manifest: null, status: response.status, errorKind: 'http' };
    }
    const contentType = response.headers.get('content-type') || '';
    if (contentType && !contentType.toLowerCase().includes('json')) {
      return { manifest: null, status: response.status, errorKind: 'invalid' };
    }
    const data = (await response.json()) as Partial<WebVersionManifest>;
    if (typeof data.buildId !== 'string' || !data.buildId.trim() || data.buildId.trim() === 'dev') {
      return { manifest: null, status: response.status, errorKind: 'invalid' };
    }
    return {
      manifest: {
        buildId: data.buildId.trim(),
        versionName:
          typeof data.versionName === 'string' && data.versionName.trim()
            ? data.versionName.trim()
            : 'latest',
        versionCode:
          typeof data.versionCode === 'number' && data.versionCode >= 1
            ? Math.trunc(data.versionCode)
            : undefined,
        builtAt: typeof data.builtAt === 'string' ? data.builtAt : '',
        source,
      },
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    return { manifest: null, errorKind: name === 'AbortError' ? 'timeout' : 'network' };
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchJsonManifest(
  path: string,
  source: 'api' | 'manifest',
  maxRetries = 1
): Promise<ManifestFetchAttempt> {
  let last: ManifestFetchAttempt = { manifest: null, errorKind: 'network' };
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    last = await fetchJsonManifestOnce(path, source, 4500);
    if (last.manifest) return last;
    if (last.errorKind === 'offline') return last;
    // Do not waste time retrying deterministic 404s
    if (last.status === 404 || last.errorKind === 'invalid') return last;
    if (attempt < maxRetries) {
      await new Promise((r) => window.setTimeout(r, 500 * (attempt + 1)));
    }
  }
  return last;
}

/** Fetches the latest published web version from uncached backend endpoints (/api/version + /version.json). */
export async function fetchLatestWebVersion(): Promise<WebVersionManifest | null> {
  const [apiAttempt, fileAttempt] = await Promise.all([
    fetchJsonManifest('/api/version', 'api', 1),
    fetchJsonManifest('/version.json', 'manifest', 1),
  ]);
  return pickNewestManifest([apiAttempt.manifest, fileAttempt.manifest]);
}

function getCurrentPageEntryScriptPath(): string | null {
  if (typeof document === 'undefined') return null;
  const scripts = Array.from(document.querySelectorAll('script[src]'));
  for (const el of scripts) {
    const src = el.getAttribute('src') || '';
    if (/\/assets\/[^"']+\.js/i.test(src)) {
      try {
        return new URL(src, window.location.origin).pathname;
      } catch {
        return src.split('?')[0];
      }
    }
  }
  return null;
}

function describeFetchError(errorKind: ManifestFetchAttempt['errorKind'], status?: number): string {
  if (errorKind === 'offline') {
    return "You're offline. Connect to Wi-Fi or mobile data and tap Retry Update.";
  }
  if (errorKind === 'timeout') {
    return 'The update server took too long to respond. Please check your connection and tap Retry Update.';
  }
  if (errorKind === 'http' && status) {
    if (status === 404) {
      return 'The update server endpoint is temporarily unavailable (404). Please tap Retry Update.';
    }
    if (status >= 500) {
      return `The update server is temporarily unavailable (${status}). Please tap Retry Update.`;
    }
    return `The update server returned an unexpected response (${status}). Please tap Retry Update.`;
  }
  return 'Could not connect to the update server right now (network or SSL error). Please check your connection and tap Retry Update.';
}

async function waitForServiceWorkerUpdate(reg: ServiceWorkerRegistration, timeoutMs = 6000): Promise<void> {
  if (reg.waiting) {
    reg.waiting.postMessage({ type: 'SKIP_WAITING' });
  }

  let controllerChanged = false;
  const onControllerChange = () => {
    controllerChanged = true;
  };
  navigator.serviceWorker.addEventListener('controllerchange', onControllerChange, { once: true });

  const waitForWorker = (worker: ServiceWorker | null) =>
    new Promise<void>((resolve) => {
      if (!worker || worker.state === 'activated' || worker.state === 'redundant') {
        resolve();
        return;
      }
      const onState = () => {
        if (worker.state === 'activated' || worker.state === 'redundant') {
          worker.removeEventListener('statechange', onState);
          resolve();
        }
      };
      worker.addEventListener('statechange', onState);
      if (worker.state === 'installed') {
        worker.postMessage({ type: 'SKIP_WAITING' });
      }
    });

  try {
    const updatePromise = reg
      .update()
      .then(() => {
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          return waitForWorker(reg.waiting);
        }
        if (reg.installing) {
          return waitForWorker(reg.installing);
        }
        return undefined;
      })
      .catch(() => undefined);

    await Promise.race([
      updatePromise,
      new Promise<void>((resolve) => {
        const start = Date.now();
        const check = () => {
          if (controllerChanged || Date.now() - start >= timeoutMs) {
            resolve();
          } else {
            window.setTimeout(check, 150);
          }
        };
        check();
      }),
    ]);
  } finally {
    navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
  }
}

export interface WebUpdateProgress {
  stage: 'checking' | 'downloading' | 'installing' | 'reloading';
  progress: number; // 0..100
  downloadedBytes: number;
  totalBytes: number;
  message: string;
}

export interface ApplyWebUpdateResult {
  ok: boolean;
  alreadyLatest?: boolean;
  serverUnavailable?: boolean;
  verifiedManifest?: WebVersionManifest;
  error?: string;
}

function extractEntryAssetUrls(html: string): string[] {
  const urls = new Set<string>();
  const scriptRe = /<script[^>]+src=["']([^"']+\.js(?:\?[^"']*)?)["']/gi;
  const linkRe = /<link[^>]+href=["']([^"']+\.css(?:\?[^"']*)?)["']/gi;

  for (const re of [scriptRe, linkRe]) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      const raw = m[1];
      if (!raw || raw.startsWith('http://') || raw.startsWith('https://') || raw.startsWith('//')) {
        continue;
      }
      urls.add(raw.startsWith('/') ? raw : `/${raw}`);
    }
  }
  return Array.from(urls);
}

async function streamDownloadAsset(
  assetUrl: string,
  onChunk: (chunkBytes: number, assetTotalBytes: number, assetDeltaTotal: number) => void
): Promise<boolean> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 30_000);
  let reportedTotal = 0;

  try {
    const response = await fetch(assetUrl, {
      cache: 'reload',
      signal: controller.signal,
    });
    if (!response.ok) return false;

    const headerLen = Number(response.headers.get('content-length') || 0);
    if (Number.isFinite(headerLen) && headerLen > 0) {
      reportedTotal = headerLen;
      onChunk(0, headerLen, headerLen);
    }

    if (!response.body || typeof response.body.getReader !== 'function') {
      const buf = await response.arrayBuffer();
      const size = buf.byteLength;
      if (size <= 0) return false;
      const delta = Math.max(0, size - reportedTotal);
      onChunk(size, size, delta);
      return true;
    }

    const reader = response.body.getReader();
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        received += value.byteLength;
        const delta = received > reportedTotal ? received - reportedTotal : 0;
        if (delta > 0) reportedTotal = received;
        onChunk(value.byteLength, reportedTotal, delta);
      }
    }
    return received > 0;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Verifies the latest version, stream-downloads the new HTML + JS/CSS bundles with live
 * downloading progress, activates the new Service Worker safely, and ONLY reloads once
 * the complete new build is verified downloaded.
 *
 * NOTE: This function NEVER clears the pending mandatory update record! Completion
 * is ONLY verified on the next boot when CURRENT_BUILD_ID strictly matches the target.
 */
export async function applyWebAppUpdate(
  targetBuildId?: string,
  onProgress?: (progress: WebUpdateProgress) => void,
  requiredVersionName?: string,
  requiredBuildId?: string
): Promise<ApplyWebUpdateResult> {
  const requiresNewerSemver = Boolean(
    requiredVersionName &&
      requiredVersionName.trim() &&
      requiredVersionName.trim().toLowerCase() !== 'latest' &&
      compareVersionNames(CURRENT_VERSION_NAME, requiredVersionName) < 0
  );
  const requiresDifferentBuild = Boolean(
    requiredBuildId &&
      requiredBuildId.trim() &&
      requiredBuildId.trim() !== 'dev' &&
      CURRENT_BUILD_ID !== 'dev' &&
      CURRENT_BUILD_ID !== requiredBuildId.trim()
  );
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      error: "You're offline. Connect to Wi-Fi or mobile data and tap Retry Update.",
    };
  }

  onProgress?.({
    stage: 'checking',
    progress: 5,
    downloadedBytes: 0,
    totalBytes: 0,
    message: 'Checking latest version…',
  });

  // Retry /api/version and /version.json with backoff, capturing error details for clear messaging
  const [apiAttempt, fileAttempt] = await Promise.all([
    fetchJsonManifest('/api/version', 'api', 2),
    fetchJsonManifest('/version.json', 'manifest', 2),
  ]);
  let verified = pickNewestManifest([apiAttempt.manifest, fileAttempt.manifest]);
  let htmlText = '';
  let fetchedHtmlAlready = false;

  // Alternative update mechanism: if /api/version and /version.json are unavailable (e.g. 404/CDN),
  // fetch the live root HTML directly and compare its hashed entry JS bundle against the running page.
  if (!verified) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 8000);
    try {
      const fallbackRes = await fetch(`/?cb=${Date.now()}`, {
        cache: 'no-store',
        signal: controller.signal,
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      });
      if (fallbackRes.ok) {
        const candidateHtml = await fallbackRes.text();
        if (candidateHtml && candidateHtml.includes('<div id="root">')) {
          const remoteAssets = extractEntryAssetUrls(candidateHtml);
          const remoteEntryJs = remoteAssets.find((u) => u.endsWith('.js')) || null;
          const localEntryJs = getCurrentPageEntryScriptPath();

          if (remoteEntryJs && localEntryJs && remoteEntryJs === localEntryJs) {
            if (requiresNewerSemver || requiresDifferentBuild) {
              return {
                ok: false,
                serverUnavailable: true,
                error: `A newer version${requiredVersionName ? ` (v${requiredVersionName.replace(/^v/i, '')})` : ''} has been published, but your device is still receiving an older copy. Please wait a moment and tap Retry Update.`,
              };
            }
            return {
              ok: true,
              alreadyLatest: true,
            };
          }

          if (remoteEntryJs) {
            const derivedId = `bundle-${remoteEntryJs.split('/').pop()?.replace(/\.js$/i, '') || Date.now()}`;
            verified = {
              buildId: derivedId,
              versionName: requiredVersionName?.trim() || 'latest',
              builtAt: new Date().toISOString(),
              source: 'manifest',
            };
            htmlText = candidateHtml;
            fetchedHtmlAlready = true;
          }
        }
      }
    } catch {
      // Fall through to detailed unavailable error below
    } finally {
      window.clearTimeout(timer);
    }
  }

  if (!verified) {
    const primaryAttempt = apiAttempt.errorKind ? apiAttempt : fileAttempt;
    return {
      ok: false,
      serverUnavailable: primaryAttempt.errorKind !== 'offline',
      error: describeFetchError(primaryAttempt.errorKind, primaryAttempt.status),
    };
  }

  if (isRunningBuildVerified(CURRENT_BUILD_ID, verified.buildId)) {
    if (requiresNewerSemver || requiresDifferentBuild) {
      return {
        ok: false,
        serverUnavailable: true,
        verifiedManifest: verified,
        error: `A newer version${requiredVersionName ? ` (v${requiredVersionName.replace(/^v/i, '')})` : ''} has been published, but the update server is still serving v${CURRENT_VERSION_NAME}. Please wait a moment and tap Retry Update.`,
      };
    }
    return {
      ok: true,
      alreadyLatest: true,
      verifiedManifest: verified,
    };
  }

  onProgress?.({
    stage: 'downloading',
    progress: 12,
    downloadedBytes: 0,
    totalBytes: 0,
    message: 'Downloading update…',
  });

  if (!fetchedHtmlAlready) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12_000);
    try {
      const htmlCheck = await fetch(`/?_v=${encodeURIComponent(verified.buildId)}&cb=${Date.now()}`, {
        cache: 'no-store',
        signal: controller.signal,
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      });
      if (!htmlCheck.ok) {
        return {
          ok: false,
          serverUnavailable: htmlCheck.status === 404 || htmlCheck.status >= 500,
          verifiedManifest: verified,
          error: `The new version could not be downloaded (${htmlCheck.status}). Please tap Retry Update.`,
        };
      }
      htmlText = await htmlCheck.text();
      if (!htmlText || !htmlText.includes('<div id="root">')) {
        return {
          ok: false,
          serverUnavailable: true,
          verifiedManifest: verified,
          error: 'The downloaded update appears incomplete. Please tap Retry Update.',
        };
      }
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      return {
        ok: false,
        serverUnavailable: true,
        verifiedManifest: verified,
        error: isTimeout
          ? 'Download timed out. Check your connection and tap Retry Update.'
          : 'Connection dropped while downloading the update. Please check your connection and tap Retry Update.',
      };
    } finally {
      window.clearTimeout(timer);
    }
  }

  // Stream-download every entry JS/CSS asset referenced by the new HTML before allowing reload
  const assetUrls = extractEntryAssetUrls(htmlText);
  if (assetUrls.length > 0) {
    let downloadedBytes = 0;
    let totalBytes = 0;
    let completedAssets = 0;

    for (const assetUrl of assetUrls) {
      const ok = await streamDownloadAsset(assetUrl, (chunkBytes, _assetTotal, deltaTotal) => {
        downloadedBytes += chunkBytes;
        totalBytes += deltaTotal;
        const ratio =
          totalBytes > 0
            ? Math.min(1, downloadedBytes / totalBytes)
            : (completedAssets + 0.5) / assetUrls.length;
        const pct = Math.min(84, Math.max(15, Math.round(15 + ratio * 69)));
        onProgress?.({
          stage: 'downloading',
          progress: pct,
          downloadedBytes,
          totalBytes,
          message: `Downloading update… ${pct}%`,
        });
      });

      if (!ok) {
        return {
          ok: false,
          verifiedManifest: verified,
          error: 'Download interrupted before completing. Please check your connection and tap Retry Update.',
        };
      }
      completedAssets += 1;
      const pct = Math.min(85, Math.round(15 + (completedAssets / assetUrls.length) * 70));
      onProgress?.({
        stage: 'downloading',
        progress: pct,
        downloadedBytes,
        totalBytes,
        message: `Downloading update… ${pct}%`,
      });
    }
  }

  onProgress?.({
    stage: 'installing',
    progress: 90,
    downloadedBytes: 0,
    totalBytes: 0,
    message: 'Installing update…',
  });

  // Only AFTER the new HTML and all JS/CSS entry bundles have 100% finished downloading
  // from the live server, clear the OLD Service Worker and its precache so the reload
  // CANNOT accidentally serve the old cached index.html. The new build re-registers SW on boot.
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister().catch(() => false)));
    } catch {
      // continue safely
    }
  }

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const keys = await window.caches.keys();
      await Promise.all(
        keys
          .filter(
            (k) =>
              k.startsWith('workbox-precache') ||
              k === 'klu-static-runtime' ||
              k === 'klu-html-nav'
          )
          .map((k) => window.caches.delete(k).catch(() => false))
      );
    } catch {
      // continue safely
    }
  }

  // Also wipe Android WebView HTTP cache so the reload always pulls fresh assets.
  clearNativeWebCache();

  onProgress?.({
    stage: 'reloading',
    progress: 100,
    downloadedBytes: 0,
    totalBytes: 0,
    message: 'Restarting app…',
  });

  if (typeof window !== 'undefined') {
    await new Promise((resolve) => window.setTimeout(resolve, 250));
    try {
      const url = new URL(window.location.href);
      url.searchParams.set(
        UPDATE_QUERY_PARAM,
        verified.buildId || targetBuildId || String(Date.now())
      );
      url.searchParams.set('_t', String(Date.now()));
      window.location.replace(url.toString());
    } catch {
      window.location.reload();
    }
  }

  return { ok: true, verifiedManifest: verified };
}

export async function triggerServiceWorkerUpdateCheck(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  if (navigator.onLine === false) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    await reg?.update();
  } catch {
    // ignore offline/transient SW update errors
  }
}
