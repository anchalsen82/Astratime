import React, { useCallback, useEffect, useState } from 'react';
import { Delete, Lock, RotateCcw } from 'lucide-react';
import { verifyPin, type StoredPinConfig } from '../lib/adminPin';

interface AdminPinGateProps {
  pinConfig: StoredPinConfig;
  onUnlock: () => void;
  onResetAllData: () => void;
}

const PIN_LENGTH = 4;
const MAX_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 30;

export const AdminPinGate: React.FC<AdminPinGateProps> = ({
  pinConfig,
  onUnlock,
  onResetAllData,
}) => {
  const [digits, setDigits] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [failedCount, setFailedCount] = useState(0);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const [checking, setChecking] = useState(false);
  const [showForgot, setShowForgot] = useState(false);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const id = window.setInterval(() => {
      setCooldownLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldownLeft]);

  const submitPin = useCallback(
    async (value: string) => {
      if (checking || cooldownLeft > 0) return;
      setChecking(true);
      const ok = await verifyPin(value, pinConfig);
      setChecking(false);

      if (ok) {
        setDigits('');
        setError(null);
        setFailedCount(0);
        onUnlock();
      } else {
        const nextAttempts = failedCount + 1;
        setDigits('');
        if (nextAttempts >= MAX_ATTEMPTS) {
          setFailedCount(0);
          setCooldownLeft(COOLDOWN_SECONDS);
          setError(`Too many incorrect attempts. Try again in ${COOLDOWN_SECONDS}s.`);
        } else {
          setFailedCount(nextAttempts);
          setError(`Incorrect PIN (${MAX_ATTEMPTS - nextAttempts} attempts left).`);
        }
      }
    },
    [checking, cooldownLeft, failedCount, onUnlock, pinConfig]
  );

  const appendDigit = useCallback(
    (d: string) => {
      if (cooldownLeft > 0 || checking) return;
      setError(null);
      setDigits((prev) => {
        if (prev.length >= PIN_LENGTH) return prev;
        const next = prev + d;
        if (next.length === PIN_LENGTH) {
          void submitPin(next);
        }
        return next;
      });
    },
    [checking, cooldownLeft, submitPin]
  );

  const backspace = useCallback(() => {
    if (checking) return;
    setError(null);
    setDigits((prev) => prev.slice(0, -1));
  }, [checking]);

  // Support physical keyboard input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        backspace();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendDigit, backspace]);

  const keypadRows = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
  ];

  return (
    <div className="flex flex-col items-center justify-center py-6 sm:py-12">
      <div className="w-full max-w-sm rounded-2xl border border-[#e4e7f0] dark:border-[#262a47] bg-white dark:bg-[#171a2f] p-6 sm:p-7 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#f0f4ff] dark:bg-[#1b2442] text-[#2f5ee0] dark:text-[#89abff]">
          <Lock className="h-5 w-5" />
        </div>

        <h1 className="mt-4 text-xl font-bold tracking-tight text-[#131629] dark:text-[#eef0fa]">
          Admin panel locked
        </h1>
        <p className="mt-1 text-sm text-[#585e7a] dark:text-[#9ba1bf]">
          Enter your 4-digit PIN to edit subjects or class slots.
        </p>

        {/* PIN Dot Indicators */}
        <div
          className="mt-6 flex items-center justify-center gap-4"
          aria-label={`${digits.length} of ${PIN_LENGTH} digits entered`}
        >
          {Array.from({ length: PIN_LENGTH }, (_, idx) => {
            const filled = idx < digits.length;
            return (
              <span
                key={idx}
                className={`h-3.5 w-3.5 rounded-full transition-transform ${
                  filled
                    ? 'bg-[#2f5ee0] dark:bg-[#89abff] scale-110'
                    : 'bg-[#e4e7f0] dark:bg-[#2c3152]'
                }`}
              />
            );
          })}
        </div>

        <div className="mt-3 min-h-[20px]">
          {cooldownLeft > 0 ? (
            <p className="text-xs font-medium text-[#c92a2a] dark:text-[#ff8787] tabular-nums">
              Locked for {cooldownLeft}s
            </p>
          ) : error ? (
            <p className="text-xs font-medium text-[#c92a2a] dark:text-[#ff8787]">{error}</p>
          ) : null}
        </div>

        {/* Numeric Keypad */}
        <div className="mt-5 grid grid-cols-3 gap-2.5">
          {keypadRows.flat().map((num) => (
            <button
              key={num}
              type="button"
              disabled={cooldownLeft > 0 || checking}
              onClick={() => appendDigit(num)}
              className="h-14 rounded-xl border border-[#e4e7f0] dark:border-[#2a2f52] bg-[#f8f9fd] dark:bg-[#1d213d] text-lg font-semibold font-mono text-[#131629] dark:text-[#eef0fa] hover:bg-[#eef0f8] dark:hover:bg-[#252a4d] active:scale-[0.97] transition disabled:opacity-40"
            >
              {num}
            </button>
          ))}
          <div aria-hidden="true" />
          <button
            type="button"
            disabled={cooldownLeft > 0 || checking}
            onClick={() => appendDigit('0')}
            className="h-14 rounded-xl border border-[#e4e7f0] dark:border-[#2a2f52] bg-[#f8f9fd] dark:bg-[#1d213d] text-lg font-semibold font-mono text-[#131629] dark:text-[#eef0fa] hover:bg-[#eef0f8] dark:hover:bg-[#252a4d] active:scale-[0.97] transition disabled:opacity-40"
          >
            0
          </button>
          <button
            type="button"
            aria-label="Delete digit"
            disabled={digits.length === 0 || checking}
            onClick={backspace}
            className="h-14 flex items-center justify-center rounded-xl border border-[#e4e7f0] dark:border-[#2a2f52] bg-[#f8f9fd] dark:bg-[#1d213d] text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa] hover:bg-[#eef0f8] dark:hover:bg-[#252a4d] active:scale-[0.97] transition disabled:opacity-35"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>

        {/* Forgot PIN Escape Hatch */}
        <div className="mt-6 border-t border-[#eef0f6] dark:border-[#232745] pt-4">
          {!showForgot ? (
            <button
              type="button"
              onClick={() => setShowForgot(true)}
              className="text-xs font-medium text-[#585e7a] dark:text-[#9ba1bf] hover:text-[#131629] dark:hover:text-[#eef0fa]"
            >
              Forgot PIN?
            </button>
          ) : (
            <div className="space-y-3 text-left rounded-xl border border-[#ffc9c9] dark:border-[#6e2a2e] bg-[#fff5f5] dark:bg-[#31171a] p-3.5">
              <p className="text-xs text-[#7a1e1e] dark:text-[#ffc9c9] leading-relaxed">
                Since this timetable is stored offline, resetting the PIN also restores the default 24S20 schedule and clears custom edits.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowForgot(false)}
                  className="rounded-lg border border-[#e4b6b6] dark:border-[#6e2a2e] bg-white dark:bg-[#171a2f] px-3 py-1.5 text-xs font-medium text-[#131629] dark:text-[#eef0fa] min-h-[36px]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={onResetAllData}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#c92a2a] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#a61e1e] min-h-[36px]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset data & PIN</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
