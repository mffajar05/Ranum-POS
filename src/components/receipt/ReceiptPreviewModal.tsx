import { useEffect, useState } from 'react';
import { Printer, X } from 'lucide-react';
import type { StoreSettings, TransactionDetail } from '@/types/pos';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { useToastStore } from '@/store/useToastStore';
import { ReceiptTemplate } from './ReceiptTemplate';

interface ReceiptPreviewModalProps {
  transaction: TransactionDetail | null;
  settings: StoreSettings | null;
  isReprint: boolean;
  onClose: () => void;
}

export function ReceiptPreviewModal({
  transaction,
  settings,
  isReprint,
  onClose
}: ReceiptPreviewModalProps) {
  const showToast = useToastStore((s) => s.showToast);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (!transaction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [transaction, onClose]);

  if (!transaction || !settings) return null;

  const handlePrint = async () => {
    setPrinting(true);
    try {
      const res = unwrapResult(await getPosApi().printReceipt(transaction.id, isReprint));
      if (res.printed) {
        showToast(
          isReprint
            ? `Cetak ulang struk ${transaction.invoice_number} dikirim ke printer.`
            : `Struk ${transaction.invoice_number} dikirim ke printer.`,
          'success'
        );
      } else {
        showToast('Pencetakan dibatalkan.', 'info');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mencetak struk.', 'error');
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
    >
      <div className="card-ranum flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-border-soft px-5 py-3.5">
          <div>
            <h3 className="text-base font-bold text-brand-navy">
              Pratinjau Struk ({settings.paper_width})
            </h3>
            <p className="text-xs text-text-muted">{transaction.invoice_number}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-text-muted hover:bg-subtle"
            aria-label="Tutup pratinjau struk"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto bg-canvas/70 p-5">
          <ReceiptTemplate transaction={transaction} settings={settings} />
        </div>

        <div className="flex justify-end gap-2.5 border-t border-border-soft bg-card px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border-soft px-4 py-2 text-sm font-semibold text-text-primary hover:bg-subtle"
          >
            Tutup
          </button>
          <button
            type="button"
            disabled={printing}
            onClick={handlePrint}
            className="btn-primary inline-flex items-center gap-2 px-5 py-2 text-sm"
          >
            <Printer className="h-4 w-4" />
            <span>{printing ? 'Mencetak...' : isReprint ? 'Cetak Ulang Struk' : 'Cetak Struk'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
