import React from 'react';

/**
 * شعار منصة BOVIMOOVE الرسمي
 * يدعم الوضع النهاري والليلي عبر متغير CSS (--brand-wordmark)
 */
export function BovimooveWordmark({ width = 148, label = 'BOVIMOOVE', className = '', style = {} }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="60 673 960 88"
      width={width}
      height={Math.round((width * 88) / 960)}
      role={label ? 'img' : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : 'true'}
      className={className}
      style={{ display: 'block', maxWidth: '100%', height: 'auto', ...style }}
    >
      <g fill="var(--brand-wordmark, var(--success-text))">
        <path d="M65.7,678.65h81.51c15.05,0,20.74,9.14,20.74,17.51,0,9.81-1.56,14.16-7.36,18.84,7.69,2.68,11.37,8.47,11.37,18.62,0,12.71-6.47,20.85-25.09,20.85h-81.17v-75.82ZM98.48,708.87h35.35c4.91,0,4.68-7.36,0-7.36-5.02,0-23.08.11-35.35.11v7.25ZM98.48,731.62h38.13c4.68,0,5.35-7.25,0-7.25h-38.13v7.25Z" />
        <path d="M252.03,756.15h-39.36c-19.07,0-36.79-12.6-36.79-39.58s17.73-39.47,36.79-39.47h39.36c19.07,0,36.24,12.6,36.24,39.47s-17.17,39.58-36.24,39.58ZM245.56,733.18c8.47,0,14.27-3.01,14.27-16.61s-5.8-16.61-14.27-16.61h-26.43c-8.47,0-14.72,3.12-14.72,16.61s5.13,16.61,14.72,16.61h26.43Z" />
        <path d="M319.49,678.65l20.85,55.08,20.74-55.08h35.35l-35.12,75.82h-41.92l-35.23-75.82h35.35Z" />
        <path d="M400.34,678.65h32.67v75.82h-32.67v-75.82Z" />
        <path d="M570.94,754.47h-32.78v-45.94l-18.29,45.94h-28.66l-18.17-45.94v45.94h-32.78v-75.82h49.51l15.83,39.81,15.72-39.81h49.62v75.82Z" />
        <path d="M653.23,756.15h-39.36c-19.07,0-36.79-12.6-36.79-39.58s17.73-39.47,36.79-39.47h39.36c19.07,0,36.24,12.6,36.24,39.47s-17.17,39.58-36.24,39.58ZM646.77,733.18c8.47,0,14.27-3.01,14.27-16.61s-5.8-16.61-14.27-16.61h-26.42c-8.48,0-14.72,3.12-14.72,16.61s5.13,16.61,14.72,16.61h26.42Z" />
        <path d="M771.77,756.15h-39.36c-19.07,0-36.79-12.6-36.79-39.58s17.73-39.47,36.79-39.47h39.36c19.07,0,36.24,12.6,36.24,39.47s-17.17,39.58-36.24,39.58ZM765.3,733.18c8.47,0,14.27-3.01,14.27-16.61s-5.8-16.61-14.27-16.61h-26.43c-8.47,0-14.72,3.12-14.72,16.61s5.13,16.61,14.72,16.61h26.43Z" />
        <path d="M839.23,678.65l20.85,55.08,20.74-55.08h35.35l-35.12,75.82h-41.92l-35.23-75.82h35.35Z" />
        <path d="M920.08,678.65h94.22v22.41h-61.55v6.69h56.31v17.73h-56.31v6.58h61.55v22.41h-94.22v-75.82Z" />
      </g>
    </svg>
  );
}

export default function BrandLogo({
  variant = 'mark',
  size = 44,
  wordmarkWidth = 180,
  label = 'BOVIMOOVE',
  className = '',
  style = {}
}) {
  if (variant === 'wordmark') {
    return <BovimooveWordmark width={wordmarkWidth} label={label} className={className} style={style} />;
  }

  if (variant === 'lockup') {
    return (
      <div
        className={className}
        style={{
          display: 'inline-flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '12px',
          ...style
        }}
      >
        <img
          src="/favicon.svg"
          alt=""
          aria-hidden="true"
          width={size}
          height={size}
          style={{
            width: `${size}px`,
            height: `${size}px`,
            objectFit: 'contain',
            display: 'block',
            filter: 'drop-shadow(0 8px 16px rgba(4, 115, 20, 0.16))'
          }}
        />
        <BovimooveWordmark width={wordmarkWidth} label={label} />
      </div>
    );
  }

  return (
    <img
      src="/favicon.svg"
      alt={label || ''}
      aria-hidden={label ? undefined : 'true'}
      width={size}
      height={size}
      className={className}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        objectFit: 'contain',
        display: 'block',
        ...style
      }}
    />
  );
}
