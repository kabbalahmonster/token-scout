# Operations

## Local

```bash
corepack enable
cp .env.example .env
pnpm install
pnpm dev
```

Open <http://127.0.0.1:4173>. API/OpenAPI are at ports 3001 and `/docs`.

## Hetzner / VPS

Install Docker Engine and Compose, clone the repository, copy `.env.example`,
and set `AUTH_TOKEN` to `openssl rand -hex 32`. Keep Compose bound to loopback.

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f --tail=100 api worker
```

Point the example Caddy config at `127.0.0.1:8080`. Allow inbound 22, 80, and
443 only; do not expose 3001 or the SQLite volume. `PUBLIC_READ=false` is the
safe default. Enter the bearer token in the console's top bar; it is retained
only in that browser's local storage. Set `PUBLIC_READ=true` only when public
research records are intentional. Production mutations always require the
token, including behind a loopback reverse proxy. Health and readiness remain
unauthenticated for orchestration.

The Operations assessment console is the queue's operator view. It updates
every two seconds, shows weighted-service position and estimated start, exposes
the running assessment stage, and retains recent completions and final failures.
Selecting a row narrows the terminal readout to that job; address copy and
assessment drill-down remain available from the same row. Queue and timeline
views are observational only and cannot cancel, reprioritize, or retry work.

For a non-Compose reverse-proxy deployment, set `TRUST_PROXY=true` only while
the API remains loopback/private-network bound. Never combine it with a
directly internet-accessible API port, because clients could forge forwarding
headers and evade per-IP rate limits.

### DoomDash subpath deployment

The live `https://doomdash.ca/doomscout/` console uses a separate
`apps/web/dist-hosted` bundle so ordinary root-path builds cannot overwrite the
served assets. Build it with `pnpm build:hosted`. The `doomscout-web.service`
preview process must serve `--outDir dist-hosted`. The generic Docker deployment
continues to build and serve `apps/web/dist` at the domain root.

## Candidate refresh activation

Legacy installs only reassess tokens returned by current discovery feeds or
placed on a watchlist. To keep high-score and previously-PASS Scoutboard
entries current without polling the entire rejected universe, enable the
bounded refresh lane:

```dotenv
CANDIDATE_REFRESH_ENABLED=true
CANDIDATE_REFRESH_SECONDS=3600
CANDIDATE_REFRESH_MIN_SCORE=60
CANDIDATE_REFRESH_BATCH_SIZE=50
UNIVERSE_REFRESH_ENABLED=true
UNIVERSE_REFRESH_SECONDS=86400
UNIVERSE_REFRESH_BATCH_SIZE=5
JOB_LEASE_SECONDS=900
GECKOTERMINAL_REQUESTS_PER_MINUTE=10
```

Back up the database, rebuild, and restart only the worker. Confirm that the
queue remains bounded and that `geckoterminal`, `dexscreener_pairs`,
`robinhood_rpc`, and `sushi_quote` remain healthy in Operations. Rollback is a
worker stop, setting both refresh switches to `false`, rebuilding the previous
revision if needed, and restarting the worker. Migration 008 marks redundant
queued assessment rows as `superseded`; it does not alter research evidence or
require a reverse migration for an application rollback. The weighted queue reserves recurring capacity for discovery and
both refresh lanes while watchlist work keeps the largest share. Active work
for one contract is coalesced across periodic buckets, preventing overdue
refreshes from multiplying in the queue. Exploration alternates fresh-lead
service with an oldest-first debt slot so neither new intake nor old work can
starve.
The 10 rpm GeckoTerminal budget supports a daily sweep at the current universe
size while remaining below the key-free ceiling; reduce it and lengthen the
universe cadence together if Operations reports throttling.

## Housekeeping preview and activation

Comprehensive retention is opt-in. Preview the exact result first; the command
uses SQLite's online backup API and runs cleanup only against a temporary,
transactionally consistent copy:

```bash
DATABASE_PATH=./data/doomscout.db pnpm housekeeping
```

Review every reported count, create a real database backup, then either enable
`COMPREHENSIVE_RETENTION_ENABLED=true` for the daily worker job or perform one
explicit cleanup:

```bash
DATABASE_PATH=./data/doomscout.db pnpm db:backup
DATABASE_PATH=./data/doomscout.db pnpm housekeeping -- --apply
```

The apply form is destructive by design. It never removes watched/watchlisted
candidates, queued/running jobs, or the latest score, swing study, contract
scan, route assessment, or per-token alert kind. Restore the pre-apply backup
and roll back the application revision if the configured policy was wrong.

## Storage recovery

When worker logs show `storage.pressure_entered`, retention remains active while
new discovery and background refresh work pause. After reclaiming host space,
use online backup rotation to keep the backup directory bounded:

```bash
DATABASE_PATH=./data/doomscout.db pnpm db:backup -- --rotate
```

`pnpm db:recycle` is a preview. Only enable `STORAGE_RECYCLE_ENABLED=true` and
run `pnpm db:recycle -- --apply` when it reports incremental auto-vacuum
support. It intentionally refuses full SQLite `VACUUM`, which could require a
second database-sized allocation on the same disk.

## Upgrade and rollback

Back up first, fetch a reviewed revision, then rebuild. A rollback is a checkout
of the prior revision plus restore only if its schema cannot read the new file.

```bash
DATABASE_PATH=./data/doomscout.db pnpm db:backup
git pull --ff-only
docker compose up -d --build
```

For Compose volume backups, stop worker/API briefly or use SQLite `.backup`
inside the API image. Never copy a live database file without WAL coordination.

After a scoring-algorithm upgrade, preview recalculation against retained local
evidence before changing the ranked board. The default command is read-only;
`--apply` stores a new versioned swing study and score for every candidate.

```bash
pnpm rescore
pnpm rescore -- --apply
```

Back up the database before `--apply`. Rescoring makes no provider calls and
does not reinterpret or delete old score history, so rollback remains an app
revision rollback plus selection of the earlier retained score records if needed.

Restore is intentionally gated and requires stopped processes:

```bash
pnpm db:restore backups/doomscout-....db --confirm
```

Teardown keeps evidence with `docker compose down`. `docker compose down -v`
deletes the named volume and should only be used after an independently tested
backup.
