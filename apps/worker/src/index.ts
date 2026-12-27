import { randomUUID } from 'node:crypto';
import { loadConfig } from '@doomscout/config';
import { openDatabase, recycleStorage, type JobQueuePreference } from '@doomscout/database';
import { AssessmentService, staleAfterSeconds } from './service.js';
import { storagePressure, type StoragePressure } from './storage.js';

const config = loadConfig();
const database = openDatabase(config.DATABASE_PATH);
const service = new AssessmentService(config, database.repositories);
const workerId = `worker-${randomUUID().slice(0, 8)}`;
let stopping = false;
const fairQueuePattern: JobQueuePreference[] = ['watchlist', 'watchlist', 'watchlist', 'exploration-newest', 'watchlist', 'watchlist', 'refresh', 'exploration', 'watchlist', 'watchlist', 'universe', 'exploration-newest'];
let queueSlot = 0;
let pressure: StoragePressure = { pressured: false, freeBytes: null, reason: 'disabled' };
let lastPressureState: boolean | null = null;

function log(level: 'info' | 'warn' | 'error', event: string, detail: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ level, event, at: new Date().toISOString(), ...detail }));
}

async function refreshStoragePressure(): Promise<void> {
  pressure = await storagePressure(config.DATABASE_PATH, config.STORAGE_MIN_FREE_BYTES, config.STORAGE_PRESSURE_GUARD_ENABLED);
  if (pressure.reason === 'stat_failed') log('warn', 'storage.pressure_probe_failed', { action: 'fail_open' });
  if (lastPressureState !== pressure.pressured) {
    lastPressureState = pressure.pressured;
    log(pressure.pressured ? 'warn' : 'info', pressure.pressured ? 'storage.pressure_entered' : 'storage.pressure_cleared', {
      freeBytes: pressure.freeBytes,
      minimumFreeBytes: config.STORAGE_MIN_FREE_BYTES,
      action: pressure.pressured ? 'pausing_nonessential_ingestion' : 'resuming_ingestion'
    });
    // Events are useful when capacity remains, but logging must still work
    // when SQLite itself cannot accept another write.
    try { await database.repositories.emit('storage.pressure', { ...pressure, minimumFreeBytes: config.STORAGE_MIN_FREE_BYTES }); } catch { log('warn', 'storage.pressure_event_skipped'); }
  }
}

async function schedule(): Promise<void> {
  const now = Date.now();
  await refreshStoragePressure();
  const recovered = await database.repositories.recoverExpiredJobLeases(new Date(now - config.JOB_LEASE_SECONDS * 1000).toISOString());
  if (recovered > 0) log('warn', 'jobs.leases_recovered', { recovered });
  if (!pressure.pressured) await database.repositories.enqueueScheduled('discover', `discovery:${Math.floor(now / (config.DISCOVERY_INTERVAL_SECONDS * 1000))}`, {});
  // A watchlist is an operator-selected safety signal, not broad ingestion.
  // Keep it and retention alive while the pressure guard sheds discovery.
  const watched = await database.repositories.listCandidates({ watched: true, limit: 2000 });
  await Promise.all(watched.map((candidate) => database.repositories.enqueueScheduled('assess', `watch:${candidate.chainId}:${candidate.address}:${Math.floor(now / (config.WATCHED_POLL_SECONDS * 1000))}`, { chainId: candidate.chainId, address: candidate.address })));
  if (!pressure.pressured && config.CANDIDATE_REFRESH_ENABLED) {
    const assessedBefore = new Date(now - config.CANDIDATE_REFRESH_SECONDS * 1000).toISOString();
    const refresh = await database.repositories.listRefreshCandidates({
      assessedBefore,
      minScore: config.CANDIDATE_REFRESH_MIN_SCORE,
      limit: config.CANDIDATE_REFRESH_BATCH_SIZE
    });
    await Promise.all(refresh.map((candidate) => database.repositories.enqueueScheduled(
      'assess',
      `refresh:${candidate.chainId}:${candidate.address}:${Math.floor(now / (config.CANDIDATE_REFRESH_SECONDS * 1000))}`,
      { chainId: candidate.chainId, address: candidate.address }
    )));
  }
  if (!pressure.pressured && config.UNIVERSE_REFRESH_ENABLED) {
    const assessedBefore = new Date(now - config.UNIVERSE_REFRESH_SECONDS * 1000).toISOString();
    const refresh = await database.repositories.listUniverseRefreshCandidates({
      assessedBefore,
      priorityMinScore: config.CANDIDATE_REFRESH_MIN_SCORE,
      limit: config.UNIVERSE_REFRESH_BATCH_SIZE
    });
    await Promise.all(refresh.map((candidate) => database.repositories.enqueueScheduled(
      'assess',
      `universe:${candidate.chainId}:${candidate.address}:${Math.floor(now / (config.UNIVERSE_REFRESH_SECONDS * 1000))}`,
      { chainId: candidate.chainId, address: candidate.address }
    )));
  }
  const assessed = await database.repositories.listCandidates({ limit: 2000 });
  await Promise.all(assessed.filter((candidate) => {
    if (!candidate.latestSnapshot) return false;
    const refreshEligible = config.CANDIDATE_REFRESH_ENABLED
      && ['PASS', 'CAUTION'].includes(candidate.verdict)
      && (candidate.score ?? -1) >= config.CANDIDATE_REFRESH_MIN_SCORE;
    const retainedCadence = refreshEligible
      ? config.CANDIDATE_REFRESH_SECONDS
      : config.UNIVERSE_REFRESH_ENABLED ? config.UNIVERSE_REFRESH_SECONDS : undefined;
    const staleAfterMs = staleAfterSeconds(candidate.watched, config.WATCHED_POLL_SECONDS, config.DISCOVERY_INTERVAL_SECONDS, retainedCadence) * 1000;
    return candidate.state !== 'stale' && Date.now() - Date.parse(candidate.latestSnapshot.ingestedAt) > staleAfterMs;
  }).map((candidate) => database.repositories.setCandidateState(candidate.chainId, candidate.address, 'stale')));
  await database.repositories.enqueueScheduled('retention', `retention:${new Date().toISOString().slice(0, 10)}`, {});
}

