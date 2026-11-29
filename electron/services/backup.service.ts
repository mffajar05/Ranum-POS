import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ResetApplicationInput, UserPublic } from '../../src/types/pos';
import { initDatabase, type DatabaseContext } from '../db/connection';
import { logActivity } from './audit.service';
import { verifyPassword } from './auth.service';
import { requireOwner } from './rbac.service';

const REQUIRED_TABLES = [
  'users',
  'categories',
  'products',
  'transactions',
  'transaction_items',
  'stock_logs',
  'expenses',
  'activity_logs',
  'store_settings'
];

export function formatBackupFilename(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `backup_ranum_pos_${y}${m}${d}_${hh}${mm}.db`;
}

/**
 * Backup database SQLite secara aman (atomik + WAL-safe) memakai VACUUM INTO.
 * Khusus OWNER.
 */
export function backupDatabase(
  db: DatabaseSync,
  actor: UserPublic | null,
  targetFilePath: string,
  activeDbPath?: string
): { filePath: string } {
  const owner = requireOwner(actor);

  const resolvedTarget = path.resolve(targetFilePath);
  if (activeDbPath && activeDbPath !== ':memory:' && path.resolve(activeDbPath) === resolvedTarget) {
    throw new Error('File cadangan tidak boleh menimpa file database yang sedang aktif.');
  }

  fs.mkdirSync(path.dirname(resolvedTarget), { recursive: true });

  // Tulis ke file sementara terlebih dahulu lalu rename atomik agar file lama tidak rusak bila disk penuh
  const tmpTarget = `${resolvedTarget}.tmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  if (fs.existsSync(tmpTarget)) {
    fs.unlinkSync(tmpTarget);
  }

  const escapedTmpPath = tmpTarget.replace(/'/g, "''");
  try {
    db.exec(`VACUUM INTO '${escapedTmpPath}';`);
    if (fs.existsSync(resolvedTarget)) {
      fs.unlinkSync(resolvedTarget);
    }
    fs.renameSync(tmpTarget, resolvedTarget);
  } catch (err) {
    if (fs.existsSync(tmpTarget)) {
      try {
        fs.unlinkSync(tmpTarget);
      } catch {
        // ignore cleanup error
      }
    }
    throw err;
  }

  logActivity(db, {
    userId: owner.id,
    userName: owner.full_name,
    userRole: 'OWNER',
    actionType: 'DB_BACKUP',
    entityType: 'database',
    entityId: path.basename(resolvedTarget),
    summary: `Membuat cadangan database ke "${path.basename(resolvedTarget)}"`,
    metadata: { filePath: resolvedTarget }
  });

  return { filePath: resolvedTarget };
}

/**
 * Memvalidasi file .db backup sebelum menimpa database aktif:
 * - File ada & dapat dibuka SQLite
 * - PRAGMA quick_check = 'ok'
 * - Seluruh 9 tabel wajib Ranum Pos ada
 * - Minimal ada 1 akun OWNER aktif agar pengguna tidak terkunci setelah restore
 */
export function validateBackupDatabase(sourceFilePath: string): void {
  if (!fs.existsSync(sourceFilePath)) {
    throw new Error('File backup database tidak ditemukan.');
  }

  let candidate: DatabaseSync | null = null;
  try {
    candidate = new DatabaseSync(sourceFilePath, { readOnly: true });
    const check = candidate.prepare(`PRAGMA quick_check`).get() as { quick_check?: string } | undefined;
    if (check?.quick_check !== 'ok') {
      throw new Error('File backup database rusak atau gagal melewati pemeriksaan integritas.');
    }

    const tables = candidate
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .all() as Array<{ name: string }>;
    const tableSet = new Set(tables.map((t) => t.name));

    for (const reqTable of REQUIRED_TABLES) {
      if (!tableSet.has(reqTable)) {
        throw new Error(
          `File bukan database Ranum Pos yang valid (tabel "${reqTable}" tidak ditemukan).`
        );
      }
    }

    const ownerCount = candidate
      .prepare(`SELECT COUNT(*) AS total FROM users WHERE role = 'OWNER' AND is_active = 1`)
      .get() as { total: number };
    if (!ownerCount || ownerCount.total < 1) {
      throw new Error('File backup tidak memiliki akun Pemilik Toko (OWNER) yang aktif.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('File')) {
      throw err;
    }
    throw new Error('File yang dipilih bukan file database SQLite Ranum Pos yang valid.');
  } finally {
    try {
      candidate?.close();
    } catch {
      // ignore close error
    }
  }
}

/**
 * Restore database dari file backup tervalidasi secara aman:
 * 1. Validasi skema & integritas file backup
 * 2. Tutup koneksi aktif, simpan salinan darurat sementara, hapus -wal/-shm lama
 * 3. Salin file backup ke dbPath aktif & buka kembali koneksi via initDatabase()
 * 4. Catat DB_RESTORE di activity_logs
 */
export function restoreDatabase(
  currentCtx: DatabaseContext,
  actor: UserPublic | null,
  sourceFilePath: string
): DatabaseContext {
  const owner = requireOwner(actor);

  const resolvedSource = path.resolve(sourceFilePath);
  const resolvedDest = path.resolve(currentCtx.dbPath);

  if (currentCtx.dbPath === ':memory:') {
    throw new Error('Restore tidak didukung pada database in-memory.');
  }
  if (resolvedSource === resolvedDest) {
    throw new Error('File backup tidak boleh sama dengan file database yang sedang aktif.');
  }

  validateBackupDatabase(resolvedSource);

  const safetyBak = `${resolvedDest}.pre_restore.bak`;
  const walPath = `${resolvedDest}-wal`;
  const shmPath = `${resolvedDest}-shm`;

  try {
    currentCtx.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // lanjut tutup koneksi
  }
  currentCtx.db.close();

  try {
    if (fs.existsSync(resolvedDest)) {
      fs.copyFileSync(resolvedDest, safetyBak);
    }
    if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
    if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);

    fs.copyFileSync(resolvedSource, resolvedDest);
    const nextCtx = initDatabase(resolvedDest);

    // Pastikan user_id yang dicatat benar-benar ada di DB hasil restore (mencegah FK error lintas laptop)
    const matchedOwnerInRestoredDb = nextCtx.db
      .prepare(`SELECT id FROM users WHERE id = ?`)
      .get(owner.id) as { id: number } | undefined;

    logActivity(nextCtx.db, {
      userId: matchedOwnerInRestoredDb ? owner.id : null,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: 'DB_RESTORE',
      entityType: 'database',
      entityId: path.basename(resolvedSource),
      summary: `Memulihkan (Restore) database dari "${path.basename(resolvedSource)}"`,
      metadata: { restoredFrom: resolvedSource }
    });

    if (fs.existsSync(safetyBak)) {
      fs.unlinkSync(safetyBak);
    }
    return nextCtx;
  } catch (err) {
    // Pulihkan dari salinan darurat jika gagal di tengah proses
    if (fs.existsSync(safetyBak)) {
      fs.copyFileSync(safetyBak, resolvedDest);
    }
    throw err;
  }
}

/**
 * Reset menyeluruh aplikasi (Factory Reset) — KHUSUS OWNER:
 * 1. Memverifikasi ulang password Pemilik aktif (Argon2) untuk mencegah penyalahgunaan
 * 2. Membuat salinan pengaman otomatis di auto_backups/pre_reset_YYYYMMDD_HHmm.db
 * 3. Menghapus pos.db beserta -wal/-shm lalu menginisialisasi ulang DB bersih
 *    (pilihan: kosong total 0 produk atau sertakan 10 produk contoh bawaan)
 * 4. Mencatat DB_RESET di activity_logs pada DB baru
 */
export async function resetApplicationDatabase(
  currentCtx: DatabaseContext,
  actor: UserPublic | null,
  input: ResetApplicationInput
): Promise<{ nextCtx: DatabaseContext; autoBackupPath: string }> {
  const owner = requireOwner(actor);

  if (currentCtx.dbPath === ':memory:') {
    throw new Error('Reset menyeluruh tidak didukung pada database in-memory.');
  }
  if (!input.password || input.password.length < 4) {
    throw new Error('Password Pemilik wajib diisi untuk konfirmasi reset.');
  }

  const userRow = currentCtx.db
    .prepare(`SELECT password_hash FROM users WHERE id = ? AND role = 'OWNER' AND is_active = 1`)
    .get(owner.id) as { password_hash: string } | undefined;

  if (!userRow) {
    throw new Error('Akun Pemilik tidak valid.');
  }

  const validPass = await verifyPassword(userRow.password_hash, input.password);
  if (!validPass) {
    throw new Error('Password Pemilik salah. Reset menyeluruh dibatalkan.');
  }

  const resolvedDest = path.resolve(currentCtx.dbPath);
  const autoBackupDir = path.join(path.dirname(resolvedDest), 'auto_backups');
  fs.mkdirSync(autoBackupDir, { recursive: true });
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(
    now.getMinutes()
  ).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}_${String(
    now.getMilliseconds()
  ).padStart(3, '0')}`;
  const autoBackupPath = path.join(autoBackupDir, `pre_reset_${stamp}.db`);
  if (fs.existsSync(autoBackupPath)) {
    fs.unlinkSync(autoBackupPath);
  }

  // 1. Buat backup pengaman otomatis sebelum menghapus DB
  const escapedBackupPath = autoBackupPath.replace(/'/g, "''");
  currentCtx.db.exec(`VACUUM INTO '${escapedBackupPath}';`);

  // 2. Tutup koneksi & bersihkan file SQLite lama
  try {
    currentCtx.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // lanjut tutup koneksi
  }
  currentCtx.db.close();

  const walPath = `${resolvedDest}-wal`;
  const shmPath = `${resolvedDest}-shm`;
  try {
    if (fs.existsSync(resolvedDest)) fs.unlinkSync(resolvedDest);
    if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
    if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);

    // 3. Inisialisasi ulang DB segar
    const withSamples = Boolean(input.includeSampleProducts);
    const nextCtx = initDatabase(resolvedDest, {
      seedCategories: withSamples,
      seedProducts: withSamples
    });

    logActivity(nextCtx.db, {
      userId: null,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: 'DB_RESET',
      entityType: 'database',
      entityId: path.basename(autoBackupPath),
      summary: `Melakukan reset menyeluruh aplikasi (${
        withSamples ? 'dengan 5 kategori & 10 produk contoh' : 'kosong total 0 kategori & 0 produk'
      }). Cadangan pengaman: ${path.basename(autoBackupPath)}`,
      metadata: {
        includeSampleProducts: withSamples,
        autoBackupPath
      }
    });

    return { nextCtx, autoBackupPath };
  } catch (err) {
    // Pulihkan dari salinan pengaman bila terjadi kegagalan sistem file setelah koneksi ditutup
    if (fs.existsSync(autoBackupPath) && !fs.existsSync(resolvedDest)) {
      fs.copyFileSync(autoBackupPath, resolvedDest);
    }
    throw err;
  }
}
