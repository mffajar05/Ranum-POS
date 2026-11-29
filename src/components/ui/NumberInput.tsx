import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type InputHTMLAttributes
} from 'react';
import { formatThousandId } from '@/lib/format';

export interface NumberInputProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'onChange' | 'min' | 'max'
  > {
  value: number | null;
  onValueChange: (next: number) => void;
  onNullableChange?: (next: number | null) => void;
  allowNull?: boolean;
  min?: number;
  max?: number;
  /** Tampilkan kosong (placeholder) ketika nilai 0 */
  emptyWhenZero?: boolean;
}

function countDigitsBefore(str: string, cursorIndex: number): number {
  let count = 0;
  for (let i = 0; i < Math.min(str.length, cursorIndex); i++) {
    if (str[i] >= '0' && str[i] <= '9') count++;
  }
  return count;
}

function findCursorForDigitIndex(formatted: string, targetDigits: number): number {
  if (targetDigits <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (formatted[i] >= '0' && formatted[i] <= '9') {
      seen++;
      if (seen === targetDigits) return i + 1;
    }
  }
  return formatted.length;
}

export function NumberInput({
  value,
  onValueChange,
  onNullableChange,
  allowNull = false,
  min = 0,
  max,
  emptyWhenZero = false,
  onFocus,
  onBlur,
  className = '',
  ...rest
}: NumberInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const pendingCursorDigitsRef = useRef<number | null>(null);

  const computeFormattedFromProp = (v: number | null): string => {
    if (v === null || !Number.isFinite(v)) return '';
    if (emptyWhenZero && v === 0) return '';
    return formatThousandId(v);
  };

  const displayValue = draft !== null ? draft : computeFormattedFromProp(value);

  // Sinkronkan draft bila nilai diubah dari luar saat input masih fokus (mis. klik tombol "Uang Pas")
  useEffect(() => {
    if (draft === null) return;
    const rawDigits = draft.replace(/\D+/g, '');
    if (rawDigits === '') {
      if (value !== null && value !== 0 && !(min > 0 && value === min)) {
        setDraft(formatThousandId(value));
      }
      return;
    }
    const parsedDraft = Number.parseInt(rawDigits, 10);
    if (value !== null && Number.isFinite(value) && parsedDraft !== value) {
      setDraft(computeFormattedFromProp(value));
    }
  }, [value]);

  // Pulihkan posisi kursor dengan presisi setelah pemisah ribuan '.' disisipkan
  useEffect(() => {
    if (pendingCursorDigitsRef.current === null || !inputRef.current) return;
    if (document.activeElement === inputRef.current) {
      const nextPos = findCursorForDigitIndex(displayValue, pendingCursorDigitsRef.current);
      inputRef.current.setSelectionRange(nextPos, nextPos);
    }
    pendingCursorDigitsRef.current = null;
  }, [displayValue]);

  const emitChange = (nextNum: number | null) => {
    if (allowNull && onNullableChange) {
      onNullableChange(nextNum);
    }
    if (nextNum !== null) {
      onValueChange(nextNum);
    } else if (!allowNull) {
      onValueChange(min > 0 ? min : 0);
    }
  };

  const handleFocus = (e: FocusEvent<HTMLInputElement>) => {
    setDraft(computeFormattedFromProp(value));
    const target = e.currentTarget;
    window.requestAnimationFrame(() => {
      target.select();
    });
    onFocus?.(e);
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const cursor = e.target.selectionStart ?? raw.length;
    const digitsBeforeCursor = countDigitsBefore(raw, cursor);
    const digitsOnly = raw.replace(/\D+/g, '');

    if (digitsOnly === '') {
      pendingCursorDigitsRef.current = 0;
      setDraft('');
      if (allowNull) {
        emitChange(null);
      } else if (emptyWhenZero) {
        emitChange(0);
      }
      return;
    }

    // Hilangkan leading zero berlebih (contoh "005" -> "5"), tetapi izinkan tunggal "0"
    const trimmedLeading = digitsOnly.replace(/^0+(?=\d)/, '');
    const removedLeadingZeros = digitsOnly.length - trimmedLeading.length;
    const adjustedDigitsBefore = Math.max(0, digitsBeforeCursor - removedLeadingZeros);

    // Batasi maksimal 15 digit agar aman di batas integer JavaScript & SQLite
    const safeSlice = trimmedLeading.slice(0, 15);
    let parsed = Number.parseInt(safeSlice, 10);
    if (!Number.isFinite(parsed)) parsed = 0;
    if (max !== undefined && parsed > max) {
      parsed = max;
    }

    const formatted = emptyWhenZero && parsed === 0 ? '' : formatThousandId(parsed);
    pendingCursorDigitsRef.current = Math.min(
      adjustedDigitsBefore,
      formatted.replace(/\D+/g, '').length
    );
    setDraft(formatted);
    emitChange(parsed);
  };

  const handleBlur = (e: FocusEvent<HTMLInputElement>) => {
    const rawDigits = (draft ?? '').replace(/\D+/g, '');
    if (rawDigits === '') {
      if (allowNull) {
        emitChange(null);
      } else if (emptyWhenZero) {
        emitChange(0);
      } else {
        emitChange(min);
      }
    } else {
      let parsed = Number.parseInt(rawDigits, 10);
      if (!Number.isFinite(parsed)) {
        parsed = emptyWhenZero ? 0 : min;
      } else if (parsed === 0 && emptyWhenZero) {
        parsed = 0;
      } else if (parsed < min) {
        parsed = min;
      }
      if (max !== undefined && parsed > max) {
        parsed = max;
      }
      emitChange(parsed);
    }
    setDraft(null);
    onBlur?.(e);
  };

  return (
    <input
      {...rest}
      ref={inputRef}
      type="text"
      inputMode="numeric"
      value={displayValue}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      className={className}
    />
  );
}
