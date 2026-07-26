# Telegram Outreach Automation

Scrapes members from a Telegram group, sends each of them a personalised direct
message, and survives being killed at any point without re-messaging anyone.

**Stack:** Node.js · TypeScript · Express · GramJS · SQLite · React (Vite) · Vitest

---

## 1. Prerequisites

| Requirement | Notes |
|---|---|
| Node.js 20+ | Download the Windows LTS installer from https://nodejs.org, then restart your terminal |
| Telegram API credentials | https://my.telegram.org/apps → create an app → copy `api_id` and `api_hash` |
| A Telegram account | The phone number you will log in with |

No database server to install — SQLite is a single file under `data/`.

## 2. Setup

```bash
npm run setup          # installs server deps, creates the database, installs client deps
cp .env.example .env   # then fill in TELEGRAM_API_ID / API_HASH / PHONE
npm run login          # one-time OTP flow; writes TELEGRAM_SESSION back into .env
```

`npm run login` is the only interactive step, and only ever needs running once.
It asks for the code Telegram sends you (and your two-step password if you have
one), then stores a session string. Every later run connects silently. If the
session is ever revoked, run it again.

## 3. Running

Everything is served from **one port**. Express hosts the API, the background
workers, and the dashboard together — there is no separate frontend server.

```bash
npm run dev     # http://localhost:3000 — API, workers and dashboard
```

The dashboard is the built React app in `client/dist`, which `npm run setup`
produces. If you edit anything under `client/src`, rebuild it:

```bash
npm --prefix client run build   # once
npm run client:watch            # or rebuild automatically on save
```

`client:watch` rebuilds into `client/dist` whenever a file changes; refresh the
browser to pick it up. Development and production therefore run the exact same
code path — same origin, no proxy, nothing that exists only on your machine.

For a production build:

```bash
npm run build && npm start
```

## 4. Using it

1. **Groups & members** → paste a group `@username` and start a scrape.
2. **Templates** → write `Hi {{first_name}}, …` and check the live preview.
3. **Campaigns** → pick a group + template → *Create campaign*. This builds the
   full recipient list but sends nothing.
4. Press **Start**. Watch the Overview tab.

Kill the process at any point (`Ctrl+C`, or pull the plug). Run `npm run dev`
again — it picks up exactly where it stopped.

## 5. Tests

```bash
npm test           # single run
npm run test:watch # watch mode
npm run typecheck  # types only
```

Every test runs against `MockTelegramClient` and an in-memory SQLite database.
Nothing touches a real account, a real network, or a real person.

| File | What it proves |
|---|---|
| `tests/template.test.ts` | Personalisation, including the empty-name fallback |
| `tests/errors.test.ts` | Each Telegram error maps to the right decision |
| `tests/queue.test.ts` | The database refuses duplicate rows; claiming is atomic |
| `tests/sender.e2e.test.ts` | Full runs: resume, FloodWait, privacy, PeerFlood, retries |
| `tests/scraper.e2e.test.ts` | Paging, per-page checkpoints, resume, no duplicates |

The tests worth reading first are `sender.e2e.test.ts → "sends nothing on a
second run"` and `→ "resumes exactly where an interrupted run stopped"`. Those
two are the project's central claims, executed rather than asserted in prose.

---

## 6. How it works

### The one design decision

Everything else follows from this: **state lives in SQLite, never in a
variable.** The sender holds no list of recipients. It asks the database
"who's next?" on every iteration.

That single choice is why three separately-listed requirements needed almost no
code of their own:

- **Resume after a crash** — a restarted process asks the same question and
  gets the right answer, because the answer was never in the process.
- **Never message anyone twice** — `UNIQUE(campaign_id, member_id)` on
  `message_logs`. Not an `if` statement; a constraint the database enforces
  even when the code is wrong.
- **A live dashboard** — it reads rows the sender was already writing. It adds
  no tracking of its own.

### Data model

```
groups ──< member_groups >── members
  │                             │
  ├──< scrape_jobs              │
  │      └─ last_offset  ← scrape checkpoint
  │                             │
  └──< campaigns ──< message_logs >──┘
         │            └─ UNIQUE(campaign_id, member_id)  ← the duplicate guard
         └─ sent/failed/skipped counts  ← what the dashboard reads

message_templates ──< campaigns          system_logs (the searchable activity log)
```

### The send loop

```
requeue rows stuck in 'processing'   ← crash recovery, once at startup
loop:
  campaign still 'running'?          ← how Pause takes effect
  claim next pending row             ← atomic: status + attempt count in one step
  render template with this person's name
  send
    ok        → 'sent',        sent_count++
    FloodWait → back to 'pending', attempt REFUNDED, sleep exactly as told
    privacy   → 'privacy_restricted', terminal, counts as skipped not failed
    PeerFlood → pause the WHOLE campaign          ← the account is flagged
    other     → retry until max_attempts, then 'failed'
  sleep a random 30–90s
```

### Three details that matter

**A FloodWait does not consume a retry attempt.** It is Telegram pacing *us*,
not the recipient being unreachable. Counting it would let a long campaign
exhaust `max_attempts` on perfectly healthy targets.

**PeerFlood is not a FloodWait.** `FLOOD_WAIT` means "slow down"; `PEER_FLOOD`
means "we think this account is spamming". Continuing after the second one
deepens the restriction and risks a permanent ban, so it stops the entire
campaign rather than the single row. `tests/errors.test.ts` pins this down —
`PEER_FLOOD` contains the substring `FLOOD`, so a careless classifier gets it
catastrophically wrong.

**The delay is randomised.** Sending on a precise 60-second interval is one of
the clearest automation signals an account can emit.

### Why the Telegram port exists

`src/telegram/port.ts` defines an interface; `gramjs.client.ts` implements it
against the real API and `mock.client.ts` implements it in memory. Nothing else
in the codebase imports GramJS.

That is what makes the test-suite possible. FloodWait and PeerFlood are rare
and unschedulable in production; against the mock they happen exactly when a
test says so.

## 7. Project layout

```
src/
  config/env.ts           validated environment, fails fast
  db/
    migrations/001_init.sql   the whole schema, heavily commented
    repositories/             one module per table; all SQL lives here
  telegram/
    port.ts                   the interface — the seam
    gramjs.client.ts          real implementation (the only GramJS import)
    mock.client.ts            in-memory implementation for tests
    login.cli.ts              one-time OTP flow
  services/
    template.service.ts       pure personalisation
    scraper.service.ts        paged fetch + checkpoint
    campaign.service.ts       builds the to-do list
    sender.service.ts         the send loop
    runner.ts                 what is running right now, in this process
  lib/
    errors.ts                 Telegram error → decision
    logger.ts                 one call → log file + system_logs
  web/                        Express API
client/                       React dashboard (Vite)
tests/                        Vitest suites
```

## 8. Notes and limits

- **Telegram caps member enumeration** at roughly 10,000 per group for large
  public channels, regardless of offset. The scraper stops when a page comes
  back empty; that is a server-side limit, not a bug here.
- **`.env` and `data/` are gitignored.** `TELEGRAM_SESSION` is a live login
  token — treat it exactly like a password.
- **Point your first real run at a group you own, or a second account of your
  own.** Bulk-messaging strangers from a fresh account is what triggers
  `PEER_FLOOD` and account limits. The mock client is there so you never have
  to test against real people.
- **Single process by design.** The brief chose in-process execution over a
  queue system; `claimNext` is still written atomically so the invariant holds
  if that assumption ever changes.
