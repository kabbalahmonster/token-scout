import { dirname, resolve } from 'node:path';
import { statfs as nodeStatfs } from 'node:fs/promises';

export interface DiskStats { bsize: number | bigint; bavail: number | bigint }
export type Statfs = (path: string) => Promise<DiskStats>;
export interface StoragePressure { pressured: boolean; freeBytes: number | null; reason: 'ok' | 'low_free_space' | 'stat_failed' | 'disabled' }

export async function storagePressure(databasePath: string, minimumFreeBytes: number, enabled: boolean, statfs: Statfs = nodeStatfs): Promise<StoragePressure> {
  if (!enabled || minimumFreeBytes === 0) return { pressured: false, freeBytes: null, reason: 'disabled' };
  try {
    const stats = await statfs(dirname(resolve(databasePath)));
    const free = BigInt(stats.bsize) * BigInt(stats.bavail);
    // Number can represent all practical local disk values; clamp just in case.
    const freeBytes = free > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(free);
    return { pressured: free < BigInt(minimumFreeBytes), freeBytes, reason: free < BigInt(minimumFreeBytes) ? 'low_free_space' : 'ok' };
  } catch {
    return { pressured: false, freeBytes: null, reason: 'stat_failed' };
  }
}
