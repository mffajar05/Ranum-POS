import type { DatabaseSync } from 'node:sqlite';
import type {
  ActivityLog,
  ActivityLogFilter,
  AuditActionType,
  AuditActorRole,
  UserPublic
} from '../../src/types/pos';
import { requireOwner } from './rbac.service';

export interface LogActivityParams {
  userId?: number | null;
  userName: string;
  userRole: AuditActorRole;
  actionType: AuditActionType;
  entityType: string;
  entityId?: string | number | null;
  summary: string;
  metadata?: Record<string, unknown> | null;
}

/**
 * Append-only: hanya INSERT. Tidak menyediakan fungsi UPDATE maupun DELETE.
 */
export function logActivity(db: DatabaseSync, params: LogActivityParams): void {
  const stmt = db.prepare(`
    INSERT INTO activity_logs
      (user_id, user_name, user_role, action_type, entity_type, entity_id, summary, metadata_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  stmt.run(
    params.userId ?? null,
    params.userName,
    params.userRole,
    params.actionType,
    params.entityType,
    params.entityId !== undefined && params.entityId !== null ? String(params.entityId) : null,
    params.summary,
    params.metadata ? JSON.stringify(params.metadata) : null
  );
}

/**
 * Khusus OWNER: membaca riwayat Log Aktivitas dengan filter tanggal, pengguna, dan jenis aksi.
 */
export function listActivityLogs(
  db: DatabaseSync,
  actor: UserPublic | null,
  filterOrLimit?: ActivityLogFilter | number
): ActivityLog[] {
  requireOwner(actor);

  const filter: ActivityLogFilter =
    typeof filterOrLimit === 'number' ? { limit: filterOrLimit } : (filterOrLimit ?? {});

  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (filter.startDate) {
    conditions.push('date(created_at) >= date(?)');
    params.push(filter.startDate);
  }
  if (filter.endDate) {
    conditions.push('date(created_at) <= date(?)');
    params.push(filter.endDate);
  }
  if (filter.userId) {
    conditions.push('user_id = ?');
    params.push(filter.userId);
  }
  if (filter.actionType && filter.actionType !== 'ALL') {
    conditions.push('action_type = ?');
    params.push(filter.actionType);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const safeLimit = Math.max(1, Math.min(1000, Math.floor(filter.limit ?? 200)));
  params.push(safeLimit);

  const stmt = db.prepare(`
    SELECT id, user_id, user_name, user_role, action_type, entity_type, entity_id, summary, metadata_json, created_at
    FROM activity_logs
    ${whereClause}
    ORDER BY id DESC
    LIMIT ?
  `);
  return stmt.all(...params) as unknown as ActivityLog[];
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildActivityLogsCsv(logs: ActivityLog[]): string {
  const headers = [
    'ID',
    'Waktu',
    'Pengguna',
    'Peran',
    'Jenis Aktivitas',
    'Entitas',
    'ID Entitas',
    'Ringkasan'
  ];

  const rows = logs.map((l) => [
    l.id,
    l.created_at,
    l.user_name,
    l.user_role,
    l.action_type,
    l.entity_type,
    l.entity_id ?? '',
    l.summary
  ]);

  return `\uFEFF${[headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')}`;
}
