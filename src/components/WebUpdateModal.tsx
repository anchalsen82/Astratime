import React from 'react';
import { AlertCircle, Loader2, RotateCcw, WifiOff } from 'lucide-react';
import { UpdateCompleteScreen } from './UpdateCompleteScreen';
import {
  CURRENT_VERSION_NAME,
  type WebUpdateProgress,
  type WebVersionManifest,
} from '../lib/webAppUpdate';

interface WebUpdateModalProps {
  latestManifest: WebVersionManifest | null;
  isUpdating: boolean;
  progress?: WebUpdateProgress | null;
  isOnline?: boolean;
  serverUnavailable?: boolean;
  errorMessage: string | null;
  onUpdateNow: () => void;
  onContinueWithoutServer?: () => void;
}

function formatDownloadSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const WebUpdateModal: React.FC<WebUpdateModalProps> = ({
  latestManifest,
  isUpdating,
  progress = null,
  isOnline = true,
  serverUnavailable = false,
  errorMessage,
  onUpdateNow,
  onContinueWithoutServer,
}) => {
  const builtLabel = (() => {
    if (!latestManifest?.builtAt) return '';
    try {
      return new Date(latestManifest.builtAt).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  })();

  const hasError = Boolean(errorMessage && !isUpdating);
  const showOffline = !isOnline && !isUpdating;
  const pct = progress ? Math.min(100, Math.max(0, Math.round(progress.progress))) : 0;

  const targetVersionLabel =
    latestManifest?.versionName &&
    latestManifest.versionName.trim() &&
    latestManifest.versionName.trim().toLowerCase() !== 'latest'
      ? latestManifest.versionName.trim().replace(/^v/i, '')
      : '';

  if (isUpdating && (progress?.stage === 'reloading' || pct >= 100)) {
    return <UpdateCompleteScreen versionName={targetVersionLabel} />;
  }

  const buttonLabel = (() => {
    if (isUpdating) {
      if (progress?.stage === 'downloading') {
        return pct > 0 ? `Downloading… ${pct}%` : 'Downloading…';
      }
      if (progress?.stage === 'installing') return 'Installing…';
      return 'Downloading…';
    }
    if (hasError || showOffline) return 'Retry Update';
    return 'Update Now';
  })();

  return (
    <div
      className="fixed inset-0 z-[9999] flex flex-col justify-between bg-gradient-to-b from-[#4c3291] via-[#40287d] to-[#341f68] text-white select-none overflow-y-auto px-7 sm:px-10 pt-safe pb-safe"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="web-update-title"
      aria-describedby="web-update-desc"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div
        className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-between py-12 sm:py-16 select-text"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Layered translucent concentric rings orb artwork */}
        <div className="flex flex-1 items-center justify-center py-6" aria-hidden="true">
          <div className="relative h-56 w-56 sm:h-64 sm:w-64">
            <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_35%_28%,rgba(147,104,232,0.45)_0%,rgba(67,41,132,0.65)_62%,rgba(44,24,96,0.18)_100%)] shadow-[inset_0_2px_22px_rgba(204,180,255,0.22),0_24px_60px_rgba(22,10,54,0.38)]" />
            <div className="absolute left-[10%] top-[8%] h-[78%] w-[78%] rounded-full bg-[radial-gradient(circle_at_68%_72%,rgba(139,97,224,0.58)_0%,rgba(62,36,125,0.88)_64%,rgba(40,21,88,0.6)_100%)] shadow-[inset_0_-10px_28px_rgba(182,148,255,0.28),0_16px_36px_rgba(20,9,50,0.42)]" />
            <div className="absolute left-[23%] top-[21%] h-[58%] w-[58%] rounded-full bg-[radial-gradient(circle_at_32%_30%,rgba(92,58,176,0.92)_0%,rgba(53,30,108,0.96)_72%,rgba(37,19,80,0.92)_100%)] shadow-[inset_0_3px_18px_rgba(188,158,255,0.25),inset_0_-8px_22px_rgba(24,10,58,0.55),0_12px_28px_rgba(20,9,50,0.4)]" />
            <div className="absolute left-[34%] top-[36%] h-[30%] w-[26%] -rotate-12 rounded-[44%] bg-[radial-gradient(circle_at_40%_30%,rgba(74,45,146,0.9)_0%,rgba(42,22,92,0.92)_100%)] shadow-[inset_0_2px_10px_rgba(162,126,242,0.16),0_6px_18px_rgba(18,8,44,0.45)]" />
          </div>
        </div>

        {/* Left-aligned bold headline, description, download progress, and single mandatory action */}
        <div className="space-y-6">
          <div className="space-y-4">
            <h1
              id="web-update-title"
              className="font-display text-[2.75rem] sm:text-5xl font-extrabold tracking-tight leading-[1.05] text-white"
            >
              <span className="block">New</span>
              <span className="block">Update</span>
              <span className="block">Available</span>
            </h1>

            <p
              id="web-update-desc"
              className="text-[15px] leading-relaxed text-[#dfd5f7]"
            >
              A newer version of KLU Time
              {targetVersionLabel ? ` (v${targetVersionLabel})` : ''} is available
              {builtLabel ? ` · ${builtLabel}` : ''}.
              {targetVersionLabel && targetVersionLabel !== CURRENT_VERSION_NAME
                ? ` You are on v${CURRENT_VERSION_NAME}.`
                : ''}{' '}
              Please update now to continue using the app. Your saved timetable, notes, and settings stay safe.
            </p>
          </div>

          {/* Live Downloading / Installing progress bar */}
          {isUpdating && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-2xl border border-white/20 bg-white/10 px-4 py-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-white">
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                  <span className="truncate">
                    {progress?.message || 'Downloading update…'}
                  </span>
                </span>
                {progress && (
                  <span className="font-mono text-[11px] tabular-nums text-[#dfd5f7] shrink-0">
                    {pct}%
                  </span>
                )}
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full rounded-full bg-white transition-all duration-200"
                  style={{ width: `${Math.max(8, pct)}%` }}
                />
              </div>

              {progress && progress.stage === 'downloading' && progress.downloadedBytes > 0 && (
                <p className="font-mono text-[11px] tabular-nums text-[#dfd5f7]/90">
                  {formatDownloadSize(progress.downloadedBytes)}
                  {progress.totalBytes > 0 ? ` / ${formatDownloadSize(progress.totalBytes)}` : ''}
                </p>
              )}
            </div>
          )}

          {showOffline && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-2xl border border-[#f5d061]/35 bg-[#2a1756]/70 px-4 py-3 text-xs leading-snug text-[#ffe99d]"
            >
              <WifiOff className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="font-medium">
                You&apos;re offline. Connect to Wi-Fi or mobile data to download the required update. This update stays pending until installed.
              </span>
            </div>
          )}

          {hasError && !showOffline && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-[#ff9ea8]/35 bg-[#3d1638]/75 px-4 py-3 text-xs leading-snug text-[#ffd2d7]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="font-medium">{errorMessage}</span>
            </div>
          )}

          <div className="pt-2 space-y-3">
            <button
              type="button"
              autoFocus
              disabled={isUpdating}
              onClick={onUpdateNow}
              className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl bg-white px-6 py-4 text-base font-bold text-[#3c247a] shadow-[0_10px_28px_rgba(18,7,46,0.35)] hover:bg-[#f4efff] active:scale-[0.99] disabled:opacity-80 transition-all min-h-[56px] focus:outline-none focus-visible:ring-2 focus-visible:ring-white/85 focus-visible:ring-offset-2 focus-visible:ring-offset-[#3b2378]"
            >
              {isUpdating ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              ) : hasError || showOffline ? (
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              ) : null}
              <span>{buttonLabel}</span>
            </button>

            {serverUnavailable && !isUpdating && onContinueWithoutServer && (
              <button
                type="button"
                onClick={onContinueWithoutServer}
                className="w-full rounded-xl py-2.5 text-sm font-medium text-[#e6ddff] hover:text-white transition-colors min-h-[44px]"
              >
                Continue with Saved App
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
