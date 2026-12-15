import React from 'react';

interface RupiahInputProps {
  value: number;
  onChange: (value: number) => void;
  placeholder?: string;
  className?: string;
  required?: boolean;
  suffix?: string;
}

export const RupiahInput: React.FC<RupiahInputProps> = ({
  value,
  onChange,
  placeholder = '0',
  className = '',
  required = false,
  suffix,
}) => {
  const numeric = Math.max(0, Math.round(Number(value) || 0));
  const formatted = numeric > 0 ? numeric.toLocaleString('id-ID') : '';

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digitsOnly = e.target.value.replace(/[^0-9]/g, '');
    onChange(digitsOnly ? Number(digitsOnly) : 0);
  };

  return (
    <div className="relative flex items-center">
      <span
        className="pointer-events-none absolute left-3 text-xs font-bold select-none"
        style={{ color: 'var(--brand-blue)' }}
      >
        Rp.
      </span>
      <input
        type="text"
        inputMode="numeric"
        required={required}
        value={formatted}
        onChange={handleChange}
        placeholder={placeholder}
        className={`fl-input font-mono-num !pl-10 ${suffix ? '!pr-14' : ''} ${className}`}
      />
      {suffix && (
        <span
          className="pointer-events-none absolute right-3 text-[11px] font-medium select-none"
          style={{ color: 'var(--text-3)' }}
        >
          {suffix}
        </span>
      )}
    </div>
  );
};
