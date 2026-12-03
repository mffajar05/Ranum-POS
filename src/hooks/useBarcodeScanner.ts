import { useEffect, useRef } from 'react';
import { BarcodeBufferDetector } from '@/lib/calculations';

interface UseBarcodeScannerOptions {
  /** Listener hanya terdaftar saat scanner diaktifkan (default: false / Mode Manual) */
  enabled: boolean;
  /** Otomatis dijeda saat modal pembayaran atau item cepat sedang terbuka */
  paused: boolean;
  onScan: (code: string) => void;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

/**
 * Global Keyboard Wedge Listener untuk scanner barcode USB / Bluetooth HID.
 * - Saat enabled = false: tidak mendaftarkan event listener sama sekali.
 * - Saat paused = true atau fokus di input teks: tidak memproses input agar ketikan manual aman.
 */
export function useBarcodeScanner({ enabled, paused, onScan }: UseBarcodeScannerOptions): void {
  const detectorRef = useRef<BarcodeBufferDetector>(new BarcodeBufferDetector(50, 3));
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled) {
      detectorRef.current.reset();
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (paused || e.ctrlKey || e.altKey || e.metaKey) return;
      if (isEditableElement(e.target)) return;

      const scanned = detectorRef.current.feedKey(e.key, performance.now());
      if (scanned) {
        e.preventDefault();
        onScanRef.current(scanned);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      detectorRef.current.reset();
    };
  }, [enabled, paused]);
}
