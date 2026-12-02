import { useId } from "react";

export default function Logo({ size = 28, className = "" }: { size?: number; className?: string }) {
  const uid = useId().replace(/[:]/g, "");
  const tile = `ol-tile-${uid}`;
  const glow = `ol-glow-${uid}`;
  const sheen = `ol-sheen-${uid}`;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label="OfferLab" className={className}>
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#3b3b42" />
          <stop offset="0.55" stopColor="#1f1f24" />
          <stop offset="1" stopColor="#101014" />
        </linearGradient>
        <radialGradient id={glow} cx="0.78" cy="0.94" r="0.9">
          <stop offset="0" stopColor="#0a84ff" stopOpacity="0.34" />
          <stop offset="1" stopColor="#0a84ff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={sheen} x1="0" y1="0" x2="0.55" y2="1">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.2" />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9.5" fill={`url(#${tile})`} />
      <rect width="32" height="32" rx="9.5" fill={`url(#${glow})`} />
      <rect width="32" height="32" rx="9.5" fill={`url(#${sheen})`} />
      <rect x="0.75" y="0.75" width="30.5" height="30.5" rx="8.85" fill="none" stroke="#ffffff" strokeOpacity="0.1" strokeWidth="1" />
      <path
        d="M9.8 17.4 L13.8 21.4 L22.8 11.4 M19.2 11.4 H22.8 V15"
        fill="none"
        stroke="#ffffff"
        strokeWidth="3.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
