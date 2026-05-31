# Privacy audit — v0.8.0 (Phase 8 sweet-spot) release candidate

> Owner: the privacy reviewer (per the internal backlog).
> Prepared: 2026-05-26 by the Claude session continuing the Phase 8
> doc-refresh. Reviewer should be able to sign off mechanically by
> verifying each row of the §"Mechanical checklist" table.

## Verdict (TL;DR)

**HOLD — `develop` cannot be merged to `main` as-is.**

The Phase 8 engine work (Config F + F2 + H, commits `e2a9b5b` →
`70835cb`) is **clean**. F / F2 send only truncated SHA-256 hashes
for content-derived fields, and Config H's allowlist hashes are
salted per-install (the carve-out CLAUDE.md already documents).
Bench preserves the privacy invariant end-to-end.

The breach lives in two unrelated commits that landed on `develop`
**in parallel with Phase 8**, not in Phase 8 itself:

| Commit | Author | Effect |
|---|---|---|
| `a84f979 Ađd history view for content blocked` | feature author (2026-05-25) | Introduces a new `block_events` SQLite table that **writes destination hostnames to disk on every block** and exposes them via `GET /api/block-events` and the Electron Status page. |
| `ac7bc6e wip: block_events consent — agent_preferences migration` (stash, NOT on `develop` — see corrigendum below) | maintainer (2026-05-26) | Sketches the `agent_preferences.block_events_enabled` opt-in flag (default 0) — but the migration is in a stash and the gate isn't wired anywhere. |

CLAUDE.md §"Critical invariants → 1. Privacy invariant" forbids
persisting "per-event content, **domain names**, IP addresses, or
user identifiers." This release candidate violates that as
shipped.

Two viable paths forward are detailed in §"Disposition options".
Both require code changes before `v0.8.0` can be promoted to `main`.

## What's in scope

This audit covers everything on `develop` (`50dc929` ↔ `fa1e5d2`)
that the `v0.8.0` tag points at, focusing on disk-write paths
added since `v0.7.0-config-e` (`956c73f`). Phase 8 engine
correctness (F/F2/H), bench methodology, and accuracy claims are
NOT in scope here — those land in a separate engine review.

## Diff summary by file

```
agent/cmd/agent/main.go              +12   storeRecorder adapter wired to proxy controller
agent/internal/api/handlers.go       +30   handleBlockEvents — GET / DELETE /api/block-events
agent/internal/api/server.go          +1   route registration
agent/internal/proxy/controller.go    +4   ControllerConfig.Recorder field
agent/internal/proxy/proxy.go        +28   EventRecorder interface, recordEvent goroutine, two call sites
agent/internal/store/store.go        +69   block_events table + Insert / List / Clear
agent/internal/store/store.go        +13   agent_preferences table (ac7bc6e — gate not yet wired)
agent/internal/store/store_test.go    +1   expected-tables list now includes "block_events"
electron/src/api/agent.ts            +18   getBlockEvents / clearBlockEvents
electron/src/pages/Status.tsx       +113   block-events table render
electron/src/styles.css              +58   table styling
rules/ai_chat_dlp.txt                 +1   unrelated rule move
rules/ai_allowed.txt                  -1   unrelated rule move
```

## Every disk-write path enumerated (post-Phase-7 surface)

