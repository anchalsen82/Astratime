import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { ServerResponse } from 'http';
import fs from 'fs';
import path from 'path';
import {defineConfig, type ViteDevServer} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

interface VersionMeta {
  major: number;
  minor: number;
  patch: number;
  versionCode: number;
}

function parseSemver(raw: string | undefined | null): { major: number; minor: number; patch: number } | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^v/i, '');
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return null;
  return {
    major: Math.max(0, Number(match[1])),
    minor: Math.max(0, Number(match[2])),
    patch: Math.max(0, Number(match[3])),
  };
}

function compareSemver(
  a: { major: number; minor: number; patch: number },
  b: { major: number; minor: number; patch: number }
): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

async function fetchCloudPublishedSemver(): Promise<{ major: number; minor: number; patch: number } | null> {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (!fs.existsSync(cfgPath)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
      apiKey?: string;
    };
    if (!cfg.projectId || !cfg.firestoreDatabaseId || !cfg.apiKey) return null;
    const url =
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(cfg.projectId)}` +
      `/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}` +
      `/documents/settings/publishedVersion?key=${encodeURIComponent(cfg.apiKey)}`;
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const doc = (await res.json()) as {
      fields?: { versionName?: { stringValue?: string } };
    };
    return parseSemver(doc.fields?.versionName?.stringValue);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function readOrBumpAppVersion(
  isBuild: boolean
): Promise<{ versionName: string; versionCode: number }> {
  const metaPath = path.resolve(__dirname, 'version.meta.json');
  const fallback: VersionMeta = { major: 1, minor: 0, patch: 0, versionCode: 1 };
  let meta: VersionMeta = { ...fallback };

  try {
    if (fs.existsSync(metaPath)) {
      const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as Partial<VersionMeta>;
      if (
        typeof parsed.major === 'number' &&
        typeof parsed.minor === 'number' &&
        typeof parsed.patch === 'number' &&
        typeof parsed.versionCode === 'number'
      ) {
        meta = {
          major: Math.max(0, Math.trunc(parsed.major)),
          minor: Math.max(0, Math.trunc(parsed.minor)),
          patch: Math.max(0, Math.trunc(parsed.patch)),
          versionCode: Math.max(1, Math.trunc(parsed.versionCode)),
        };
      }
    }
  } catch {
    meta = { ...fallback };
  }

  // Always compare against the live centralized version in Firestore so container
  // resets can never rewind the version back to 1.0.0 / 1.0.1.
  const cloudSemver = await fetchCloudPublishedSemver();
  if (cloudSemver && compareSemver(cloudSemver, meta) > 0) {
    const inferredCloudCode =
      cloudSemver.major === 1 && cloudSemver.minor === 0 ? cloudSemver.patch + 1 : meta.versionCode;
    meta = {
      ...cloudSemver,
      versionCode: Math.max(meta.versionCode, inferredCloudCode),
    };
  }

  if (isBuild) {
    meta = {
      ...meta,
      patch: meta.patch + 1,
      versionCode: meta.versionCode + 1,
    };
    try {
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n', 'utf-8');
    } catch {
      // keep computed version in memory even if file is read-only
    }
  }

  const versionName = `${meta.major}.${meta.minor}.${meta.patch}`;

  if (isBuild) {
    const gradlePath = path.resolve(__dirname, 'android/app/build.gradle.kts');
    try {
      if (fs.existsSync(gradlePath)) {
        const gradle = fs.readFileSync(gradlePath, 'utf-8');
        const updated = gradle
          .replace(/versionCode\s*=\s*\d+/, `versionCode = ${meta.versionCode}`)
          .replace(/versionName\s*=\s*"[^"]*"/, `versionName = "${versionName}"`);
        if (updated !== gradle) {
          fs.writeFileSync(gradlePath, updated, 'utf-8');
        }
      }
    } catch {
      // ignore if android directory is absent
    }
  }

  return { versionName, versionCode: meta.versionCode };
}

export default defineConfig(async ({ command }) => {
  const isBuild = command === 'build';
  const { versionName, versionCode } = await readOrBumpAppVersion(isBuild);
  const buildTime = isBuild ? new Date().toISOString() : '';
  const buildId = isBuild ? `${versionName}-${Date.now().toString(36)}` : 'dev';
  const versionPayload = JSON.stringify(
    {
      buildId,
      versionName,
      versionCode,
      builtAt: buildTime,
    },
    null,
    2
  );

  return {
    define: {
      __KLU_BUILD_ID__: JSON.stringify(buildId),
      __KLU_BUILD_TIME__: JSON.stringify(buildTime),
      __KLU_VERSION_NAME__: JSON.stringify(versionName),
      __KLU_VERSION_CODE__: JSON.stringify(versionCode),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'klu-version-manifest',
        configureServer(server: ViteDevServer) {
          server.middlewares.use('/version.json', (_req: unknown, res: ServerResponse) => {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
            res.end(versionPayload);
          });
        },
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(__dirname, 'dist');
          if (fs.existsSync(distDir)) {
            fs.writeFileSync(path.join(distDir, 'version.json'), versionPayload, 'utf-8');
            const fbCfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
            if (fs.existsSync(fbCfgPath)) {
              try {
                const raw = JSON.parse(fs.readFileSync(fbCfgPath, 'utf-8')) as {
                  projectId?: string;
                  firestoreDatabaseId?: string;
                  apiKey?: string;
                };
                if (raw.projectId && raw.firestoreDatabaseId && raw.apiKey) {
                  fs.writeFileSync(
                    path.join(distDir, 'firebase-config.json'),
                    JSON.stringify(
                      {
                        projectId: raw.projectId,
                        firestoreDatabaseId: raw.firestoreDatabaseId,
                        apiKey: raw.apiKey,
                      },
                      null,
                      2
                    ),
                    'utf-8'
                  );
                }
              } catch {
                // ignore malformed config
              }
            }
          }
        },
      },
      VitePWA({
        registerType: 'prompt',
        includeAssets: [],
        manifest: {
          id: '/',
          name: 'KLU Time',
          short_name: 'KLU Time',
          description:
            'Offline-ready weekly college class timetable and smart alert scheduler for section 24S20 (III year).',
          theme_color: '#2f5ee0',
          background_color: '#f5f6fa',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          skipWaiting: false,
          clientsClaim: false,
          inlineWorkboxRuntime: true,
          globPatterns: ['**/*.{js,css,ico,png,svg,woff,woff2,webmanifest}'],
          globIgnores: ['assets/aistudio/**', 'version.json', 'firebase-config.json', 'sw.js', 'workbox-*.js', 'index.html'],
          ignoreURLParametersMatching: [/^utm_/, /^fbclid$/],
          navigateFallback: null,
          runtimeCaching: [
            {
              urlPattern: /\/version\.json(\?.*)?$/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /\/firebase-config\.json(\?.*)?$/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /\/api\//i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({ url, request }) =>
                url.origin === self.location.origin &&
                request.mode === 'navigate' &&
                !url.pathname.startsWith('/api/') &&
                url.pathname !== '/version.json',
              handler: 'NetworkFirst',
              options: {
                cacheName: 'klu-html-nav',
                networkTimeoutSeconds: 2,
                expiration: {
                  maxEntries: 8,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
            {
              urlPattern: ({ url, request }) =>
                url.origin === self.location.origin &&
                request.method === 'GET' &&
                !url.pathname.startsWith('/api/') &&
                url.pathname !== '/version.json' &&
                url.pathname !== '/firebase-config.json' &&
                url.pathname !== '/sw.js' &&
                /\.(?:js|css|png|jpg|jpeg|svg|ico|webp|woff2?|webmanifest)$/i.test(url.pathname),
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'klu-static-runtime',
                expiration: {
                  maxEntries: 120,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 20,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
