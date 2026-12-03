import { useCallback, useEffect, useState } from 'react';
import { FileSpreadsheet, RefreshCw, RotateCcw, ShieldAlert } from 'lucide-react';
import type { ActivityLog, UserPublic } from '@/types/pos';
import { getAuditActionMeta } from '@/lib/audit';
import { formatDateTimeId } from '@/lib/format';
import { getPosApi, unwrapResult } from '@/lib/ipc';
import { useToastStore } from '@/store/useToastStore';

const ROLE_LABELS: Record<string, string> = {
  OWNER: 'Pemilik',
  CASHIER: 'Kasir',
  SYSTEM: 'Sistem'
};

const TONE_BADGE: Record<string, string> = {
  teal: 'bg-accent-teal/15 text-accent-teal',
  orange: 'bg-brand-orange/15 text-brand-orange-hover',
  navy: 'bg-brand-navy/10 text-brand-navy',
  mustard: 'bg-accent-mustard/25 text-text-primary',
  danger: 'bg-danger/15 text-danger'
};

const ACTION_OPTIONS = [
  'LOGIN',
  'LOGOUT',
  'LOGIN_FAILED',
  'UNAUTHORIZED_ACCESS',
  'TX_CREATE',
  'TX_VOID',
  'RECEIPT_REPRINT',
  'PRODUCT_CREATE',
  'PRODUCT_UPDATE',
  'PRODUCT_DEACTIVATE',
  'CATEGORY_CREATE',
  'CATEGORY_UPDATE',
  'CATEGORY_DELETE',
  'STOCK_RESTOCK',
  'STOCK_INTERNAL_USE',
  'STOCK_DAMAGED_LOST',
  'STOCK_ADJUSTMENT',
  'EXPENSE_CREATE',
  'EXPENSE_UPDATE',
  'EXPENSE_DELETE',
  'EXPENSE_CATEGORY_CREATE',
  'EXPENSE_CATEGORY_UPDATE',
  'EXPENSE_CATEGORY_DELETE',
  'USER_CREATE',
  'USER_UPDATE',
  'USER_DEACTIVATE',
  'SETTINGS_UPDATE',
  'VOUCHER_CREATE',
  'VOUCHER_UPDATE',
  'VOUCHER_DELETE',
  'SUPPLIER_CREATE',
  'SUPPLIER_UPDATE',
  'SUPPLIER_DELETE',
  'SUPPLIER_PRICE_UPSERT',
  'SUPPLIER_PRICE_DELETE',
  'DB_BACKUP',
  'DB_RESTORE',
  'DB_RESET'
];