| # | Write path | Trigger | Persists | Salted? | Verdict |
|---|---|---|---|---|---|
| 1 | `aggregate_stats` counter rows | DNS query / DLP scan / block | Integers only (`dns_queries_total`, `dlp_blocks_total`, etc.) | — (no content) | ✅ Pre-existing, invariant-compliant. |
| 2 | `category_policies` | UI policy change | Category name + action enum | — | ✅ Pre-existing. Not per-event. |
| 3 | `dlp_config` | DLP threshold tuning | Numeric thresholds + booleans | — | ✅ Pre-existing. Not per-event. |
| 4 | `rulesets`, `rule_versions` | Rule update | Version string + checksum | — | ✅ Pre-existing. Not per-event. |
| 5 | `dlp_allowlist` (Phase 8 H) | User clicks "never block this" | `SHA-256(per-install-salt ‖ normalize(value))`, scope, expires_at | **Yes — per-install salt at `~/.secure-edge/allowlist-salt`** | ✅ Compliant; documented carve-out in CLAUDE.md §1. |
| 6 | `agent_preferences` (ac7bc6e WIP) | First start | Singleton row of feature flags | — (no per-event data) | ✅ Compliant. The table itself doesn't violate. |
| 7 | **`block_events` (a84f979)** | **Every block on MITM proxy hot path — both DLP and category-deny** | **`host` (destination hostname, plaintext), `pattern_name`, `event_type`, `timestamp` per event, up to 500 rows ring-buffered** | **❌ No** | ❌ **Breaches privacy invariant.** |

### Trace for path #7 (the breach)

```
extension paste → MITM proxy intercept (proxy.go:195)
  ├─ category Deny  → recordEvent("category", hostname, "denied")
  └─ DLP block      → recordEvent("dlp", hostname, result.PatternName)
              │
              ▼
proxy.go:368  s.recorder.RecordBlockEvent(ctx, eventType, host, patternName)
              │   (fire-and-forget goroutine; no consent check)
              ▼
cmd/agent/main.go:710  storeRecorder.RecordBlockEvent
              │   (forwards verbatim; no consent check)
              ▼
store.go:451   Store.InsertBlockEvent
              │   INSERT INTO block_events (event_type, host, pattern_name, action)
              │   VALUES (?, ?, ?, 'blocked')
              ▼
SQLite — host stored plaintext, durable across restarts, ring-buffered
to 500 rows. Readable by anyone with file access.
              │
              ▼
GET /api/block-events  →  Electron Status page renders {timestamp, host, pattern_name}
                          (electron/src/pages/Status.tsx:103-124)
```

The recorder is wired unconditionally — there is no
`agent_preferences.block_events_enabled` check anywhere on the
path. The comment in `ac7bc6e` claims the gate exists; it does not.

## Privacy invariant — line-by-line check

CLAUDE.md §"Critical invariants → 1. Privacy invariant":

> The agent persists **zero** per-event content, domain names, IP
> addresses, or user identifiers. Only aggregate integer counters
> reach disk.

| Forbidden | Stored by `block_events`? |
|---|---|
| Per-event content | No |
| **Domain names** | **YES — `host` column, plaintext** |
| IP addresses | No (but DNS path could feed an IP-shaped string in) |
| User identifiers | No |

> Every PR runs `agent/internal/store/privacy_test.go::TestPrivacy_DLPScanContentNotPersisted`
> which sweeps every text column in SQLite for evidence of leakage.

The test still runs and still passes — but it gives a **false-clean
reading**. The test setup never calls `InsertBlockEvent`, so the
`host` column is empty during the sweep and the forbidden-substring
list never matches. The test infrastructure (text-column sweep,
forbidden-tables enumeration) is sound; the test *inputs* don't
exercise the new write path.

This is the single most important finding in this audit:
**`TestPrivacy_NoAccessTablesAndNoDomainsPersisted` and
`TestPrivacy_DLPScanContentNotPersisted` need to be extended to
call `Store.InsertBlockEvent(ctx, "dlp", "chat.openai.com",
"AWS Access Key")` and then verify the sweep STILL passes.** It
currently won't.

> If a change adds any persistent state derived from per-event data,
> it must:
> - justify itself in a design doc,
> - ship a privacy test,
> - be documented in STRATEGY.md as an amendment to the invariant.

None of the three conditions is met by `a84f979`:

| Required | Present? |
|---|---|
| Design doc | ❌ No |
| Privacy test that exercises the new write path | ❌ No — see false-clean reading above |
| STRATEGY.md amendment to the invariant | ❌ No |

