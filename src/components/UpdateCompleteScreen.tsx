import React from 'react';

interface UpdateCompleteScreenProps {
  versionName?: string;
  subtitle?: string;
}

export const UpdateCompleteScreen: React.FC<UpdateCompleteScreenProps> = ({
  versionName,
  subtitle,
}) => {
  const cleanVersion =
    versionName && versionName.trim() && versionName.trim().toLowerCase() !== 'latest'
      ? versionName.trim().replace(/^v/i, '')
      : '';
  const resolvedSubtitle =
    subtitle ||
    (cleanVersion
      ? `Your KLU Time app was successfully updated to v${cleanVersion}`
      : 'Your KLU Time app was successfully updated');
  return (
    <div
      className="fixed inset-0 z-[10000] flex flex-col items-center justify-center bg-white px-8 text-center select-none pt-safe pb-safe"
      role="status"
      aria-live="polite"
      aria-labelledby="update-complete-title"
      aria-describedby="update-complete-desc"
    >
      <div className="flex flex-col items-center max-w-sm w-full">
        <div className="mb-8 flex items-center justify-center" aria-hidden="true">
          <svg
            viewBox="0 0 120 120"
            className="h-28 w-28 sm:h-32 sm:w-32"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <circle
              cx="60"
              cy="60"
              r="48"
              stroke="#20E342"
              strokeWidth="10"
            />
            <path
              d="M40 61.5L53.5 75L81 47.5"
              stroke="#20E342"
              strokeWidth="10.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <h1
          id="update-complete-title"
          className="text-[28px] sm:text-[30px] font-bold tracking-[-0.015em] text-[#454a52] leading-tight"
        >
          Update complete
        </h1>

        <p
          id="update-complete-desc"
          className="mt-3 text-[15px] sm:text-[16px] font-normal text-[#6f747c] leading-relaxed"
        >
          {resolvedSubtitle}
        </p>
      </div>
    </div>
  );
};
