import React, { useEffect, useRef, useState } from 'react';

interface SplashScreenProps {
  onFinish: () => void;
  hold?: boolean;
}

const VIRTUAL_DURATION = 5.0; // Exact choreography curve from provided HTML (0.0s -> 5.0s)
const REAL_DURATION_SEC = 1.2; // Smooth ~1.2s playback duration
const FADE_OUT_MS = 220;
const DIAL_CIRCUMFERENCE = 113.1; // 2 * Math.PI * 18

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function seg(t: number, start: number, end: number): number {
  return clamp01((t - start) / (end - start));
}

function lerp(a: number, b: number, p: number): number {
  return a + (b - a) * p;
}

function easeOutCubic(x: number): number {
  return 1 - Math.pow(1 - x, 3);
}

function easeOutQuint(x: number): number {
  return 1 - Math.pow(1 - x, 5);
}

function easeInOutQuint(x: number): number {
  return x < 0.5 ? 16 * Math.pow(x, 5) : 1 - Math.pow(-2 * x + 2, 5) / 2;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onFinish, hold = false }) => {
  const [fadingOut, setFadingOut] = useState(false);

  const emblemHaloRef = useRef<HTMLDivElement | null>(null);
  const rippleOneRef = useRef<HTMLDivElement | null>(null);
  const rippleTwoRef = useRef<HTMLDivElement | null>(null);
  const emblemAnchorRef = useRef<HTMLDivElement | null>(null);
  const emblemShimmerRef = useRef<HTMLDivElement | null>(null);

  const calPinsRef = useRef<SVGGElement | null>(null);
  const dialRingRef = useRef<SVGCircleElement | null>(null);
  const hourHandRef = useRef<SVGLineElement | null>(null);
  const minuteHandRef = useRef<SVGLineElement | null>(null);
  const centerPulseRef = useRef<SVGCircleElement | null>(null);
  const centerDotRef = useRef<SVGCircleElement | null>(null);

  const wordmarkTextRef = useRef<HTMLDivElement | null>(null);
  const subtitleTextRef = useRef<HTMLParagraphElement | null>(null);
  const progressTrackRef = useRef<HTMLDivElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);
  const footerTextRef = useRef<HTMLParagraphElement | null>(null);

  const onFinishRef = useRef(onFinish);
  const holdRef = useRef(hold);
  const animDoneRef = useRef(false);
  const finishStartedRef = useRef(false);
  const doneTimerRef = useRef<number | null>(null);

  useEffect(() => {
    onFinishRef.current = onFinish;
  }, [onFinish]);

  const startExit = useRef(() => {
    if (finishStartedRef.current) return;
    finishStartedRef.current = true;
    setFadingOut(true);
    doneTimerRef.current = window.setTimeout(() => {
      onFinishRef.current();
    }, FADE_OUT_MS);
  });

  useEffect(() => {
    holdRef.current = hold;
    if (!hold && animDoneRef.current) {
      startExit.current();
    }
  }, [hold]);

  useEffect(() => {
    const renderFrame = (time: number) => {
      // PHASE 1 (0.0 – 1.4): Precision Emblem Draw
      const emblemIn = easeOutQuint(seg(time, 0.0, 0.95));
      const glideP = easeInOutQuint(seg(time, 1.4, 2.5));

      const emblemScale =
        time < 1.4 ? lerp(0.82, 1.12, emblemIn) : lerp(1.12, 1.0, glideP);
      const emblemY = lerp(14, -22, glideP);

      if (emblemAnchorRef.current) {
        emblemAnchorRef.current.style.opacity = easeOutCubic(seg(time, 0.0, 0.35)).toFixed(3);
        emblemAnchorRef.current.style.transform = `translateY(${emblemY.toFixed(2)}px) scale(${emblemScale.toFixed(4)})`;
      }

      if (calPinsRef.current) {
        calPinsRef.current.style.opacity = easeOutCubic(seg(time, 0.25, 0.7)).toFixed(3);
      }

      if (dialRingRef.current) {
        const dialDraw = easeInOutQuint(seg(time, 0.12, 1.05));
        dialRingRef.current.style.strokeDashoffset = (
          DIAL_CIRCUMFERENCE *
          (1 - dialDraw)
        ).toFixed(2);
      }

      const handsVis = easeOutCubic(seg(time, 0.38, 0.65));
      const handsGlide = easeOutQuint(seg(time, 0.38, 1.35));
      if (hourHandRef.current) {
        hourHandRef.current.style.opacity = handsVis.toFixed(3);
        hourHandRef.current.style.transform = `rotate(${lerp(-250, -90, handsGlide).toFixed(2)}deg)`;
      }
      if (minuteHandRef.current) {
        minuteHandRef.current.style.opacity = handsVis.toFixed(3);
        minuteHandRef.current.style.transform = `rotate(${lerp(-360, 0, handsGlide).toFixed(2)}deg)`;
      }

      const dotIn = easeOutCubic(seg(time, 0.32, 0.58));
      const pulseP = seg(time, 0.85, 1.4);
      if (centerDotRef.current) {
        centerDotRef.current.style.opacity = dotIn.toFixed(3);
        centerDotRef.current.style.transform = `scale(${(1 + Math.sin(pulseP * Math.PI) * 0.22).toFixed(3)})`;
      }
      if (centerPulseRef.current) {
        if (pulseP > 0 && pulseP < 1) {
          centerPulseRef.current.style.opacity = (Math.sin(pulseP * Math.PI) * 0.6).toFixed(3);
          centerPulseRef.current.style.transform = `scale(${lerp(0.7, 2.2, easeOutCubic(pulseP)).toFixed(3)})`;
        } else {
          centerPulseRef.current.style.opacity = '0';
        }
      }

      // PHASE 2 (1.4 – 2.5): Silk Ripple & Glide
      if (rippleOneRef.current) {
        const r1 = seg(time, 1.4, 2.35);
        if (r1 > 0 && r1 < 1) {
          const r1Ease = easeOutCubic(r1);
          rippleOneRef.current.style.opacity = ((1 - r1Ease) * 0.72).toFixed(3);
          rippleOneRef.current.style.transform = `translate(-50%, calc(-50% + ${(emblemY - 22).toFixed(1)}px)) scale(${lerp(1.05, 2.15, r1Ease).toFixed(3)})`;
        } else {
          rippleOneRef.current.style.opacity = '0';
        }
      }

      if (rippleTwoRef.current) {
        const r2 = seg(time, 1.62, 2.5);
        if (r2 > 0 && r2 < 1) {
          const r2Ease = easeOutCubic(r2);
          rippleTwoRef.current.style.opacity = ((1 - r2Ease) * 0.52).toFixed(3);
          rippleTwoRef.current.style.transform = `translate(-50%, calc(-50% + ${(emblemY - 22).toFixed(1)}px)) scale(${lerp(1.05, 2.45, r2Ease).toFixed(3)})`;
        } else {
          rippleTwoRef.current.style.opacity = '0';
        }
      }

      // PHASE 3 (2.5 – 3.7): Wordmark Unveil & Gloss Shimmer
      if (wordmarkTextRef.current) {
        const typoP = easeOutQuint(seg(time, 2.5, 3.45));
        wordmarkTextRef.current.style.opacity = clamp01(typoP * 1.25).toFixed(3);
        wordmarkTextRef.current.style.transform = `translateY(${lerp(100, 0, typoP).toFixed(2)}%)`;
        wordmarkTextRef.current.style.filter = `blur(${lerp(6, 0, typoP).toFixed(2)}px)`;
        wordmarkTextRef.current.style.letterSpacing = `${lerp(0.08, -0.02, typoP).toFixed(4)}em`;
      }

      if (emblemShimmerRef.current) {
        const shimmerP = seg(time, 2.95, 3.65);
        if (shimmerP > 0 && shimmerP < 1) {
          emblemShimmerRef.current.style.opacity = (Math.sin(shimmerP * Math.PI) * 0.92).toFixed(3);
          emblemShimmerRef.current.style.transform = `translateX(${lerp(-75, 135, easeInOutQuint(shimmerP)).toFixed(1)}px) skewX(-24deg)`;
        } else {
          emblemShimmerRef.current.style.opacity = '0';
        }
      }

      // PHASE 4 (3.7 – 5.0): Tagline, Progress Hairline & Footer
      if (subtitleTextRef.current) {
        const subP = easeOutQuint(seg(time, 3.25, 4.15));
        subtitleTextRef.current.style.opacity = subP.toFixed(3);
        subtitleTextRef.current.style.transform = `translateY(${lerp(8, 0, subP).toFixed(2)}px)`;
      }

      if (progressTrackRef.current && progressFillRef.current) {
        const trackIn = easeOutCubic(seg(time, 3.5, 3.9));
        const fillP = easeInOutQuint(seg(time, 3.55, 4.92));
        progressTrackRef.current.style.opacity = trackIn.toFixed(3);
        progressFillRef.current.style.transform = `scaleX(${fillP.toFixed(4)})`;
      }

      if (footerTextRef.current) {
        const footP = easeOutQuint(seg(time, 3.65, 4.5));
        footerTextRef.current.style.opacity = footP.toFixed(3);
        footerTextRef.current.style.transform = `translateY(${lerp(6, 0, footP).toFixed(2)}px)`;
      }

      if (emblemHaloRef.current) {
        const haloIn = easeOutCubic(seg(time, 0.15, 1.05));
        const breatheP = seg(time, 3.7, 5.0);
        const breathe = Math.sin(breatheP * Math.PI);
        const haloOpacity = haloIn * (0.78 + breathe * 0.22);
        const haloScale = 0.96 + breathe * 0.08;

        emblemHaloRef.current.style.opacity = haloOpacity.toFixed(3);
        emblemHaloRef.current.style.transform = `translate(-50%, calc(-50% + ${(emblemY - 22).toFixed(1)}px)) scale(${haloScale.toFixed(3)})`;
      }
    };

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId: number | null = null;
    let fadeTimer: number | null = null;

    if (reducedMotion) {
      renderFrame(VIRTUAL_DURATION);
      fadeTimer = window.setTimeout(() => {
        animDoneRef.current = true;
        if (!holdRef.current) {
          startExit.current();
        }
      }, 300);
      return () => {
        if (fadeTimer !== null) window.clearTimeout(fadeTimer);
        if (doneTimerRef.current !== null) window.clearTimeout(doneTimerRef.current);
      };
    }

    renderFrame(0);
    const startMs = performance.now();

    const tick = (nowMs: number) => {
      const elapsedSec = (nowMs - startMs) / 1000;
      const progress = Math.min(1, elapsedSec / REAL_DURATION_SEC);
      renderFrame(progress * VIRTUAL_DURATION);

      if (progress < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        animDoneRef.current = true;
        if (!holdRef.current) {
          startExit.current();
        }
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (fadeTimer !== null) window.clearTimeout(fadeTimer);
      if (doneTimerRef.current !== null) window.clearTimeout(doneTimerRef.current);
    };
  }, []);

  return (
    <div
      className={`fixed inset-0 z-[9990] flex flex-col items-center justify-center overflow-hidden select-none pt-safe pb-safe transition-opacity duration-200 ease-out bg-[radial-gradient(circle_at_50%_42%,#FFFFFF_0%,#F4F8FF_70%,#EEF4FF_100%)] ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      aria-label="KLU Time"
    >
      {/* Soft Luminous Blue Halo & Silk Ripple Rings */}
      <div
        ref={emblemHaloRef}
        aria-hidden="true"
        className="absolute top-1/2 left-1/2 h-[164px] w-[164px] rounded-full bg-[radial-gradient(circle,rgba(59,130,246,0.25)_0%,rgba(59,130,246,0)_72%)] blur-[22px] pointer-events-none opacity-0 will-change-[transform,opacity] z-[5]"
      />
      <div
        ref={rippleOneRef}
        aria-hidden="true"
        className="absolute top-1/2 left-1/2 h-[88px] w-[88px] rounded-[30px] border-[1.5px] border-[rgba(59,130,246,0.35)] pointer-events-none opacity-0 will-change-[transform,opacity] z-[6]"
      />
      <div
        ref={rippleTwoRef}
        aria-hidden="true"
        className="absolute top-1/2 left-1/2 h-[88px] w-[88px] rounded-[30px] border-[1.5px] border-[rgba(59,130,246,0.35)] pointer-events-none opacity-0 will-change-[transform,opacity] z-[6]"
      />

      {/* Centered Splash Choreography */}
      <div className="relative z-10 flex flex-col items-center justify-center px-7">
        {/* 88x88 Squircle Emblem */}
        <div
          ref={emblemAnchorRef}
          className="relative flex h-[88px] w-[88px] items-center justify-center rounded-[26px] bg-[linear-gradient(145deg,#3B82F6_0%,#2563EB_100%)] shadow-[0_18px_36px_-10px_rgba(37,99,235,0.35),inset_0_1.5px_2px_rgba(255,255,255,0.45)] overflow-hidden will-change-[transform,opacity] opacity-0 z-[12]"
        >
          <div
            ref={emblemShimmerRef}
            aria-hidden="true"
            className="absolute -top-[35%] left-0 h-[170%] w-[42px] bg-[linear-gradient(90deg,rgba(255,255,255,0)_0%,rgba(255,255,255,0.58)_50%,rgba(255,255,255,0)_100%)] pointer-events-none opacity-0 will-change-[transform,opacity] z-[15]"
          />

          <svg
            className="relative h-[56px] w-[56px] overflow-visible z-[14]"
            viewBox="0 0 56 56"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <g
              ref={calPinsRef}
              stroke="#FFFFFF"
              strokeWidth="2.2"
              strokeLinecap="round"
              opacity="0"
            >
              <line x1="20" y1="6.5" x2="20" y2="11" />
              <line x1="36" y1="6.5" x2="36" y2="11" />
            </g>

            <circle
              ref={dialRingRef}
              cx="28"
              cy="30"
              r="18"
              stroke="#FFFFFF"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeDasharray="113.1"
              strokeDashoffset="113.1"
              transform="rotate(-90 28 30)"
            />

            <line
              ref={hourHandRef}
              x1="28"
              y1="30"
              x2="28"
              y2="20.5"
              stroke="#FFFFFF"
              strokeWidth="2.6"
              strokeLinecap="round"
              opacity="0"
              className="origin-[28px_30px]"
            />

            <line
              ref={minuteHandRef}
              x1="28"
              y1="30"
              x2="28"
              y2="16.5"
              stroke="#FFFFFF"
              strokeWidth="2.1"
              strokeLinecap="round"
              opacity="0"
              className="origin-[28px_30px]"
            />

            <circle
              ref={centerPulseRef}
              cx="28"
              cy="30"
              r="4.5"
              stroke="#FFFFFF"
              strokeWidth="1.3"
              opacity="0"
              className="origin-[28px_30px]"
            />
            <circle
              ref={centerDotRef}
              cx="28"
              cy="30"
              r="2.4"
              fill="#FFFFFF"
              opacity="0"
              className="origin-[28px_30px]"
            />
          </svg>
        </div>

        {/* Typography & Animated Tagline */}
        <div className="relative z-[14] mt-2 flex flex-col items-center text-center">
          <div className="overflow-hidden px-3 py-1">
            <div
              ref={wordmarkTextRef}
              className="inline-flex items-baseline gap-[7px] text-[31px] leading-[1.12] opacity-0 will-change-[transform,opacity,filter,letter-spacing]"
            >
              <span className="font-extrabold text-[#1E293B]">KLU</span>
              <span className="font-medium text-[#2563EB]">Time</span>
            </div>
          </div>

          <p
            ref={subtitleTextRef}
            className="mt-2 text-[12px] sm:text-[13px] font-semibold tracking-[0.04em] text-[#475569] opacity-0 will-change-[transform,opacity]"
          >
            KLU Time – Your Campus, Your Time.
          </p>

          <div
            ref={progressTrackRef}
            aria-hidden="true"
            className="mt-4 h-[2px] w-[112px] overflow-hidden rounded-full bg-[rgba(37,99,235,0.14)] opacity-0 will-change-opacity"
          >
            <div
              ref={progressFillRef}
              className="h-full w-full origin-left rounded-full bg-[linear-gradient(90deg,#60A5FA_0%,#2563EB_100%)] will-change-transform"
            />
          </div>
        </div>
      </div>

      {/* Bottom Footer */}
      <p
        ref={footerTextRef}
        className="absolute bottom-[30px] left-0 right-0 z-[14] text-center text-[9.5px] font-semibold tracking-[0.24em] text-[#94A3B8] opacity-0 will-change-[transform,opacity] pointer-events-none"
      >
        KALASALINGAM UNIVERSITY
      </p>
    </div>
  );
};