async function runJob(): Promise<boolean> {
  const job = await database.repositories.claimJob(workerId, fairQueuePattern[queueSlot % fairQueuePattern.length], pressure.pressured);
  if (!job) return false;
  if (job.lane !== 'urgent') queueSlot = (queueSlot + 1) % fairQueuePattern.length;
  try {
    if (job.kind === 'discover') { await database.repositories.updateJobProgress(job.id, 'discovering_markets', 10, 'Exploring indexed market feeds for eligible contracts.'); await service.discover(); }
    else if (job.kind === 'assess') await service.assess(Number(job.payload.chainId), String(job.payload.address), (stage, percent, message) => database.repositories.updateJobProgress(job.id, stage, percent, message));
    else if (job.kind === 'retention') {
      await database.repositories.updateJobProgress(job.id, 'maintaining_evidence', 10, 'Applying bounded evidence-retention policy.');
      if (config.COMPREHENSIVE_RETENTION_ENABLED) {
        const report = await database.repositories.housekeeping({
          rawDays: config.RAW_RETENTION_DAYS,
          fiveMinuteDays: config.CANDLE_RETENTION_DAYS,
          hourlyDays: config.HOURLY_RETENTION_DAYS,
          candidateArchiveDays: config.CANDIDATE_ARCHIVE_DAYS,
          archivedCandidateDays: config.ARCHIVED_CANDIDATE_RETENTION_DAYS,
          discoveryDays: config.DISCOVERY_RETENTION_DAYS,
          completedJobDays: config.COMPLETED_JOB_RETENTION_DAYS,
          failedJobDays: config.FAILED_JOB_RETENTION_DAYS,
          alertDays: config.ALERT_RETENTION_DAYS,
          appEventDays: config.APP_EVENT_RETENTION_DAYS,
          assessmentDetailDays: config.ASSESSMENT_DETAIL_RETENTION_DAYS,
          assessmentDailyDays: config.ASSESSMENT_DAILY_RETENTION_DAYS
        });
        log('info', 'housekeeping.completed', { ...report });
      } else {
        await database.repositories.retention(config.RAW_RETENTION_DAYS, config.CANDLE_RETENTION_DAYS, config.HOURLY_RETENTION_DAYS);
      }
      if (config.STORAGE_RECYCLE_ENABLED) {
        const recycle = recycleStorage(database.sqlite, config.STORAGE_RECYCLE_MAX_PAGES);
        log(recycle.supported ? 'info' : 'warn', recycle.supported ? 'storage.recycle_completed' : 'storage.recycle_skipped', { ...recycle });
        try { await database.repositories.emit('storage.recycle', recycle); } catch { log('warn', 'storage.recycle_event_skipped'); }
      }
    }
    else throw new Error(`Unknown job kind: ${job.kind}`);
    await database.repositories.finishJob(job.id);
    log('info', 'job.completed', { id: job.id, kind: job.kind });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown failure';
    const retryAt = job.attempts < 4 ? new Date(Date.now() + Math.min(60_000, 1000 * 2 ** job.attempts)).toISOString() : undefined;
    await database.repositories.failJob(job.id, message, retryAt);
    log('error', 'job.failed', { id: job.id, kind: job.kind, message, retry: Boolean(retryAt) });
  }
  return true;
}

async function main(): Promise<void> {
  log('info', 'worker.started', { workerId, chainId: config.CHAIN_ID });
  let lastSchedule = 0;
  let busyCount = 0;
  while (!stopping) {
    try {
      if (Date.now() - lastSchedule > 10_000) { await schedule(); lastSchedule = Date.now(); }
      const worked = await runJob();
      busyCount = 0;
      if (!worked) await new Promise((resolve) => setTimeout(resolve, 1000));
    } catch (error) {
      // Resume at the scheduler, never replay a partially completed job here.
      // Jobs with uncommitted terminal state remain covered by lease recovery.
      const code = (error as { code?: string } | null)?.code;
      if (typeof code !== 'string' || !/^SQLITE_BUSY(?:_|$)/.test(code)) throw error;
      const delayMs = Math.min(5000, 250 * 2 ** Math.min(busyCount++, 5)) + Math.floor(Math.random() * 200);
      log('warn', 'worker.storage_busy', { code, delayMs });
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { stopping = true; log('info', 'worker.stopping', { signal }); });

try { await main(); } finally { await database.close(); }
