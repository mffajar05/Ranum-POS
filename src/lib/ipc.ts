import type { ApiResult, PosIpcApi } from '../types/pos';

export function getPosApi(): PosIpcApi {
  if (!window.posApi) {
    throw new Error('Bridge desktop lokal (posApi) tidak tersedia. Jalankan aplikasi melalui Electron.');
  }
  return window.posApi;
}

export function unwrapResult<T>(res: ApiResult<T>): T {
  if (!res.ok) {
    throw new Error(res.error || 'Terjadi kesalahan pada operasi lokal.');
  }
  return res.data as T;
}
