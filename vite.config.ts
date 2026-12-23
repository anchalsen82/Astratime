import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

interface VersionMeta {
  major: number;
  minor: number;
  patch: number;
  versionCode: number;
}

function readOrBumpAppVersion(isBuild: boolean): { versionName: string; versionCode: number } {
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

export default defineConfig(({ command }) => {
  const isBuild = command === 'build';
  const { versionName, versionCode } = readOrBumpAppVersion(isBuild);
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
        configureServer(server) {
          server.middlewares.use('/version.json', (_req, res) => {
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
          }
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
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
          skipWaiting: true,
          clientsClaim: true,
          inlineWorkboxRuntime: true,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,webmanifest}'],
          globIgnores: ['assets/aistudio/**', 'version.json', 'sw.js', 'workbox-*.js'],
          ignoreURLParametersMatching: [/^utm_/, /^fbclid$/],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/version\.json/],
          runtimeCaching: [
            {
              urlPattern: /\/version\.json(\?.*)?$/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /\/api\//i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({ url, request }) =>
                url.origin === self.location.origin &&
                request.method === 'GET' &&
                !url.pathname.startsWith('/api/') &&
                url.pathname !== '/version.json' &&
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
