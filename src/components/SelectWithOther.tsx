import React, { useState } from 'react';

export interface SelectOptionItem {
  value: string;
  label: string;
}

interface SelectWithOtherProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOptionItem[];
  placeholder: string;
  otherLabel: string;
  otherPlaceholder?: string;
  ariaLabel?: string;
  className?: string;
}

const OTHER_SENTINEL = '__OTHER__';

/**
 * Mobile-friendly dropdown that defaults to curated choices while always offering
 * an "Other / Custom" option that reveals an inline text field so users are never stuck.
 */
export function SelectWithOther({
  value,
  onChange,
  options,
  placeholder,
  otherLabel,
  otherPlaceholder,
  ariaLabel,
  className = '',
}: SelectWithOtherProps) {
  const isKnownOption = value === '' || options.some((opt) => opt.value === value);
  const [forceOther, setForceOther] = useState(false);

  const showingOther = forceOther || (!isKnownOption && value !== '');

  return (
    <div className={`space-y-2 ${className}`}>
      <select
        aria-label={ariaLabel}
        value={showingOther ? OTHER_SENTINEL : value}
        onChange={(e) => {
          const picked = e.target.value;
          if (picked === OTHER_SENTINEL) {
            setForceOther(true);
            if (isKnownOption) onChange('');
          } else {
            setForceOther(false);
            onChange(picked);
          }
        }}
        className="w-full min-w-0 max-w-full h-11 px-3.5 rounded-xl border border-bm-border bg-white text-base sm:text-sm text-bm-navy focus:outline-none focus:ring-2 focus:ring-bm-teal/30 focus:border-bm-teal transition-colors"
      >
        <option value="">{placeholder}</option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
        <option value={OTHER_SENTINEL}>{otherLabel}</option>
      </select>

      {showingOther && (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={otherPlaceholder || otherLabel}
          className="w-full min-w-0 max-w-full h-11 px-3.5 rounded-xl border border-bm-teal/60 bg-white text-base sm:text-sm text-bm-navy placeholder:text-bm-muted/65 focus:outline-none focus:ring-2 focus:ring-bm-teal/30 focus:border-bm-teal"
        />
      )}
    </div>
  );
}
