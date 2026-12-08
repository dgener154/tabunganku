import { useEffect, useState } from 'react';

interface SitabLogoProps {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'light' | 'dark';
  showText?: boolean;
  subtitle?: string;
  logoUrl?: string;
}

const SAFE_DATA_IMAGE_REGEX = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

export function SitabLogo({
  size = 'md',
  variant = 'dark',
  showText = true,
  subtitle = 'Sistem Informasi Tabungan Siswa',
  logoUrl,
}: SitabLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoUrl]);

  const iconDims = size === 'sm' ? 'h-9 w-9' : size === 'lg' ? 'h-14 w-14' : 'h-11 w-11';
  const titleSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-2xl' : 'text-lg';
  const titleColor = variant === 'light' ? 'text-white' : 'text-[#0B1F3A]';
  const subColor = variant === 'light' ? 'text-slate-300' : 'text-slate-500';
  const safeLogo = logoUrl && SAFE_DATA_IMAGE_REGEX.test(logoUrl) ? logoUrl : null;

  return (
    <div className="flex items-center gap-3 select-none">
      {safeLogo && !imgFailed ? (
        <div
          className={`${iconDims} shrink-0 rounded-xl bg-white p-1 border ${
            variant === 'light' ? 'border-white/20' : 'border-slate-200'
          } flex items-center justify-center overflow-hidden`}
        >
          <img
            src={safeLogo}
            alt="Logo Lembaga"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-contain"
          />
        </div>
      ) : (
        <svg
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className={`${iconDims} shrink-0`}
          aria-label="Logo SITAB"
        >
          {/* Outer Institutional Shield / Passbook Frame */}
          <rect x="4" y="4" width="56" height="56" rx="14" fill="#0B1F3A" />
          <rect x="5" y="5" width="54" height="54" rx="13" stroke="#C89B2B" strokeWidth="1.5" strokeOpacity="0.65" />

          {/* Education Mortarboard Crest (Top) */}
          <path d="M32 11L46 16.5L32 22L18 16.5L32 11Z" fill="#DFB54A" />
          <path
            d="M23 19.2V23.4C23 25.1 27 26.5 32 26.5C37 26.5 41 25.1 41 23.4V19.2L32 22.8L23 19.2Z"
            fill="#C89B2B"
            fillOpacity="0.85"
          />

          {/* Savings Passbook & Wallet Base */}
          <rect x="14" y="28" width="36" height="23" rx="5" fill="#1D4ED8" />
          <path
            d="M14 33C14 30.2386 16.2386 28 19 28H45C47.7614 28 50 30.2386 50 33V35H14V33Z"
            fill="#2563EB"
          />

          {/* Passbook Ledger Lines */}
          <rect x="19" y="38.5" width="14" height="2.2" rx="1.1" fill="#E2E8F0" fillOpacity="0.9" />
          <rect x="19" y="43.5" width="10" height="2.2" rx="1.1" fill="#BFDBFE" fillOpacity="0.8" />

          {/* Gold Wallet Clasp & Coin */}
          <rect x="37" y="36.5" width="13" height="9" rx="4.5" fill="#0B1F3A" />
          <circle cx="42" cy="41" r="3.4" fill="#DFB54A" />
          <circle cx="42" cy="41" r="1.4" fill="#0B1F3A" />
        </svg>
      )}

      {showText && (
        <div className="min-w-0 leading-tight">
          <div className={`font-display font-extrabold tracking-tight ${titleSize} ${titleColor} whitespace-nowrap`}>
            SITAB
          </div>
          {subtitle && (
            <div className={`text-xs ${subColor} truncate max-w-[210px]`}>{subtitle}</div>
          )}
        </div>
      )}
    </div>
  );
}
