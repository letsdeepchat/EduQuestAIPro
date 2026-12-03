import React from 'react';

/**
 * EduQuestAI emblem: an open book whose pages meet at a spine, with a
 * four-point spark above it linked to the page corners by two neural
 * nodes. Pure vector, so it stays sharp at any screen density.
 */
export const BrandMark: React.FC<{ size?: number; className?: string; title?: string }> = ({ size = 36, className, title }) => {
  const id = React.useId().replace(/:/g, '');
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id={`${id}-bg`} x1="6" y1="4" x2="42" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#E08A68" />
          <stop offset="1" stopColor="#B4512F" />
        </linearGradient>
        <linearGradient id={`${id}-page`} x1="24" y1="18" x2="24" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset="1" stopColor="#FBEDE5" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="46" height="46" rx="13" fill={`url(#${id}-bg)`} />
      <rect x="1.5" y="1.5" width="45" height="45" rx="12.5" fill="none" stroke="#FFFFFF" strokeOpacity="0.18" />
      {/* neural links from the spark to the page corners */}
      <path d="M24 13.2 L13.6 19.4 M24 13.2 L34.4 19.4" stroke="#FFF4EC" strokeOpacity="0.75" strokeWidth="1.6" strokeLinecap="round" />
      <circle cx="13.2" cy="19.6" r="2.1" fill="#FFF4EC" />
      <circle cx="34.8" cy="19.6" r="2.1" fill="#FFF4EC" />
      {/* open book */}
      <path d="M10.5 22.6c4.6-1.5 9.1-.9 13.5 2.1v13.2c-4.4-2.8-8.9-3.4-13.5-1.9z" fill={`url(#${id}-page)`} />
      <path d="M37.5 22.6c-4.6-1.5-9.1-.9-13.5 2.1v13.2c4.4-2.8 8.9-3.4 13.5-1.9z" fill="#FFFFFF" fillOpacity="0.86" />
      <path d="M24 24.7v13.2" stroke="#B4512F" strokeOpacity="0.55" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M14 27.4c2.5-.5 4.9-.1 7.2 1.1M14 31.1c2.5-.5 4.9-.1 7.2 1.1M34 27.4c-2.5-.5-4.9-.1-7.2 1.1M34 31.1c-2.5-.5-4.9-.1-7.2 1.1" fill="none" stroke="#C96442" strokeOpacity="0.32" strokeWidth="0.9" strokeLinecap="round" />
      {/* spark */}
      <path d="M24 6.4l1.55 3.95 3.95 1.55-3.95 1.55L24 17.4l-1.55-3.95-3.95-1.55 3.95-1.55z" fill="#FFF4EC" />
    </svg>
  );
};

/** Emblem plus the EduQuestAI wordmark and the "Exam AI Platform" subtitle. */
export const BrandLogo: React.FC<{ onClick?: () => void }> = ({ onClick }) => (
  <button type="button" onClick={onClick} className="flex min-w-0 items-center gap-2.5 text-left" aria-label="EduQuestAI home">
    <BrandMark size={36} className="shrink-0 drop-shadow-[0_2px_6px_rgba(201,100,66,0.28)]" />
    <span className="flex min-w-0 flex-col">
      <span className="font-display text-[19px] font-extrabold leading-none tracking-[-0.02em] text-[#1F1E1D]">
        EduQuest<span className="text-[#C96442]">AI</span>
      </span>
      <span className="mt-1 text-[9.5px] font-bold uppercase leading-none tracking-[0.2em] text-[#75716A]">Exam AI Platform</span>
    </span>
  </button>
);

export default BrandLogo;
