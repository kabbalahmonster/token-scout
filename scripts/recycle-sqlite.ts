import Database from 'better-sqlite3';
import { loadConfig } from '../packages/config/src/index.js';
import { recycleStorage } from '../packages/database/src/index.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const apply = process.argv.includes('--apply');
  const sqlite = new Database(config.DATABASE_PATH);
  try {
    const autoVacuum = Number(sqlite.pragma('auto_vacuum', { simple: true }));
    const freelist = Number(sqlite.pragma('freelist_count', { simple: true }));
    if (!apply) {
      console.log(JSON.stringify({ mode: 'preview', databasePath: config.DATABASE_PATH, autoVacuum, freelistPages: freelist, supported: autoVacuum === 2, action: autoVacuum === 2 ? 'would_run_incremental_vacuum_only' : 'skipped_auto_vacuum_not_incremental', neverUsesDatabaseSizedCopy: true }, null, 2));
      return;
    }
    if (!config.STORAGE_RECYCLE_ENABLED) throw new Error('Set STORAGE_RECYCLE_ENABLED=true before applying SQLite recycling');
    const report = recycleStorage(sqlite, config.STORAGE_RECYCLE_MAX_PAGES);
    console.log(JSON.stringify({ mode: 'apply', databasePath: config.DATABASE_PATH, ...report, neverUsesDatabaseSizedCopy: true }, null, 2));
  } finally { sqlite.close(); }
}

void main();
