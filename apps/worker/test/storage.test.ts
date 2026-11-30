import { describe, expect, it } from 'vitest';
import { storagePressure } from '../src/storage.js';

describe('storagePressure', () => {
  it('pauses nonessential work below the configured free-space floor', async () => {
    const status = await storagePressure('/var/lib/doomscout/doomscout.db', 1_000, true, async () => ({ bsize: 100, bavail: 9 }));
    expect(status).toEqual({ pressured: true, freeBytes: 900, reason: 'low_free_space' });
  });

  it('fails open when the filesystem stat cannot be read', async () => {
    const status = await storagePressure('/missing/doomscout.db', 1_000, true, async () => { throw new Error('no stat'); });
    expect(status).toEqual({ pressured: false, freeBytes: null, reason: 'stat_failed' });
  });

  it('does not probe when the guard is disabled', async () => {
    const status = await storagePressure('/any.db', 1_000, false, async () => { throw new Error('should not run'); });
    expect(status).toEqual({ pressured: false, freeBytes: null, reason: 'disabled' });
  });
});
