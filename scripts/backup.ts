import Database from 'better-sqlite3';
import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { rotateBackups } from './rotate-backups.js';

async function main(): Promise<void> {
  const source = resolve(process.env.DATABASE_PATH ?? './data/doomscout.db');
  const rotate = process.argv.includes('--rotate');
  const destinationArg = process.argv.find((argument) => !argument.startsWith('--') && argument !== process.argv[0] && argument !== process.argv[1]);
  const backupDirectory = process.env.BACKUP_DIRECTORY ?? './backups';
  const destination = resolve(destinationArg ?? `${backupDirectory}/doomscout-${new Date().toISOString().replaceAll(':', '-')}.db`);
  if (source === destination) throw new Error('Backup destination must differ from DATABASE_PATH');
  await mkdir(dirname(destination), { recursive: true });
  const database = new Database(source, { readonly: true });
  try {
    await database.backup(destination);
    const rotation = rotate ? await rotateBackups(backupDirectory, Number(process.env.BACKUP_RETENTION_DAYS ?? 14)) : undefined;
    console.log(JSON.stringify({ level: 'info', event: 'backup.complete', destination, rotation }));
  }
  finally { database.close(); }
}

void main();