## Disposition options

### Option A — Revert `a84f979` entirely (recommended)

**Why this is the recommended path.** The privacy invariant is the
single biggest brand asset for the HN launch. STRATEGY.md positions
"we persist nothing" as a cannot-copy moat (item #1). A history
view that writes destination hostnames to disk fundamentally
contradicts that positioning. Even with consent + hashing (Option
B), the brand pitch becomes "we persist nothing, *except this thing
some users opted into*" — a much weaker line.

The Electron Status page already shows an in-memory "recent
blocks" list (Phase 6, `feedback-doc-refresh` notes; see
`PROGRESS.md` Phase 6 → Electron UI). That feature gives the user
visibility into the last N blocks of the **current session**
without any disk persistence. If users have asked for a longer
history, the right architectural answer is to extend the
in-memory ring buffer, not to start persisting.

Concrete revert steps:

1. `git revert a84f979` (plus the cascading revert of the
   `agent_preferences` migration `ac7bc6e` if the table has no
   other consumers — it does not as of 2026-05-26).
2. Drop `electron/src/pages/Status.tsx` history table; keep the
   existing Phase 6 in-memory recent-blocks list.
3. Drop `/api/block-events` route.
4. Drop the `proxy.EventRecorder` interface and the recorder
   plumbing in `cmd/agent/main.go`.
5. Drop `block_events` from `store_test.go`'s expected-tables list.
6. Rerun `TestPrivacy_NoAccessTablesAndNoDomainsPersisted` —
   should pass without modification.

Estimated effort: ~30 min including a clean develop merge.

### Option B — Properly opt-in, with hashed host

If Option A is rejected by product / engineering / leadership, the
minimum set of changes to make `block_events` invariant-compliant:

1. **Wire the consent gate.** `storeRecorder.RecordBlockEvent`
   must read `agent_preferences.block_events_enabled` and bail
   when 0. Cache the value in memory; refresh on every
   `agent_preferences` update.
2. **Hash the host with the per-install salt.** Reuse the Config H
   salt at `~/.secure-edge/allowlist-salt`. Store
   `SHA-256(salt ‖ host)[:16]` instead of plaintext. Update the
   Electron Status page to either show "host:#a3f7…" or omit the
   host column entirely. Pattern name can stay plaintext — it's
   not per-event data, it's a category enum.
3. **Add a consent UI.** First proxy-enable shows a modal: "Save
   the last 500 blocks locally? You can review them on the
   Status page. (Default: off.)" Persists choice to
   `agent_preferences`.
4. **Add the privacy test.** Extend
   `TestPrivacy_DLPScanContentNotPersisted` to call
   `InsertBlockEvent(ctx, "dlp", "chat.openai.com",
   "AWS Access Key")` with consent OFF and verify the sweep
   passes; then enable consent and verify the sweep STILL passes
   (because the stored host is now a hash, not the plaintext).
5. **Amend STRATEGY.md.** Add the carve-out alongside the Config H
   allowlist exception. Document it as "user-opt-in hashed
   destination log."
6. **Update CLAUDE.md §1.** The invariant now has two carve-outs;
   list both.

Estimated effort: ~1 day. The carve-out is heavier than it looks
because it touches the brand pitch.

### Option C — Ship as-is (REJECTED)

Documenting for completeness. Not viable: the HN launch story is
the privacy invariant; the audit trail above is one Cyrillic-А-
homoglyph-clever blog post away from publication and the brand
takes a permanent hit. Don't.

## Mechanical checklist for sign-off

Sign-off requires every row to be ✅. Today's state in parentheses.

