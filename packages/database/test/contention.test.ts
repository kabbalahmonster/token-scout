import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { openDatabase } from '../src/index.js';

it('keeps another writer out between queue read and update and releases after rollback', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'scout-wal-'));
  const path = join(dir, 'test.db');
  const first = openDatabase(path);
  const second = openDatabase(path);
  second.sqlite.pragma('busy_timeout=10');
  try {
    await expect(first.db.transaction().execute(async trx => {
      await trx.selectFrom('jobs').select('id').execute();
      expect(second.sqlite.prepare('SELECT count(*) FROM jobs').get()).toBeTruthy();
      expect(() => second.sqlite.exec('BEGIN IMMEDIATE')).toThrow(/locked/);
      await trx.updateTable('jobs').set({ attempts: 1 }).execute();
      throw new Error('test rollback');
    })).rejects.toThrow('test rollback');
    second.sqlite.exec('BEGIN IMMEDIATE; ROLLBACK');
  } finally {
    await first.close();
    await second.close();
    rmSync(dir, { recursive: true });
  }
});
