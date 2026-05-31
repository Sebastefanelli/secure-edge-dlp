# Changelog

All notable changes to Secure Edge are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html)
once it reaches `1.0.0`. Until then the pre-release version (`0.x`)
may introduce breaking changes between feature releases.

## [Unreleased]

_Nothing yet._

## [1.0.0] — 2026-05-31 — Public OSS launch

First public open-source release of Secure Edge: a privacy-first AI
data-loss-prevention agent for desktop. Everything below shipped during
the `0.x` pre-release line (internal iteration tagged through `v0.9.6`)
and is consolidated here as the launch surface. The `0.6`–`0.9` tags were
internal RC checkpoints and do not have separate changelog sections; the
notes for that work are folded into the Phase 6 / 7 / 8 entries below.

**What it is at 1.0.0:**

- **Three components** — a ~18 MB single-binary Go agent (DNS resolver +
  DLP pipeline + local HTTP API + optional MITM proxy), a Chrome MV3 /
  Firefox / Safari browser extension, and an Electron system-tray app.
- **163 detection patterns** across 13 categories (secrets, API keys,
  PII, source code, IaC/vault strings, package-manager creds, …).
- **Context-aware scoring** (Phase 8) — per-destination and per-path
  bias cuts false positives on code hosts while holding recall.
- **Privacy invariant** — zero per-event content, domains, IPs, or
  identifiers ever persisted; only aggregate integer counters reach
  disk. Enforced by a build-failing privacy test. Two documented,
  opt-in/hashed carve-outs (salted allowlist; consent-gated block log,
  off by default).
- **Local-first** — no account, no telemetry, no cloud backend.
- **One-click UX** — managed bundled agent, privileged-helper daemon
  (zero admin prompts after first install on macOS), and self-healing
  startup.
- **Cross-platform installers** — macOS dmg, Windows exe, Linux
  AppImage/deb, plus packaged extensions. _(Builds are currently
  unsigned; Developer ID signing / notarization is owed before wide
  distribution.)_

> **Release note:** the `v1.0.0` git tag (which triggers the public
> release-build workflow) has **not** been cut yet — that is a
> maintainer action. This entry is the prepared launch changelog.

### Fixed — macOS: enabling protection no longer re-prompts on every toggle

Even after admin-prompt batching, the tray's main toggle still cost
**two** password dialogs on every enable: one for the CA trust install
(`/api/system/ca`) and one for the proxy apply (`/api/system/proxy`).
The CA dialog fired every single time because the renderer gated it on
`ca_installed` — which only means "the cert file exists on disk", not
"already trusted" — so it re-ran `security add-trusted-cert` needlessly.
Now `sysconf.CATrusted` checks the System keychain without elevation and
`sysconf.ApplyProxyWithCA` folds the (conditional) CA trust into the same
`osascript … "with administrator privileges"` batch as the
`networksetup`/`pfctl` commands. The Electron toggle drops its separate
`installSystemCA` call. Result: first enable = one prompt; every later
enable = one prompt (proxy only, CA skipped because already trusted).

### Fixed — system proxy auto-restores after a non-graceful agent exit

