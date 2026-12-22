import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'primary' | 'subtle' | 'panel';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'primary' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'panel') {
      return (
        <span className="text-sm text-[#585e7a] dark:text-[#9ba1bf]">
          Installed on this device
        </span>
      );
    }
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          variant === 'primary'
            ? 'inline-flex items-center gap-2 rounded-lg bg-[#2f5ee0] px-4 py-2 text-sm font-medium text-white hover:bg-[#244ec4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2f5ee0] transition-colors whitespace-nowrap shrink-0 min-h-[40px]'
            : 'inline-flex items-center gap-2 rounded-lg border border-[#2f5ee0] bg-[#2f5ee0] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#244ec4] transition-colors whitespace-nowrap shrink-0 min-h-[44px]'
        }
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>Install app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'primary'
              ? 'inline-flex items-center gap-2 rounded-lg border border-[#d6dae8] dark:border-[#2e3354] bg-white dark:bg-[#171a2f] px-3.5 py-2 text-sm font-medium text-[#131629] dark:text-[#eef0fa] hover:bg-[#f0f2f8] dark:hover:bg-[#1f2340] transition-colors whitespace-nowrap shrink-0 min-h-[40px]'
              : 'inline-flex items-center gap-2 rounded-lg border border-[#d6dae8] dark:border-[#2e3354] bg-white dark:bg-[#171a2f] px-4 py-2.5 text-sm font-medium text-[#131629] dark:text-[#eef0fa] hover:bg-[#f0f2f8] dark:hover:bg-[#1f2340] transition-colors whitespace-nowrap shrink-0 min-h-[44px]'
          }
        >
          <Share className="h-4 w-4 shrink-0" />
          <span>Add to home</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-6 shadow-xl">
              <div className="flex items-start justify-between gap-4">
                <h3
                  id="ios-install-title"
                  className="text-lg font-semibold text-[#131629] dark:text-[#eef0fa]"
                >
                  Install on iPhone or iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-[#585e7a] dark:text-[#9ba1bf] hover:bg-[#f5f6fa] dark:hover:bg-[#232745]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-sm text-[#3d425c] dark:text-[#c7cbe0] leading-relaxed">
                <li>1. Tap the <strong>Share</strong> button in your Safari toolbar.</li>
                <li>2. Scroll down and select <strong>Add to Home Screen</strong>.</li>
                <li>3. Tap <strong>Add</strong> to use AstraTime offline anytime.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-6 w-full rounded-lg bg-[#2f5ee0] py-2.5 text-sm font-medium text-white hover:bg-[#244ec4] transition-colors min-h-[44px]"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  if (variant === 'panel') {
    return (
      <span className="text-sm text-[#585e7a] dark:text-[#9ba1bf]">
        Available via your browser menu ("Install app" or "Add to Home Screen")
      </span>
    );
  }

  return null;
};
