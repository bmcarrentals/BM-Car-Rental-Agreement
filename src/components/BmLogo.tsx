interface BmLogoProps {
  className?: string;
  variant?: 'onDark' | 'brand';
}

/**
 * Exact cropped BM monogram faithfully recreating the Bin Mohammed Luxury Car Rental
 * metallic gold "B" (open-left sweeping bars) and crisp geometric "M".
 */
export function BmLogo({ className = 'h-9 w-auto', variant = 'onDark' }: BmLogoProps) {
  const mColor = variant === 'onDark' ? '#FFFFFF' : '#141414';
  const gradId = variant === 'onDark' ? 'bmGoldOnDark' : 'bmGoldOnLight';

  return (
    <svg
      viewBox="0 0 218 104"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      role="img"
      aria-label="BM Logo"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="112" y2="104" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#9E762A" />
          <stop offset="22%" stopColor="#DEC070" />
          <stop offset="46%" stopColor="#F4E0A3" />
          <stop offset="68%" stopColor="#C19744" />
          <stop offset="100%" stopColor="#9A7225" />
        </linearGradient>
      </defs>

      {/* Stylized open-left metallic gold B */}
      <path
        d="M5 7 H79 C99 7 111 17 111 33 C111 45 103 52 93 55 C106 58 115 67 115 80 C115 95 102 103 80 103 H5 L15 93 H79 C94 93 103 87 103 77 C103 65 94 59 77 59 H26 L18 50 H76 C90 50 99 44 99 34 C99 24 90 17 77 17 H15 L5 7 Z"
        fill={`url(#${gradId})`}
      />

      {/* Sharp angled M sitting right beside the B */}
      <path
        d="M118 39 L154 78 L199 34 V103 H211 V9 L154 64 L126 33 L118 39 Z"
        fill={mColor}
      />
    </svg>
  );
}
