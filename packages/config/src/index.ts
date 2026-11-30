import { z } from 'zod';

const optionalUrl = z.string().url().optional().or(z.literal(''));
const booleanString = z.union([z.boolean(), z.enum(['true', 'false'])]).transform((value) => value === true || value === 'true');
const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  WEB_PORT: z.coerce.number().int().min(1).max(65535).default(4173),
  DATABASE_PATH: z.string().min(1).default('./data/doomscout.db'),
  AUTH_TOKEN: z.string().default(''),
  PUBLIC_READ: booleanString.default(false),
  // Enable only when the API is reachable exclusively through a trusted
  // reverse proxy. This lets per-client controls use X-Forwarded-For instead
  // of collapsing every proxied visitor into the proxy's loopback address.
  TRUST_PROXY: booleanString.default(false),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CHAIN_ID: z.coerce.number().int().positive().default(4663),
  ROBINHOOD_RPC_URL: z.string().url().default('https://rpc.mainnet.chain.robinhood.com'),
  DEXSCREENER_API_URL: z.string().url().default('https://api.dexscreener.com'),
  GECKOTERMINAL_API_URL: z.string().url().default('https://api.geckoterminal.com/api/v2'),
  GECKOTERMINAL_REQUESTS_PER_MINUTE: z.coerce.number().int().min(1).max(30).default(6),
  COINGECKO_API_URL: z.string().url().default('https://api.coingecko.com/api/v3'),
  SUSHI_QUOTE_URL: optionalUrl.default('https://api.sushi.com/quote/v7/4663'),
  WRAPPED_NATIVE_ADDRESS: z.string().regex(/^0x[a-fA-F0-9]{40}$/).optional().or(z.literal('')),
  DISCOVERY_INTERVAL_SECONDS: z.coerce.number().int().min(60).default(900),
  DISCOVERY_TOP_PAGES: z.coerce.number().int().min(1).max(10).default(10),
  DISCOVERY_NEW_PAGES: z.coerce.number().int().min(1).max(10).default(3),
  DISCOVERY_TRENDING_PAGES: z.coerce.number().int().min(1).max(10).default(10),
  DISCOVERY_MIN_LIQUIDITY_USD: z.coerce.number().min(0).default(1000),
  DISCOVERY_MIN_VOLUME_24H_USD: z.coerce.number().min(0).default(100),
  DISCOVERY_MIN_TRANSACTIONS_24H: z.coerce.number().int().min(0).default(2),
  HISTORY_BACKFILL_HOURS: z.coerce.number().int().min(24).max(720).default(168),
  CANDIDATE_REFRESH_ENABLED: booleanString.default(false),
  CANDIDATE_REFRESH_SECONDS: z.coerce.number().int().min(900).default(3600),
  CANDIDATE_REFRESH_MIN_SCORE: z.coerce.number().min(0).max(100).default(60),
  CANDIDATE_REFRESH_BATCH_SIZE: z.coerce.number().int().min(1).max(200).default(50),
  UNIVERSE_REFRESH_ENABLED: booleanString.default(false),
  UNIVERSE_REFRESH_SECONDS: z.coerce.number().int().min(86_400).default(259_200),
  UNIVERSE_REFRESH_BATCH_SIZE: z.coerce.number().int().min(1).max(25).default(5),
  JOB_LEASE_SECONDS: z.coerce.number().int().min(300).default(900),
  WATCHED_POLL_SECONDS: z.coerce.number().int().min(30).max(900).default(60),
  EXPECTED_POLL_SECONDS: z.coerce.number().int().min(30).max(900).default(60),
  ADAPTER_TIMEOUT_MS: z.coerce.number().int().min(500).max(60_000).default(8000),
  ADAPTER_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  ADAPTER_CACHE_SECONDS: z.coerce.number().int().min(1).default(30),
  PLANNED_BUDGET_WEI: z.string().regex(/^\d+$/).default('100000000000000000'),
  POSITION_COUNT: z.coerce.number().int().min(1).max(100).default(4),
  SWING_THRESHOLDS: z.string().default('0.02,0.05,0.10,0.20').transform((value, context) => {
    const values = value.split(',').map(Number);
    if (values.some((threshold) => !Number.isFinite(threshold) || threshold <= 0 || threshold >= 1)) context.addIssue({ code: 'custom', message: 'Thresholds must be between 0 and 1' });
    return values;
  }),
  SWING_CONFIRMATION_SAMPLES: z.coerce.number().int().min(1).max(20).default(1),
  SWING_MIN_SEPARATION_SECONDS: z.coerce.number().int().min(0).default(60),
  RAW_RETENTION_DAYS: z.coerce.number().int().min(1).default(7),
  CANDLE_RETENTION_DAYS: z.coerce.number().int().min(1).default(90),
  HOURLY_RETENTION_DAYS: z.coerce.number().int().min(1).default(730),
  // The existing market-history cleanup remains active regardless of this
  // switch. Comprehensive housekeeping is explicit so older deployments do
  // not begin expiring audit data merely by updating application code.
  COMPREHENSIVE_RETENTION_ENABLED: booleanString.default(false),
  CANDIDATE_ARCHIVE_DAYS: z.coerce.number().int().min(1).default(30),
  ARCHIVED_CANDIDATE_RETENTION_DAYS: z.coerce.number().int().min(1).default(180),
  DISCOVERY_RETENTION_DAYS: z.coerce.number().int().min(1).default(30),
  COMPLETED_JOB_RETENTION_DAYS: z.coerce.number().int().min(1).default(7),
  FAILED_JOB_RETENTION_DAYS: z.coerce.number().int().min(1).default(30),
  ALERT_RETENTION_DAYS: z.coerce.number().int().min(1).default(90),
  APP_EVENT_RETENTION_DAYS: z.coerce.number().int().min(1).default(7),
  ASSESSMENT_DETAIL_RETENTION_DAYS: z.coerce.number().int().min(1).default(30),
  ASSESSMENT_DAILY_RETENTION_DAYS: z.coerce.number().int().min(1).default(730),
  // Storage safety is deliberately enabled by default. A stat failure fails
  // open: an unavailable filesystem probe must not stop research by itself.
  STORAGE_PRESSURE_GUARD_ENABLED: booleanString.default(true),
  STORAGE_MIN_FREE_BYTES: z.coerce.number().int().min(0).default(5 * 1024 * 1024 * 1024),
  STORAGE_RECYCLE_ENABLED: booleanString.default(false),
  STORAGE_RECYCLE_MAX_PAGES: z.coerce.number().int().min(0).max(1_000_000).default(50_000),
  BACKUP_RETENTION_DAYS: z.coerce.number().int().min(1).default(14)
});