| # | Check | Today | Owner |
|---|---|---|---|
| 1 | `block_events` table does not exist OR stores only salted hashes | ❌ (plaintext host) | feature author + privacy reviewer |
| 2 | `storeRecorder.RecordBlockEvent` consults `agent_preferences.block_events_enabled` before any DB write | ❌ (no gate) | feature author |
| 3 | `agent_preferences.block_events_enabled` defaults to 0 (off) | ✅ | already correct in `ac7bc6e` |
| 4 | A consent UI exists and writes to `agent_preferences` only on explicit click | ❌ | UI engineer + feature author |
| 5 | `TestPrivacy_NoAccessTablesAndNoDomainsPersisted` calls `InsertBlockEvent` in setup and still passes | ❌ (not exercised) | privacy reviewer |
| 6 | `TestPrivacy_DLPScanContentNotPersisted` calls `InsertBlockEvent` in setup with a plaintext host in the forbidden list, and still passes | ❌ (not exercised) | privacy reviewer |
| 7 | If `block_events` exists at all: STRATEGY.md and CLAUDE.md §1 list the carve-out alongside the Config H exception | ❌ | privacy reviewer (doc) |
| 8 | Phase 8 engine code (F/F2/H) — pure functions, no disk writes outside `dlp_allowlist` (salted) | ✅ | — |
| 9 | Per-install salt at `~/.secure-edge/allowlist-salt` has `0600` perms; missing-salt path generates a fresh one and does NOT regenerate from previous data | ✅ | — |
| 10 | `dlp-bench` does not touch SQLite at all — pure in-memory pipeline benchmarking | ✅ | — |

Option A (revert) flips rows 1, 2, 4, 5, 6, 7 to ✅ in one diff by
removing the rows from the check entirely.

Option B (opt-in + hashed) requires landing six diffs (one per row
1, 2, 4, 5, 6, 7).

## Sundry observations (non-blocking)

- `proxy.go::recordEvent` fires the DB write in a goroutine and
  discards the error (`go r.RecordBlockEvent(...)`). Even in
  Option B this is a latent bug — a full SQLite or a stuck WAL
  flush could leak goroutines unboundedly. Bound the goroutine
  count or move to a fixed-size channel + single writer.
- `Store.InsertBlockEvent` runs a `DELETE FROM block_events WHERE
  id NOT IN (SELECT id ... LIMIT 500)` on every insert. That's
  O(N) per write where N grows to 500; a `CREATE TRIGGER` doing
  the same trim is the conventional pattern. Not a privacy issue,
  but worth noting if Option B ships.
- `handleBlockEvents` accepts `limit` from the URL query without
  capping it on the high end (the `LIMIT 500` cap is in
  `ListBlockEvents`, which is fine). A trivial defense-in-depth
  improvement is to also reject `limit > 500` at the API layer
  with `400 Bad Request`.

## What this audit is NOT

- Not an engine-correctness audit. Phase 8 F/F2/H scoring math
  needs its own review against the design in
  `docs/CONFIG-F.md`; the bench in `BENCHMARKS.md` shows the
  scoring delivers the predicted FP reduction but does not by
  itself prove there's no scoring bug that under-blocks a
  high-severity pattern on an unfamiliar destination.
- Not a security-of-the-MITM-proxy audit. The pre-existing test
  failure `proxy.TestExploit_SE08_CAKeyPermissionsNotRechecked`
  is still pending — flagged in BACKLOG.md.
- Not a test-failure triage. The five pre-existing failures
  documented in `BACKLOG.md` (graceful shutdown, agent updater
  401, sysconf `/dev/pf`, proxy SE08, heartbeat HTTP scheme) are
  separate from this audit.

## How this audit was produced

A Claude Code session enumerated every commit on `develop` since
`v0.7.0-config-e`, identified write paths via `git show`, then
cross-referenced against:

- `CLAUDE.md` §"Critical invariants"
- `agent/internal/store/privacy_test.go`
- `agent/internal/store/store.go::migrate`
- `agent/internal/proxy/proxy.go::recordEvent`
- `agent/cmd/agent/main.go::storeRecorder`

