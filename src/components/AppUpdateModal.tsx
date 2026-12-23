import React from 'react';
import { AlertCircle, CheckCircle2, Loader2, RotateCcw } from 'lucide-react';
import {
  formatBytes,
  isValidHttpsDownloadUrl,
  splitReleaseNotesLines,
  type AppUpdateConfig,
  type InstalledAppVersion,
} from '../lib/appUpdate';
import type { NativeUpdateProgressEvent } from '../lib/nativeBridge';

interface AppUpdateModalProps {
  installed: InstalledAppVersion;
  config: AppUpdateConfig;
  progress: NativeUpdateProgressEvent | null;
  onUpdateNow: () => void;
  onOpenInstallSettings: () => void;
}

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({
  installed,
  config,
  progress,
  onUpdateNow,
  onOpenInstallSettings,
}) => {
  const isBusy = progress?.status === 'downloading' || progress?.status === 'verifying';
  const notes = splitReleaseNotesLines(config.releaseNotes);
  const hasValidUrl = isValidHttpsDownloadUrl(config.downloadUrl, false);

  const progressPct =
    progress && progress.progress >= 0 ? Math.min(100, Math.max(0, progress.progress)) : null;

  const primaryButtonLabel = (() => {
    if (progress?.status === 'downloading') {
      return progressPct !== null ? `Downloading… ${progressPct}%` : 'Downloading…';
    }
    if (progress?.status === 'verifying') return 'Opening installer…';
    if (progress?.status === 'permission_required' || progress?.status === 'ready_to_install') {
      return 'Install Update';
    }
    if (progress?.status === 'error') {
      return 'Retry Update';
    }
    return 'Update Now';
  })();

  return (
    <div
      className="fixed inset-0 z-[9999] flex flex-col justify-between bg-gradient-to-b from-[#4c3291] via-[#40287d] to-[#341f68] text-white select-none overflow-y-auto px-7 sm:px-10 pt-safe pb-safe"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="app-update-title"
      aria-describedby="app-update-desc"
    >
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-between py-12 sm:py-16 select-text">
        {/* Layered translucent concentric rings orb artwork */}
        <div className="flex flex-1 items-center justify-center py-6" aria-hidden="true">
          <div className="relative h-56 w-56 sm:h-64 sm:w-64">
            <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_35%_28%,rgba(147,104,232,0.45)_0%,rgba(67,41,132,0.65)_62%,rgba(44,24,96,0.18)_100%)] shadow-[inset_0_2px_22px_rgba(204,180,255,0.22),0_24px_60px_rgba(22,10,54,0.38)]" />
            <div className="absolute left-[10%] top-[8%] h-[78%] w-[78%] rounded-full bg-[radial-gradient(circle_at_68%_72%,rgba(139,97,224,0.58)_0%,rgba(62,36,125,0.88)_64%,rgba(40,21,88,0.6)_100%)] shadow-[inset_0_-10px_28px_rgba(182,148,255,0.28),0_16px_36px_rgba(20,9,50,0.42)]" />
            <div className="absolute left-[23%] top-[21%] h-[58%] w-[58%] rounded-full bg-[radial-gradient(circle_at_32%_30%,rgba(92,58,176,0.92)_0%,rgba(53,30,108,0.96)_72%,rgba(37,19,80,0.92)_100%)] shadow-[inset_0_3px_18px_rgba(188,158,255,0.25),inset_0_-8px_22px_rgba(24,10,58,0.55),0_12px_28px_rgba(20,9,50,0.4)]" />
            <div className="absolute left-[34%] top-[36%] h-[30%] w-[26%] -rotate-12 rounded-[44%] bg-[radial-gradient(circle_at_40%_30%,rgba(74,45,146,0.9)_0%,rgba(42,22,92,0.92)_100%)] shadow-[inset_0_2px_10px_rgba(162,126,242,0.16),0_6px_18px_rgba(18,8,44,0.45)]" />
          </div>
        </div>

        <div className="space-y-6">
          <div className="space-y-4">
            <h1
              id="app-update-title"
              className="font-display text-[2.75rem] sm:text-5xl font-extrabold tracking-tight leading-[1.05] text-white"
            >
              <span className="block">New</span>
              <span className="block">Update</span>
              <span className="block">Available</span>
            </h1>

            <p
              id="app-update-desc"
              className="text-[15px] leading-relaxed text-[#dfd5f7]"
            >
              A newer version of KLU Time (v{config.latestVersionName}) is available. You are on v{installed.versionName}. Please update now to continue — your saved timetable and notes stay untouched.
            </p>
          </div>

          {notes.length > 0 && (
            <ul className="max-h-28 overflow-y-auto space-y-1 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-xs text-[#f0eaff] list-disc list-inside">
              {notes.map((line, idx) => (
                <li key={`${idx}-${line.slice(0, 12)}`}>{line}</li>
              ))}
            </ul>
          )}

          {progress && (
            <div
              role="status"
              className={`rounded-2xl border px-4 py-3 text-xs space-y-2 ${
                progress.status === 'error'
                  ? 'border-[#ff9ea8]/35 bg-[#3d1638]/75 text-[#ffd2d7]'
                  : progress.status === 'ready_to_install'
                    ? 'border-[#8ce99a]/35 bg-[#153b2e]/70 text-[#d3f9d8]'
                    : 'border-white/20 bg-white/10 text-white'
              }`}
            >
              <div className="flex items-start gap-2">
                {progress.status === 'error' ? (
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                ) : progress.status === 'ready_to_install' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <Loader2 className="h-4 w-4 shrink-0 mt-0.5 animate-spin" aria-hidden="true" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium leading-snug">
                    {progress.message ||
                      (progress.status === 'downloading'
                        ? 'Downloading update…'
                        : progress.status === 'verifying'
                          ? 'Verifying APK and opening installer…'
                          : 'Ready to install update.')}
                  </p>
                  {progress.status === 'downloading' && progress.downloadedBytes > 0 && (
                    <p className="mt-0.5 font-mono text-[11px] tabular-nums opacity-90">
                      {formatBytes(progress.downloadedBytes)}
                      {progress.totalBytes > 0 ? ` / ${formatBytes(progress.totalBytes)}` : ''}
                    </p>
                  )}
                </div>
              </div>

              {progress.status === 'downloading' && (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/20">
                  <div
                    className={`h-full rounded-full bg-white transition-all duration-200 ${
                      progressPct === null ? 'w-1/2 animate-pulse' : ''
                    }`}
                    style={progressPct !== null ? { width: `${progressPct}%` } : undefined}
                  />
                </div>
              )}

              {progress.status === 'permission_required' && installed.isNative && (
                <button
                  type="button"
                  onClick={onOpenInstallSettings}
                  className="font-semibold underline hover:opacity-80"
                >
                  Open Install Unknown Apps settings
                </button>
              )}
            </div>
          )}

          {/* Mandatory Action Only — No Not Now / Skip / Close */}
          <div className="pt-2">
            {installed.isNative || !hasValidUrl ? (
              <button
                type="button"
                autoFocus
                disabled={isBusy || !hasValidUrl}
                onClick={onUpdateNow}
                className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-white px-6 py-4 text-base font-bold text-[#3c247a] shadow-[0_10px_28px_rgba(18,7,46,0.35)] hover:bg-[#f4efff] active:scale-[0.99] disabled:opacity-75 transition-all min-h-[56px] focus:outline-none focus-visible:ring-2 focus-visible:ring-white/85 focus-visible:ring-offset-2 focus-visible:ring-offset-[#3b2378]"
              >
                {isBusy ? (
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : progress?.status === 'error' ? (
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                ) : null}
                <span>{primaryButtonLabel}</span>
              </button>
            ) : (
              <a
                href={config.downloadUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-white px-6 py-4 text-base font-bold text-[#3c247a] shadow-[0_10px_28px_rgba(18,7,46,0.35)] hover:bg-[#f4efff] active:scale-[0.99] transition-all min-h-[56px]"
              >
                <span>Update Now</span>
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