export type AppConfig = z.output<typeof configSchema>;

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = configSchema.safeParse(environment);
  if (!result.success) {
    // Values are deliberately omitted: configuration may contain endpoint credentials.
    const issues = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid DoomScout configuration: ${issues}`);
  }
  if (result.data.NODE_ENV === 'production' && result.data.AUTH_TOKEN.length < 32) {
    throw new Error('AUTH_TOKEN must contain at least 32 characters in production');
  }
  if (result.data.ARCHIVED_CANDIDATE_RETENTION_DAYS < result.data.CANDIDATE_ARCHIVE_DAYS) {
    throw new Error('ARCHIVED_CANDIDATE_RETENTION_DAYS must be at least CANDIDATE_ARCHIVE_DAYS');
  }
  if (result.data.ASSESSMENT_DAILY_RETENTION_DAYS < result.data.ASSESSMENT_DETAIL_RETENTION_DAYS) {
    throw new Error('ASSESSMENT_DAILY_RETENTION_DAYS must be at least ASSESSMENT_DETAIL_RETENTION_DAYS');
  }
  return result.data;
}

export function redactedConfig(config: AppConfig): Record<string, unknown> {
  return {
    ...config,
    AUTH_TOKEN: config.AUTH_TOKEN ? '[redacted]' : '',
    ROBINHOOD_RPC_URL: new URL(config.ROBINHOOD_RPC_URL).origin,
    GECKOTERMINAL_API_URL: new URL(config.GECKOTERMINAL_API_URL).origin,
    SUSHI_QUOTE_URL: config.SUSHI_QUOTE_URL ? new URL(config.SUSHI_QUOTE_URL).origin : ''
  };
}
