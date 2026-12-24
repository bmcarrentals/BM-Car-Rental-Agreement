import React from 'react';
import type { DamageMarker, DamageType } from '../types/agreement';

interface VehicleDamageDiagramProps {
  markers: DamageMarker[];
  interactive?: boolean;
  activeDamageType?: DamageType;
  onAddMarker?: (x: number, y: number) => void;
  onRemoveMarker?: (id: string) => void;
  compact?: boolean;
  className?: string;
}

const DAMAGE_COLORS: Record<DamageType, string> = {
  scratch: '#DC2626',
  dent: '#EA580C',
  crack: '#7C3AED',
  missing: '#0F172A',
};

/**
 * Bilingual 5-view vehicle inspection diagram matching Page 3 of the BM Car Rental PDF:
 * Top view (center), Right side (الجنب اليمين), Left side (الجنب اليسار), Front (الأمام), Rear (الخلف).
 */
export function VehicleDamageDiagram({
  markers,
  interactive = false,
  onAddMarker,
  onRemoveMarker,
  compact = false,
  className = '',
}: VehicleDamageDiagramProps) {
  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!interactive || !onAddMarker) return;
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 1000) / 10;
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 1000) / 10;
    onAddMarker(Math.max(2, Math.min(98, x)), Math.max(2, Math.min(98, y)));
  };

  return (
    <div className={`relative w-full select-none ${className}`}>
      <svg
        viewBox="0 0 460 280"
        xmlns="http://www.w3.org/2000/svg"
        onClick={handleSvgClick}
        className={`w-full h-auto block ${interactive ? 'cursor-crosshair' : ''}`}
        role={interactive ? 'button' : 'img'}
        aria-label="Vehicle damage inspection diagram"
      >
        <rect x="0" y="0" width="460" height="280" fill="#FFFFFF" />

        {/* Arabic directional labels matching BM Car Rental contract PDF */}
        <text
          x="230"
          y="16"
          textAnchor="middle"
          fontSize="12"
          fontWeight="700"
          fill="#0D2538"
          fontFamily="Cairo, sans-serif"
        >
          الجنب اليمين
        </text>
        <text
          x="230"
          y="272"
          textAnchor="middle"
          fontSize="12"
          fontWeight="700"
          fill="#0D2538"
          fontFamily="Cairo, sans-serif"
        >
          الجنب اليسار
        </text>
        <text
          x="18"
          y="144"
          textAnchor="middle"
          fontSize="12"
          fontWeight="700"
          fill="#0D2538"
          fontFamily="Cairo, sans-serif"
          transform="rotate(-90 18 144)"
        >
          الأمام
        </text>
        <text
          x="442"
          y="144"
          textAnchor="middle"
          fontSize="12"
          fontWeight="700"
          fill="#0D2538"
          fontFamily="Cairo, sans-serif"
          transform="rotate(90 442 144)"
        >
          الخلف
        </text>

        {/* Subtle English micro directional hints */}
        {!compact && (
          <>
            <text x="230" y="27" textAnchor="middle" fontSize="8" fill="#64748B" fontFamily="Plus Jakarta Sans, sans-serif">
              Right side
            </text>
            <text x="230" y="259" textAnchor="middle" fontSize="8" fill="#64748B" fontFamily="Plus Jakarta Sans, sans-serif">
              Left side
            </text>
            <text x="31" y="144" textAnchor="middle" fontSize="8" fill="#64748B" fontFamily="Plus Jakarta Sans, sans-serif" transform="rotate(-90 31 144)">
              Front
            </text>
            <text x="429" y="144" textAnchor="middle" fontSize="8" fill="#64748B" fontFamily="Plus Jakarta Sans, sans-serif" transform="rotate(90 429 144)">
              Rear
            </text>
          </>
        )}

        {/* RIGHT SIDE PROFILE (top) */}
        <g transform="translate(120, 34)" stroke="#0D2538" strokeWidth="1.4" fill="none" strokeLinejoin="round">
          <path d="M12 34 L12 24 C12 20 18 18 28 17 L64 14 L92 3 C106 1 146 1 164 4 L196 15 L212 18 C217 20 218 24 218 28 L218 34 Z" fill="#F8FAFC" />
          {/* Windows */}
          <path d="M72 15 L96 6 L126 6 L126 15 Z" fill="#FFFFFF" />
          <path d="M132 6 L160 6 L186 15 L132 15 Z" fill="#FFFFFF" />
          {/* Door lines */}
          <line x1="129" y1="6" x2="129" y2="33" />
          <line x1="69" y1="16" x2="72" y2="33" />
          <line x1="186" y1="15" x2="184" y2="33" />
          {/* Door handles */}
          <line x1="115" y1="21" x2="122" y2="21" strokeWidth="1.8" />
          <line x1="156" y1="21" x2="163" y2="21" strokeWidth="1.8" />
          {/* Wheels */}
          <circle cx="50" cy="34" r="11" fill="#FFFFFF" strokeWidth="1.6" />
          <circle cx="50" cy="34" r="5" />
          <circle cx="176" cy="34" r="11" fill="#FFFFFF" strokeWidth="1.6" />
          <circle cx="176" cy="34" r="5" />
        </g>

        {/* FRONT VIEW (left) */}
        <g transform="translate(42, 102)" stroke="#0D2538" strokeWidth="1.4" fill="none" strokeLinejoin="round">
          <path d="M8 58 L8 38 C8 32 12 28 18 25 L24 8 C26 4 32 2 40 2 C48 2 54 4 56 8 L62 25 C68 28 72 32 72 38 L72 58 Z" fill="#F8FAFC" />
          {/* Windshield */}
          <path d="M22 25 L27 9 C29 6 51 6 53 9 L58 25 Z" fill="#FFFFFF" />
          {/* Mirrors */}
          <rect x="3" y="21" width="7" height="5" rx="2" fill="#FFFFFF" />
          <rect x="70" y="21" width="7" height="5" rx="2" fill="#FFFFFF" />
          {/* Headlights & grille */}
          <rect x="12" y="34" width="13" height="6" rx="2" fill="#FFFFFF" />
          <rect x="55" y="34" width="13" height="6" rx="2" fill="#FFFFFF" />
          <rect x="28" y="36" width="24" height="7" rx="1.5" fill="#FFFFFF" />
          <line x1="28" y1="39.5" x2="52" y2="39.5" strokeWidth="0.9" />
          <rect x="20" y="48" width="40" height="5" rx="1" fill="#FFFFFF" />
          {/* Tires */}
          <rect x="10" y="58" width="11" height="10" rx="2" fill="#0D2538" />
          <rect x="59" y="58" width="11" height="10" rx="2" fill="#0D2538" />
        </g>

        {/* TOP-DOWN VIEW (center) */}
        <g transform="translate(132, 92)" stroke="#0D2538" strokeWidth="1.5" fill="none" strokeLinejoin="round">
          {/* Outer car body */}
          <path
            d="M14 14 C22 6 38 4 58 4 L148 4 C168 4 184 7 192 16 C196 22 197 34 197 48 C197 62 196 74 192 80 C184 89 168 92 148 92 L58 92 C38 92 22 90 14 82 C8 74 6 62 6 48 C6 34 8 22 14 14 Z"
            fill="#F8FAFC"
          />
          {/* Side mirrors */}
          <path d="M58 4 L64 -4 L70 4" fill="#FFFFFF" />
          <path d="M58 92 L64 100 L70 92" fill="#FFFFFF" />
          {/* Hood creases */}
          <path d="M18 22 C30 20 44 19 56 18" strokeWidth="1" stroke="#64748B" />
          <path d="M18 74 C30 76 44 77 56 78" strokeWidth="1" stroke="#64748B" />
          {/* Windshield */}
          <path d="M56 16 C64 15 70 15 74 17 L74 79 C70 81 64 81 56 80 Z" fill="#FFFFFF" />
          {/* Roof */}
          <rect x="76" y="18" width="66" height="60" rx="6" fill="#FFFFFF" />
          {/* Pillar / sunroof subtle line */}
          <line x1="108" y1="18" x2="108" y2="78" strokeWidth="0.9" stroke="#CBD5E1" />
          {/* Rear window */}
          <path d="M144 17 C153 16 162 18 166 22 L166 74 C162 78 153 80 144 79 Z" fill="#FFFFFF" />
          {/* Trunk line */}
          <path d="M168 24 L188 26 L188 70 L168 72" strokeWidth="1" stroke="#64748B" />
          {/* Headlights */}
          <path d="M8 22 C13 18 18 16 22 17" strokeWidth="2" />
          <path d="M8 74 C13 78 18 80 22 79" strokeWidth="2" />
          {/* Taillights */}
          <path d="M192 22 L196 28" strokeWidth="2.2" stroke="#991B1B" />
          <path d="M192 74 L196 68" strokeWidth="2.2" stroke="#991B1B" />
          {/* Side windows */}
          <line x1="60" y1="12" x2="160" y2="12" strokeWidth="1" />
          <line x1="60" y1="84" x2="160" y2="84" strokeWidth="1" />
        </g>

        {/* REAR VIEW (right) */}
        <g transform="translate(338, 102)" stroke="#0D2538" strokeWidth="1.4" fill="none" strokeLinejoin="round">
          <path d="M8 58 L8 36 C8 30 12 26 17 24 L23 8 C25 4 31 2 40 2 C49 2 55 4 57 8 L63 24 C68 26 72 30 72 36 L72 58 Z" fill="#F8FAFC" />
          {/* Rear glass */}
          <path d="M21 24 L26 9 C28 6 52 6 54 9 L59 24 Z" fill="#FFFFFF" />
          {/* Taillights */}
          <rect x="11" y="31" width="14" height="6" rx="1.5" fill="#FFFFFF" stroke="#991B1B" />
          <rect x="55" y="31" width="14" height="6" rx="1.5" fill="#FFFFFF" stroke="#991B1B" />
          {/* Plate */}
          <rect x="30" y="33" width="20" height="8" rx="1" fill="#FFFFFF" />
          {/* Bumper */}
          <line x1="8" y1="49" x2="72" y2="49" strokeWidth="1" />
          {/* Exhaust tips */}
          <circle cx="20" cy="54" r="2.2" fill="#FFFFFF" />
          <circle cx="60" cy="54" r="2.2" fill="#FFFFFF" />
          {/* Tires */}
          <rect x="10" y="58" width="11" height="10" rx="2" fill="#0D2538" />
          <rect x="59" y="58" width="11" height="10" rx="2" fill="#0D2538" />
        </g>

        {/* LEFT SIDE PROFILE (bottom) */}
        <g transform="translate(120, 200)" stroke="#0D2538" strokeWidth="1.4" fill="none" strokeLinejoin="round">
          <path d="M12 34 L12 28 C12 24 13 20 18 18 L34 15 L66 4 C84 1 124 1 138 3 L166 14 L202 17 C212 18 218 20 218 24 L218 34 Z" fill="#F8FAFC" />
          {/* Windows */}
          <path d="M44 15 L70 6 L98 6 L98 15 Z" fill="#FFFFFF" />
          <path d="M104 6 L134 6 L158 15 L104 15 Z" fill="#FFFFFF" />
          {/* Door lines */}
          <line x1="101" y1="6" x2="101" y2="33" />
          <line x1="44" y1="15" x2="46" y2="33" />
          <line x1="161" y1="16" x2="158" y2="33" />
          {/* Door handles */}
          <line x1="108" y1="21" x2="115" y2="21" strokeWidth="1.8" />
          <line x1="67" y1="21" x2="74" y2="21" strokeWidth="1.8" />
          {/* Wheels */}
          <circle cx="54" cy="34" r="11" fill="#FFFFFF" strokeWidth="1.6" />
          <circle cx="54" cy="34" r="5" />
          <circle cx="180" cy="34" r="11" fill="#FFFFFF" strokeWidth="1.6" />
          <circle cx="180" cy="34" r="5" />
        </g>

        {/* Damage markers overlay */}
        {markers.map((marker, index) => {
          const cx = (marker.x / 100) * 460;
          const cy = (marker.y / 100) * 280;
          const color = DAMAGE_COLORS[marker.type] || '#DC2626';
          return (
            <g
              key={marker.id}
              onClick={(e) => {
                if (interactive && onRemoveMarker) {
                  e.stopPropagation();
                  onRemoveMarker(marker.id);
                }
              }}
              className={interactive ? 'cursor-pointer' : ''}
            >
              <circle cx={cx} cy={cy} r="9.5" fill={color} fillOpacity="0.92" stroke="#FFFFFF" strokeWidth="1.8" />
              <text
                x={cx}
                y={cy + 3.2}
                textAnchor="middle"
                fontSize="9"
                fontWeight="700"
                fill="#FFFFFF"
                fontFamily="IBM Plex Mono, monospace"
              >
                {index + 1}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