The graceful-quit dialog only covered tray-menu quits. On a crash,
`SIGKILL`, force-quit, or reboot the `SIGTERM` restore never ran, and
because `sysProxyOn` lived only in memory the restarted agent had no idea
it had left the system proxy pointing at a now-dead listener — so every
HTTPS request hung with no clear reason. The agent now persists
`{proxy,dns}` to `~/.secure-edge/sysconf-state.json` on every apply or
restore, and `api.ReconcileSysConfOnStartup` reloads those flags on boot.
If the disk says the proxy was applied but no listener is serving, it
restores the system network settings (off the init path, so the single
post-crash admin prompt doesn't block startup). Graceful exits persist
`proxy=false`, so they never trigger a startup prompt.

### Fixed — macOS: one admin prompt per proxy/DNS toggle (was N)

`agent/internal/sysconf/sysconf_darwin.go` previously issued a
separate `networksetup`/`pfctl` invocation — and therefore a separate
macOS authorization prompt — for every network service and direction.
A machine with Wi-Fi + Ethernet + a bridge could see 6–8 password
dialogs on a single proxy toggle ("permission prompt on every click").
`applyProxy` / `restoreProxy` / `applyDNS` / `restoreDNS` now build a
single `/bin/sh` script and run it through one
`osascript … "with administrator privileges"` call, so the user
authorizes once per toggle. Service names and paths are single-quoted
(`shQuote`) so names with spaces/slashes survive; the QUIC pf-anchor
write/flush is folded into the same root script.

### Fixed — Electron: graceful quit while the MITM proxy is active

Quitting the tray with the proxy on used to leave system network
settings pointing at `127.0.0.1:8443` with no listener, so every
HTTPS request silently failed with no clear reason. `before-quit`
now intercepts the quit while the proxy is running and shows a
three-button dialog ("Disable proxy and quit" / "Quit anyway" /
"Cancel"); the first option restores the system proxy via
`POST /api/system/proxy` (bearer-authenticated, best-effort, 4s
timeout) before exiting.

### Fixed — Flaky `internal/dlp` allowlist E2E tests

The Phase 8 Config H test helper `newAllowlistDB` in
`agent/internal/dlp/allowlist_test.go` failed roughly 4 of 5
full-package runs with `t.TempDir RemoveAll cleanup: directory not
empty`. Root cause: `modernc.org/sqlite` left a rollback-journal
sidecar (`<dbfile>-journal`) in the temp directory briefly after
`db.Close()`, racing `t.TempDir`'s `RemoveAll`. The `t.Cleanup`
closure now `filepath.Glob`s every sidecar matching `<dbfile>*` and
removes it before `RemoveAll` runs. After the fix, 10 consecutive
full-package runs all pass.

### Security — GO-2026-4559 (golang.org/x/net HTTP/2 frame panic)

Found 2026-05-27 by a `govulncheck` sweep against `develop` HEAD: the
agent's HTTP API server and outbound HTTP client transitively reached
the vulnerable HTTP/2 framer code in `golang.org/x/net@v0.50.0`
(33 call-site traces from `api.ListenAndServe`, `heartbeat.SendOnce`,
`profile.LoadFromURL`). Bumped to `v0.51.0` via
`go get golang.org/x/net@v0.51.0 && go mod tidy`. After the bump,
`govulncheck ./...` reports zero reachable vulnerabilities and the
full `go test -race ./...` suite remains green.

### Added — Phase 8: Context-aware DLP (Config F + F2 + H sweet spot)

Shipped on `develop` 2026-05-26 (commits `e2a9b5b` → `04a3ab5`,
tagged `v0.8.0` at the merge commit). The `a84f979` privacy review
cleared on 2026-05-27 and `v0.8.0` was promoted into `main`. See
[BENCHMARKS.md](./BENCHMARKS.md) for measured impact.

- **F — destination context.** Extension forwards
  `source{destination_kind, destination_host, element_kind,
  in_code_fence, language_hint, surrounding_hash, page_url_hash}`
  on every `POST /api/dlp/scan`. Agent applies per-destination
  scoring bias (`code_host: −2`, `network_body: +1`, etc.) plus
  optional per-pattern overrides via `Pattern.ContextBias`.
  Wire-format-compatible — old extensions continue to work.
- **F2 — path context.** Splits `source.path_hint` from
  `language_hint`. DOM scrapers for GitHub, GitLab, Bitbucket,
  Codeberg, and Sourcehut populate the path; matches on fixture-
  shaped paths (`*_test.*`, `fixtures/`, `__tests__/`, `mocks/`,
  `spec/`) over a `code_host` destination get an additional −1
  bias.
- **H — per-user feedback allowlist.** Toast "never block this
  value again" button. Local SQLite `dlp_allowlist` table indexed
  by **salted** SHA-256 of normalised value; the per-install salt
  lives at `~/.secure-edge/allowlist-salt` and defeats cross-
  install lookup. `GET/POST/DELETE /api/dlp/allowlist` endpoints
  (bearer-auth). Electron Settings → Allowlist page lists scope +
  age and allows manual removal. Enterprise profiles with
  `managed=true` disable user creation (returns 403).
- **Bench tooling.** `agent/cmd/dlp-bench` compares main / phase7 /
  phase8 on an arbitrary corpus and segments blocks into
  FP-likely vs TP-candidate by path heuristic; `--dump-suppressed-tp`
  writes an audit TSV for manual classification.
  `--destination-mix={worst,realistic}` picks between the worst-case
  ceiling (every line code_host) and a production-shaped sample
  (40% ai_chat / 30% code_host / 20% ai_code / 10% network).
  1M-line `~/Developer` corpus snapshot:
  worst-case **211 → 41 blocks (−80.6 %, ≈ 83 % real FP reduction
  after manual classification)** — the ceiling;
  realistic-mix **206 → 161 blocks (−21.8 %, heuristic-only)** —
  the production headline. p50 latency 23 µs → 37 µs, privacy
  invariant preserved end-to-end.

### Deferred — Phase 9: Signed community bloom packs (Config G)

Distributed PULL-only by design — agent fetches signed, versioned
bloom packs; never pushes telemetry. Preserves the privacy
invariant unconditionally. Build only when a commercial customer
needs the network-effect moat.

### Research preview — Config L (ML scorer)

Per-candidate ONNX char-CNN consuming H's user-blessed allowlist
clicks as labelled training data. Distributed separately from the
open-source engine under a partner-evaluation license. Targeted
for early 2027 after H has accumulated ~6 months of labels.

### Added — Phase 7: Accuracy Hardening (Config E)

- **A1 — adversary-resistant content normalisation**
  (`agent/internal/dlp/normalize.go`). Zero-width / format-character
  strip, ~50-glyph Cyrillic + Greek homoglyph fold, NFKC
  normalisation, and inline base64 decode of printable blocks. Runs
  before every scan, defeating the three common obfuscation tricks
  that previously slipped real secrets past pattern-based DLP.
- **A2 — multi-piece exfil correlator**
  (`agent/internal/dlp/correlator.go`). A 30-second in-memory tail per
  session (default 256 bytes, 4 096 max simultaneous sessions) is
  prepended to each scan so secrets split across consecutive pastes
  from the same browser tab are reassembled and detected. Engaged
  when callers supply a `session_id` to the new
  `Pipeline.ScanSession(...)` / `POST /api/dlp/scan` JSON body.
- **C1 — public-example bloom**
  (`agent/internal/dlp/bloom.go`). Curated SHA-256 hash table of well-
  known docs values (AWS canonical example key, Stripe test keys, PCI
  test card numbers, RFC 4122 documentation UUIDs, the jwt.io
  canonical token, etc.). A hit short-circuits the match. Stored as
  hashes only — literal values do not ship in the binary.
- **C2 — placeholder-shape router**
  (`agent/internal/dlp/codecontext.go`). Catches `<YOUR_API_KEY>`,
  `{{var}}`, `${VAR}`, marker substrings (`your-`, `_here`,
  `placeholder`, `todo_`, `fixme`, `dummy_`, `redacted`, …) and
  repeated mask characters (`xxxxxxxxxxxx`, `***********`, `●●●●●●●●●`).
- **Browser-extension session wiring**
  (`extension/src/content/scan-client.ts`,
  `extension/src/background/service-worker.ts`,
  `extension/src/shared.ts`). Each content script generates a per-tab
  opaque `session_id` at load time and forwards it on every scan
  request through both the Native Messaging and HTTP transports.
- **FP benchmark corpus** under
  `agent/internal/dlp/testdata/fp_corpus/` (public examples,
  placeholders, benign prose, clear secrets, obfuscated secrets) with
  a `make dlp-bench` target. The new
  `TestFPCorpus` reports precision / recall / F1 / FP rate and fails
  CI below `precision ≥ 90 %` / `recall ≥ 60 %`. Launch-day measured
  values: precision 100 %, recall 73 %, FP rate 0 % on the 99-entry
  corpus.

Pattern count is now **163** across **13** JSON categories (up from
139 at the end of Phase 6).

### Added — Phase 6: Hardening, Ecosystem Expansion & Community

- Expanded the DLP pattern library by ~30 patterns across Terraform,
  container registries, secret managers, OAuth2/OIDC, IaC vault
  strings, and package-manager ecosystems.
- Adaptive scanning for large payloads, pattern category grouping,
  short-lived LRU scan cache, and concurrent regex evaluation for
  payloads over 10 KiB.
- Browser extension: drag-and-drop interception, dynamic content
  script registration so Tier-2 host updates take effect without an
  extension reload, an options page, and opt-in clipboard scanning.
- Platform hardening: agent self-update via GitHub Releases
  (SHA-256 + Ed25519 verification), graceful shutdown that waits for
  in-flight scans, runtime metadata in `/api/status`, and a
  configurable token-bucket rate limiter on `/api/dlp/scan`.
- Electron tray UI: dark mode tuned for WCAG 2.1 AA contrast, a
  read-only Rules page, a first-run setup wizard, and an in-memory
  recent-blocks list.
- Testing & quality: end-to-end DNS test, Go native fuzzing for the
  DLP pipeline, a Playwright-based extension integration harness,
  and a CI coverage gate that fails when the DLP package drops
  below 80%.
- Community files: `CONTRIBUTING.md`, this changelog, `SECURITY.md`,
  GitHub issue/PR templates.

## [0.5.0] — 2026-05-13 — Phase 5

### Added

- Enterprise profile distribution with policy lockdown, signed
  profile manifests, and an /api/profile endpoint.
- Tamper detection comparing the running DNS / proxy configuration
  against the agent's expected state and surfacing a hash-mismatch
  signal.
- Optional aggregate heartbeat (`heartbeat_url`) that POSTs only
  agent version + OS metadata + anonymous counters. No content,
  domains, or IPs are ever included.
- Admin allow/block override store backed by SQLite with a CRUD API
  under `/api/rules/override`.
- Expanded DLP pattern library (~95 new patterns) across Java,
  Rust, frontend frameworks, desktop publishing, AI/ML APIs, iOS,
  and others. See `docs/accessibility.md` and `BENCHMARKS.md` for
  the audit trail.

### Changed

- DLP pattern severity scoring is now data-driven via the
  `score_weight` field, allowing low-confidence ecosystems to score
  lower without removing them.
- Status page surfaces tamper detection state and enterprise profile
  lockdown.

### Fixed

- Aho-Corasick automaton switched to `MatchThreadSafe()` so the
  worker-pool path no longer drops hits under concurrent access.
- Several accessibility regressions in the Electron tray: tablist
  arrow-key navigation, visible focus rings, and labelled form
  controls. See `docs/accessibility.md`.

## [0.4.0] — 2026-05-12 — Phase 4

### Added

- Local MITM proxy with on-demand CA generation, system-trust
  installer scripts for macOS, Linux, and Windows, and a pinning
  bypass list for apps that break under MITM.
- Per-host classification — Tier-1 hosts route DNS only, Tier-2
  hosts route through the proxy with DLP enabled.
- Electron Proxy page for enabling/disabling the proxy, installing
  the CA, and toggling system proxy configuration.
- Safari extension build (`manifest.safari.json`) and Firefox
  build (`manifest.firefox.json`) alongside the existing Chrome
  Manifest V3.

## [0.3.0] — 2026-05-12 — Phase 3

### Added

- Rule auto-updater that polls a manifest URL and atomically swaps
  bundled rule files when a newer version is available.
- Multi-platform installers: a Homebrew tap, a Debian `.deb`, a
  Windows MSI, and a portable archive.
- CI workflow (`.github/workflows/ci.yml`) that runs the Go test
  suite, Electron typecheck, and extension typecheck on every push.

## [0.2.0] — 2026-05-12 — Phase 2

### Added

- DLP pipeline: Aho-Corasick prefix scanner → regex validator →
  hotword proximity check → entropy gate → exclusion filter →
  threshold engine.
- Browser extension (Chrome Manifest V3) that intercepts paste and
  form-submit events on configured AI tool hosts and routes them
  through `/api/dlp/scan`.
- Bundled DLP rule files (`rules/dlp_patterns.json`,
  `rules/dlp_exclusions.json`) with ~70 starter patterns.
- Native messaging bridge between the extension and the local
  agent for hosts where the loopback HTTP API is unreachable.

## [0.1.0] — 2026-05-12 — Phase 1

### Added

- Initial public release.
- Go agent: DNS resolver with policy engine, bundled rules, SQLite
  store for stats and config, local HTTP API on
  `127.0.0.1:9191`.
- Electron tray app with Status and Settings pages.
- Bundled domain blocklists for malware, phishing, tracking, and
  ads.
- Platform integration scripts for setting system DNS to the
  agent.
