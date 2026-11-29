import { hash, verify } from '@node-rs/argon2';
import type { DatabaseSync } from 'node:sqlite';
import type {
  BootstrapInfo,
  CreateUserInput,
  LoginInput,
  SetupOwnerInput,
  StoreSettings,
  UserPublic
} from '../../src/types/pos';
import { logActivity } from './audit.service';
import { requireOwner } from './rbac.service';

interface UserRow extends UserPublic {
  password_hash: string;
}

const ARGON2_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  outputLen: 32,
  parallelism: 1
};

export async function hashPassword(plain: string): Promise<string> {
  return hash(plain, ARGON2_OPTIONS);
}

export async function verifyPassword(hashed: string, plain: string): Promise<boolean> {
  try {
    return await verify(hashed, plain);
  } catch {
    return false;
  }
}

function toPublicUser(row: UserRow): UserPublic {
  return {
    id: row.id,
    full_name: row.full_name,
    username: row.username,
    role: row.role,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export function getStoreSettings(db: DatabaseSync): StoreSettings {
  const row = db.prepare(`SELECT * FROM store_settings WHERE id = 1`).get() as unknown as StoreSettings;
  return row;
}

export function setRememberedSession(db: DatabaseSync, userId: number | null): void {
  db.prepare(`UPDATE store_settings SET remembered_user_id = ? WHERE id = 1`).run(userId);
}

export function clearRememberedSession(db: DatabaseSync): void {
  db.prepare(`UPDATE store_settings SET remembered_user_id = NULL WHERE id = 1`).run();
}

/**
 * Memulihkan sesi pengguna yang sebelumnya memilih "Tetap masuk di perangkat ini".
 * Memvalidasi ulang kebijakan allow_remember_login serta status aktif akun di tabel users.
 */
export function restoreRememberedSession(db: DatabaseSync): UserPublic | null {
  const settings = getStoreSettings(db);
  if (!settings || settings.allow_remember_login !== 1 || !settings.remembered_user_id) {
    return null;
  }

  const user = db
    .prepare(
      `SELECT id, full_name, username, role, is_active, created_at, updated_at
       FROM users
       WHERE id = ? AND is_active = 1`
    )
    .get(settings.remembered_user_id) as unknown as UserPublic | undefined;

  if (!user) {
    clearRememberedSession(db);
    return null;
  }

  return user;
}

export function getBootstrapInfo(db: DatabaseSync, dbPath: string): BootstrapInfo {
  const countRow = db.prepare(`SELECT COUNT(*) AS total FROM users`).get() as { total: number };
  const activeUsers = db
    .prepare(
      `SELECT id, full_name, username, role FROM users WHERE is_active = 1 ORDER BY CASE role WHEN 'OWNER' THEN 0 ELSE 1 END, full_name ASC`
    )
    .all() as unknown as Pick<UserPublic, 'id' | 'full_name' | 'username' | 'role'>[];

  return {
    needsOwnerSetup: countRow.total === 0,
    storeSettings: getStoreSettings(db),
    activeUsers,
    dbPath
  };
}

export async function setupFirstOwner(
  db: DatabaseSync,
  input: SetupOwnerInput
): Promise<UserPublic> {
  const countRow = db.prepare(`SELECT COUNT(*) AS total FROM users`).get() as { total: number };
  if (countRow.total > 0) {
    throw new Error('Akun Pemilik Toko sudah pernah dibuat. Silakan login.');
  }

  const fullName = input.fullName.trim();
  const username = normalizeUsername(input.username);
  const storeName = input.storeName.trim() || 'Nama Toko Anda';
  const password = input.password;

  if (fullName.length < 2) {
    throw new Error('Nama lengkap minimal 2 karakter.');
  }
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    throw new Error('Username harus 3–32 karakter (huruf kecil, angka, titik, garis bawah, atau tanda hubung).');
  }
  if (password.length < 4) {
    throw new Error('Password minimal 4 karakter.');
  }

  const passwordHash = await hashPassword(password);

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(`UPDATE store_settings SET store_name = ? WHERE id = 1`).run(storeName);

    const result = db
      .prepare(
        `INSERT INTO users (full_name, username, password_hash, role, is_active) VALUES (?, ?, ?, 'OWNER', 1)`
      )
      .run(fullName, username, passwordHash);

    const newUserId = Number(result.lastInsertRowid);
    if (input.rememberMe !== false) {
      db.prepare(
        `UPDATE store_settings SET remembered_user_id = ? WHERE id = 1 AND allow_remember_login = 1`
      ).run(newUserId);
    }

    const created = db
      .prepare(
        `SELECT id, full_name, username, role, is_active, created_at, updated_at FROM users WHERE id = ?`
      )
      .get(newUserId) as unknown as UserPublic;

    logActivity(db, {
      userId: created.id,
      userName: created.full_name,
      userRole: 'OWNER',
      actionType: 'USER_CREATE',
      entityType: 'user',
      entityId: created.id,
      summary: `Membuat akun Pemilik Toko pertama (${created.username})`,
      metadata: { storeName }
    });

    logActivity(db, {
      userId: created.id,
      userName: created.full_name,
      userRole: 'OWNER',
      actionType: 'LOGIN',
      entityType: 'auth',
      entityId: created.id,
      summary: `${created.full_name} masuk setelah setup awal`
    });

    db.exec('COMMIT');
    return created;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export async function loginUser(db: DatabaseSync, input: LoginInput): Promise<UserPublic> {
  const username = normalizeUsername(input.username);
  const password = input.password;

  if (!username || !password) {
    throw new Error('Username dan password wajib diisi.');
  }

  const row = db
    .prepare(
      `SELECT id, full_name, username, password_hash, role, is_active, created_at, updated_at FROM users WHERE username = ?`
    )
    .get(username) as unknown as UserRow | undefined;

  if (!row || row.is_active !== 1) {
    logActivity(db, {
      userId: row?.id ?? null,
      userName: row?.full_name ?? username,
      userRole: row?.role ?? 'SYSTEM',
      actionType: 'LOGIN_FAILED',
      entityType: 'auth',
      entityId: row?.id ?? null,
      summary: `Gagal login untuk username "${username}" (akun tidak ditemukan atau nonaktif)`
    });
    throw new Error('Username atau password tidak valid.');
  }

  const matched = await verifyPassword(row.password_hash, password);
  if (!matched) {
    logActivity(db, {
      userId: row.id,
      userName: row.full_name,
      userRole: row.role,
      actionType: 'LOGIN_FAILED',
      entityType: 'auth',
      entityId: row.id,
      summary: `Gagal login untuk ${row.full_name} (${row.username}): password salah`
    });
    throw new Error('Username atau password tidak valid.');
  }

  const publicUser = toPublicUser(row);
  const settings = getStoreSettings(db);
  if (input.rememberMe !== false && settings.allow_remember_login === 1) {
    setRememberedSession(db, publicUser.id);
  } else {
    clearRememberedSession(db);
  }

  logActivity(db, {
    userId: publicUser.id,
    userName: publicUser.full_name,
    userRole: publicUser.role,
    actionType: 'LOGIN',
    entityType: 'auth',
    entityId: publicUser.id,
    summary: `${publicUser.full_name} (${publicUser.role === 'OWNER' ? 'Pemilik' : 'Kasir'}) berhasil masuk`
  });

  return publicUser;
}

export function logoutUser(db: DatabaseSync, actor: UserPublic | null): void {
  clearRememberedSession(db);
  if (!actor) return;
  logActivity(db, {
    userId: actor.id,
    userName: actor.full_name,
    userRole: actor.role,
    actionType: 'LOGOUT',
    entityType: 'auth',
    entityId: actor.id,
    summary: `${actor.full_name} keluar dari aplikasi`
  });
}

export function listUsers(db: DatabaseSync, actor: UserPublic | null): UserPublic[] {
  requireOwner(actor);
  return db
    .prepare(
      `SELECT id, full_name, username, role, is_active, created_at, updated_at FROM users ORDER BY CASE role WHEN 'OWNER' THEN 0 ELSE 1 END, id ASC`
    )
    .all() as unknown as UserPublic[];
}

export async function createUser(
  db: DatabaseSync,
  actor: UserPublic | null,
  input: CreateUserInput
): Promise<UserPublic> {
  const owner = requireOwner(actor);

  const fullName = input.fullName.trim();
  const username = normalizeUsername(input.username);
  const password = input.password;
  const role = input.role;

  if (fullName.length < 2) {
    throw new Error('Nama lengkap minimal 2 karakter.');
  }
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    throw new Error('Username harus 3–32 karakter (huruf kecil, angka, titik, garis bawah, atau tanda hubung).');
  }
  if (password.length < 4) {
    throw new Error('Password minimal 4 karakter.');
  }
  if (role !== 'OWNER' && role !== 'CASHIER') {
    throw new Error('Peran pengguna tidak valid.');
  }

  const existing = db.prepare(`SELECT id FROM users WHERE username = ?`).get(username);
  if (existing) {
    throw new Error(`Username "${username}" sudah digunakan.`);
  }

  const passwordHash = await hashPassword(password);
  const result = db
    .prepare(
      `INSERT INTO users (full_name, username, password_hash, role, is_active) VALUES (?, ?, ?, ?, 1)`
    )
    .run(fullName, username, passwordHash, role);

  const created = db
    .prepare(
      `SELECT id, full_name, username, role, is_active, created_at, updated_at FROM users WHERE id = ?`
    )
    .get(Number(result.lastInsertRowid)) as unknown as UserPublic;

  logActivity(db, {
    userId: owner.id,
    userName: owner.full_name,
    userRole: 'OWNER',
    actionType: 'USER_CREATE',
    entityType: 'user',
    entityId: created.id,
    summary: `Menambahkan akun ${role === 'OWNER' ? 'Pemilik' : 'Kasir'}: ${created.full_name} (${created.username})`
  });

  return created;
}

export function toggleUserActive(
  db: DatabaseSync,
  actor: UserPublic | null,
  userId: number,
  isActive: boolean
): UserPublic {
  const owner = requireOwner(actor);

  if (owner.id === userId && !isActive) {
    throw new Error('Anda tidak dapat menonaktifkan akun Anda sendiri.');
  }

  const target = db
    .prepare(
      `SELECT id, full_name, username, role, is_active, created_at, updated_at FROM users WHERE id = ?`
    )
    .get(userId) as unknown as UserPublic | undefined;

  if (!target) {
    throw new Error('Akun pengguna tidak ditemukan.');
  }

  const nextVal = isActive ? 1 : 0;
  db.prepare(
    `UPDATE users SET is_active = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
  ).run(nextVal, userId);

  if (!isActive) {
    db.prepare(
      `UPDATE store_settings SET remembered_user_id = NULL WHERE id = 1 AND remembered_user_id = ?`
    ).run(userId);
  }

  const updated = db
    .prepare(
      `SELECT id, full_name, username, role, is_active, created_at, updated_at FROM users WHERE id = ?`
    )
    .get(userId) as unknown as UserPublic;

  logActivity(db, {
    userId: owner.id,
    userName: owner.full_name,
    userRole: 'OWNER',
    actionType: isActive ? 'USER_UPDATE' : 'USER_DEACTIVATE',
    entityType: 'user',
    entityId: updated.id,
    summary: `${isActive ? 'Mengaktifkan kembali' : 'Menonaktifkan'} akun ${updated.full_name} (${updated.username})`
  });

  return updated;
}

export async function resetUserPassword(
  db: DatabaseSync,
  actor: UserPublic | null,
  userId: number,
  newPassword: string
): Promise<void> {
  const owner = requireOwner(actor);

  if (newPassword.length < 4) {
    throw new Error('Password baru minimal 4 karakter.');
  }

  const target = db
    .prepare(`SELECT id, full_name, username, role FROM users WHERE id = ?`)
    .get(userId) as { id: number; full_name: string; username: string; role: string } | undefined;

  if (!target) {
    throw new Error('Akun pengguna tidak ditemukan.');
  }

  const passwordHash = await hashPassword(newPassword);

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `UPDATE users SET password_hash = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`
    ).run(passwordHash, userId);

    // Paksa login ulang bila akun yang direset password-nya sedang tersimpan di sesi tetap masuk
    db.prepare(
      `UPDATE store_settings SET remembered_user_id = NULL WHERE id = 1 AND remembered_user_id = ?`
    ).run(userId);

    logActivity(db, {
      userId: owner.id,
      userName: owner.full_name,
      userRole: 'OWNER',
      actionType: 'USER_UPDATE',
      entityType: 'user',
      entityId: target.id,
      summary:
        owner.id === target.id
          ? `Mengubah password akun Pemilik (${target.username})`
          : `Mereset password akun ${target.full_name} (${target.username})`
    });

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