export function AuditLogPage() {
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [loading, setLoading] = useState(false);

  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [userId, setUserId] = useState<string>('ALL');
  const [actionType, setActionType] = useState<string>('ALL');

  const showToast = useToastStore((s) => s.showToast);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const data = unwrapResult(
        await getPosApi().listActivityLogs({
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          userId: userId === 'ALL' ? null : Number(userId),
          actionType: actionType === 'ALL' ? 'ALL' : actionType,
          limit: 200
        })
      );
      setLogs(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat Log Aktivitas.', 'error');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate, userId, actionType, showToast]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    void getPosApi()
      .listUsers()
      .then((res) => setUsers(unwrapResult(res)))
      .catch(() => undefined);
  }, []);

  const handleExportExcel = async () => {
    try {
      const res = unwrapResult(
        await getPosApi().exportActivityLogsExcel({
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          userId: userId === 'ALL' ? null : Number(userId),
          actionType: actionType === 'ALL' ? 'ALL' : actionType
        })
      );
      if (res) {
        showToast(`Log Aktivitas berhasil diekspor ke Excel (${res.rowCount} baris).`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengekspor log aktivitas.', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-brand-navy">Log Aktivitas</h2>
          <p className="text-sm text-text-muted">
            Catatan riwayat aktivitas toko bersifat <strong>permanen</strong> (tidak dapat diubah atau dihapus).
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-soft bg-card px-3.5 py-2 text-xs font-semibold text-brand-navy hover:bg-subtle"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-accent-teal" />
            <span>Ekspor Excel (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={loadLogs}
            disabled={loading}
            className="btn-secondary inline-flex items-center gap-2 px-3.5 py-2 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Muat Ulang</span>
          </button>
        </div>
      </div>

      {/* Bar Filter Audit */}
      <div className="card-ranum flex flex-wrap items-end gap-2.5 p-3.5">
        <div className="min-w-[145px] flex-1">
          <label className="mb-1 block text-[11px] font-semibold text-text-muted">Dari Tanggal</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => {
              const v = e.target.value;
              setStartDate(v);
              if (v && endDate && v > endDate) setEndDate(v);
            }}
            className="input-ranum w-full px-3 py-2 text-xs"
            aria-label="Tanggal mulai"
          />
        </div>
        <div className="min-w-[145px] flex-1">
          <label className="mb-1 block text-[11px] font-semibold text-text-muted">Sampai Tanggal</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => {
              const v = e.target.value;
              setEndDate(v);
              if (v && startDate && v < startDate) setStartDate(v);
            }}
            className="input-ranum w-full px-3 py-2 text-xs"
            aria-label="Tanggal akhir"
          />
        </div>
        <div className="min-w-[160px] flex-1">
          <label className="mb-1 block text-[11px] font-semibold text-text-muted">Pengguna</label>
          <select
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            className="input-ranum w-full px-3 py-2 text-xs"
          >
            <option value="ALL">Semua Pengguna</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name} ({u.role === 'OWNER' ? 'Pemilik' : 'Kasir'})
              </option>
            ))}
          </select>
        </div>
        <div className="min-w-[180px] flex-1">
          <label className="mb-1 block text-[11px] font-semibold text-text-muted">Jenis Aktivitas</label>
          <select
            value={actionType}
            onChange={(e) => setActionType(e.target.value)}
            className="input-ranum w-full px-3 py-2 text-xs"
          >
            <option value="ALL">Semua Jenis Aktivitas</option>
            {ACTION_OPTIONS.map((act) => (
              <option key={act} value={act}>
                {getAuditActionMeta(act).label}
              </option>
            ))}
          </select>
        </div>
        {(startDate || endDate || userId !== 'ALL' || actionType !== 'ALL') && (
          <button
            type="button"
            onClick={() => {
              setStartDate('');
              setEndDate('');
              setUserId('ALL');
              setActionType('ALL');
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-border-soft bg-card px-2.5 py-2 text-xs font-semibold text-text-muted hover:bg-subtle hover:text-text-primary"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
        )}
      </div>

      <div className="card-ranum overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-soft bg-subtle text-xs font-semibold text-text-muted">
                <th className="px-4 py-3">Waktu</th>
                <th className="px-4 py-3">Pengguna</th>
                <th className="px-4 py-3">Aksi</th>
                <th className="px-4 py-3">Ringkasan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-soft">
              {logs.map((log) => {
                const meta = getAuditActionMeta(log.action_type);
                return (
                  <tr key={log.id} className="hover:bg-subtle/50">
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-text-muted tabular-nums">
                      {formatDateTimeId(log.created_at)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className="font-medium text-text-primary">{log.user_name}</span>
                      <span className="ml-2 rounded-full bg-subtle px-2 py-0.5 text-[10px] font-semibold text-text-muted">
                        {ROLE_LABELS[log.user_role] ?? log.user_role}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE_BADGE[meta.tone]}`}
                      >
                        {meta.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-text-primary">{log.summary}</td>
                  </tr>
                );
              })}
              {loading && logs.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-sm text-text-muted">
                    Memuat catatan aktivitas...
                  </td>
                </tr>
              )}
              {!loading && logs.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-sm text-text-muted">
                    <div className="inline-flex items-center gap-2">
                      <ShieldAlert className="h-4 w-4" />
                      <span>Belum ada catatan aktivitas sesuai filter.</span>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