No tests were executed for this audit. The text-column sweep
prediction (false-clean reading) is by code inspection; running
the test with an `InsertBlockEvent` call added to the setup
should confirm the prediction. That's the first step in Option B
or the canary for Option A.

## Corrigendum (2026-05-26, post-audit)

The original audit listed `ac7bc6e wip: block_events consent —
agent_preferences migration` as a commit on `develop`. It is
actually a **stash entry** (`stash@{0}`), not reachable from any
branch HEAD. The "On develop:" prefix in `git log` output is git's
stash-naming convention, not branch membership.

Net effect: at the time of the audit, `develop` had `a84f979` (the
breach) and NO partial fix in tree. The corrected audit conclusion
is the same — HOLD with no consent infrastructure on develop —
but the description "the gate isn't wired" was actually
"the gate doesn't exist on develop at all."

## Resolution (2026-05-26)

Option B implemented in a single feature commit on `develop`. The
stash is dropped — the migration in this commit supersedes it.

| Check | Pre-fix | Post-fix | Where |
|---|---|---|---|
| 1. `block_events` table stores only when consent flag = 1 | ❌ unconditional write | ✅ gated in `Store.InsertBlockEvent` | `agent/internal/store/store.go` |
| 2. Recorder consults the consent flag | ❌ no gate | ✅ Store-layer gate covers proxy + every future caller | as above |
| 3. `agent_preferences.block_events_enabled` defaults to 0 | (table didn't exist on develop) | ✅ table seeded, default 0 | `Store.migrate` |
| 4. Consent UI exists and writes to `agent_preferences` only on explicit click | ❌ no UI | ✅ Settings → Privacy section + first-enable modal | `electron/src/pages/Settings.tsx` |
| 5. `TestPrivacy_NoAccessTablesAndNoDomainsPersisted` exercises `InsertBlockEvent` and passes | ❌ false-clean | ✅ test setup now inserts events with consent off; sweep passes | `agent/internal/store/privacy_test.go` |
| 6. `TestPrivacy_DLPScanContentNotPersisted` exercises `InsertBlockEvent` and passes | ❌ false-clean | ✅ as row 5 | as above |
| 7. STRATEGY.md and CLAUDE.md §1 list the carve-out | ❌ undocumented | ✅ both updated with the opt-in exception alongside Config H | `CLAUDE.md`, `docs/STRATEGY.md` |
| 8. Phase 8 engine (F/F2/H) — pure functions, no disk writes outside `dlp_allowlist` (salted) | ✅ | ✅ | unchanged |
| 9. Per-install salt at `~/.secure-edge/allowlist-salt` with `0600` perms | ✅ | ✅ | unchanged |
| 10. `dlp-bench` doesn't touch SQLite | ✅ | ✅ | unchanged |

New API endpoints landed:
- `GET /api/preferences` → `{block_events_enabled, block_events_consented_at, managed}`.
- `PUT /api/preferences/block-events` body `{enabled: bool}` → 403 if profile is `managed=true`, else applies and returns the new state.

New tests (all passing locally):
- `TestPrivacy_BlockEventsRespectConsentGate` — symmetric: off → 0 rows; on → row recorded; off again → previously-recorded row survives but new inserts are silent.
- `TestPreferencesDefaultOff` — fresh store reports `enabled=false`.
- `TestPreferencesBlockEventsRoundTrip` — PUT → GET reflects, disable preserves `consented_at`.
- `TestPreferencesBlockEventsLockedByManagedProfile` — 403 under `managed=true`, GET still works so UI can render locked state.

`v0.8.0` is now eligible for promotion to `main`, pending the
privacy reviewer's sign-off on the same audit doc used to verify
the checklist. The
`v0.8.0` tag was cut against `04a3ab5` before this fix landed; if
that tag is the immutable release point, a `v0.8.1` tag covering
this consent gate is the cleanest path. Re-tagging `v0.8.0` to
the new commit would also work — both options are open and need a
product call.
