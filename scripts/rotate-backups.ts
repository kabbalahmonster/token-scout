import { readdir, stat, unlink } from 'node:fs/promises';
import { basename, resolve } from 'node:path';

const backupPattern = /^doomscout-.*\.db$/;

export interface BackupRotationReport { directory: string; retentionDays: number; deleted: string[]; kept: number }

/** Deletes only DoomScout's timestamped .db backups older than the retention floor. */
export async function rotateBackups(directory: string, retentionDays: number, now = Date.now()): Promise<BackupRotationReport> {
  const resolved = resolve(directory);
  const cutoff = now - retentionDays * 86_400_000;
  let entries: string[];
  try { entries = await readdir(resolved); } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { directory: resolved, retentionDays, deleted: [], kept: 0 };
    throw error;
  }
  const deleted: string[] = [];
  let kept = 0;
  for (const entry of entries) {
    if (!backupPattern.test(entry)) continue;
    const path = resolve(resolved, entry);
    // resolve + basename prevents a future caller from turning an entry into
    // a path outside the requested directory.
    if (basename(path) !== entry) continue;
    const details = await stat(path);
    if (!details.isFile()) continue;
    if (details.mtimeMs < cutoff) { await unlink(path); deleted.push(entry); } else kept += 1;
  }
  return { directory: resolved, retentionDays, deleted, kept };
}

async function main(): Promise<void> {
  const directory = process.argv.slice(2).find((argument) => !argument.startsWith('--')) ?? process.env.BACKUP_DIRECTORY ?? './backups';
  const retentionDays = Number(process.env.BACKUP_RETENTION_DAYS ?? 14);
  if (!Number.isInteger(retentionDays) || retentionDays < 1) throw new Error('BACKUP_RETENTION_DAYS must be a positive integer');
  console.log(JSON.stringify({ level: 'info', event: 'backup.rotation.complete', ...(await rotateBackups(directory, retentionDays)) }));
}

if (import.meta.url === `file://${process.argv[1]}`) void main();
