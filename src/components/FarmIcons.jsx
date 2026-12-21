import React from 'react';

/**
 * Custom domain line icons matched to lucide-react geometry (24x24, currentColor stroke).
 * Does not replace or modify the BOVIMOOVE brand logo.
 */
export function CowIcon({ size = 24, color = 'currentColor', strokeWidth = 2, className = '', ...props }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      {/* Horns */}
      <path d="M7 6C6 4 4.5 3.5 3.5 4" />
      <path d="M17 6c1-2 2.5-2.5 3.5-2" />
      {/* Ears */}
      <path d="M6.5 9 3 8.5c0 2 1.2 3.2 3 3.2" />
      <path d="M17.5 9 21 8.5c0 2-1.2 3.2-3 3.2" />
      {/* Head */}
      <path d="M7 6.5h10l1 6.5a4 4 0 0 1-3.2 3.9L14 19h-4l-.8-2.1A4 4 0 0 1 6 13Z" />
      {/* Muzzle & nostrils */}
      <path d="M8.5 14.5h7" />
      <circle cx="10.2" cy="17.2" r="0.6" fill={color} stroke="none" />
      <circle cx="13.8" cy="17.2" r="0.6" fill={color} stroke="none" />
      {/* Eyes */}
      <circle cx="9.5" cy="10.5" r="0.7" fill={color} stroke="none" />
      <circle cx="14.5" cy="10.5" r="0.7" fill={color} stroke="none" />
    </svg>
  );
}

export function BarnIcon({ size = 24, color = 'currentColor', strokeWidth = 2, className = '', ...props }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...props}
    >
      {/* Gambrel roof & walls */}
      <path d="M3 12 6.5 6.5 12 3l5.5 3.5L21 12" />
      <path d="M5 10.5V20h14v-9.5" />
      {/* Barn door with cross-brace */}
      <path d="M9 20v-6h6v6" />
      <path d="m9 14 6 6" />
      <path d="m15 14-6 6" />
      {/* Hayloft window */}
      <rect x="10.5" y="8" width="3" height="2.5" rx="0.5" />
    </svg>
  );
}
