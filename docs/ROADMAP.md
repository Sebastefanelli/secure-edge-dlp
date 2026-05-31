# Roadmap

Public roadmap for Secure Edge. Updated 2026-05-31.

> Looking for the forward-looking direction? See the
> [project roadmap](https://github.com/ShieldNet-360/secure-edge-dlp/blob/main/ROADMAP.md).
> This page is the detailed shipped-phase log.

The engine evolves through **phases** (shipping milestones) and
**configs** (engine variants — see [ENGINE-CONFIGS.md](./ENGINE-CONFIGS.md)
for the long-lived branch + tag pattern).

## Shipped

### Phase 1 — DNS blocking + Electron tray (2026-05-12 · `0.1.0`)
Embedded DNS resolver, policy engine, SQLite for config + counters,
local HTTP API, tray UI.

### Phase 2 — Layered DLP pipeline (2026-05-12 · `0.2.0`)
Aho-Corasick + regex + hotword + entropy + exclusion + threshold.
Browser extension (Chrome MV3) with paste / form / fetch interception.

### Phase 3 — Rule auto-updater + multi-platform installers (2026-05-12 · `0.3.0`)
Manifest-based rule updates. `.pkg` / MSI / `.deb` / `.rpm` packaging.
GitHub Actions CI.

### Phase 4 — Local MITM proxy + Safari/Firefox builds (2026-05-12 · `0.4.0`)
goproxy on `127.0.0.1:8443`. Per-device ECDSA P-256 Root CA. Tier-based
selective decryption. Firefox + Safari Web Extension ports.

### Phase 5 — Enterprise features (2026-05-13 · `0.5.0`)
Profile distribution + lockdown, tamper detection, optional heartbeat,
admin overrides, ~95 new patterns.

### Phase 6 — Hardening + ecosystem (2026-05-13 · `[Unreleased]`)
Adaptive scanning, LRU scan cache, concurrent regex eval, agent self-update,
rate limiter, ~30 new patterns, MkDocs site.

### Phase 7 — Config E accuracy stack (2026-05-26 · `v0.7.0-config-e`)
- **A1 normalize** — zero-width strip, ~50-glyph homoglyph fold, NFKC,
  inline base64 decode.
- **A2 correlator** — 30 s in-memory per-session tail (256 B, 4096 max
  sessions) for multi-piece exfil reassembly.
- **C1 public-example bloom** — SHA-256 hash table of AWS docs canonical,
  Stripe test, PCI test cards, RFC 4122 documentation UUIDs, jwt.io
  canonical token, GitHub PAT placeholders.
- **C2 placeholder-shape router** — `<YOUR_KEY>`, `{{var}}`, `${VAR}`,
  marker substrings, repeated mask characters.
- **FP corpus + `make dlp-bench`** — `precision 100 %, recall 73 %,
  FP rate 0 %` on the 99-entry curated corpus.

### Phase 8 — Sweet spot: context-aware DLP (2026-05-26 · `v0.8.0` on `develop`)

Bench on a 1M-line `~/Developer` corpus. Two headline numbers,
depending on destination synthesis:

- **Realistic mix** (40 % ai_chat / 30 % code_host / 20 % ai_code /
  10 % network) — the external headline: **206 → 161 blocks
  (−21.8 %)**. This is the FP class genuinely targeted by F + F2,
  with destinations sampled from a production-shaped prior.
- **Worst case** (every line `code_host`, maximum F bias) — the
  ceiling: **211 → 41 blocks (−80.6 %)**, ≈ 83 % real FP reduction
  after manual classification.

p50 latency 23 µs → 37 µs. Privacy invariant preserved end-to-end.
Full snapshot + both columns in [BENCHMARKS.md](../BENCHMARKS.md).
`v0.8.0` is tagged at the merge commit; the `a84f979` privacy
review cleared on 2026-05-27 and `v0.8.0` was promoted into the
release `main` branch.

Three components shipped on the `config-f` branch and merged into
`develop` (commit `04a3ab5`):

| Component | What it adds |
|---|---|
| **F — destination context** | Extension forwards `source{destination_kind, destination_host, element_kind, in_code_fence, language_hint, surrounding_hash, page_url_hash}` to every scan. Agent applies per-destination scoring bias (`code_host: −2`, `network_body: +1`, etc.). |
| **F2 — path context** | Adds hashed `source.path_hint` separate from language hint. Suppresses fixtures matched in `*_test.go` / `fixtures/` / `__tests__/` / `mocks/` on code-host destinations. |
| **H — per-user feedback allowlist** | Toast button: "never block this exact value again." Local SQLite `dlp_allowlist` table indexed by **salted** SHA-256 of normalised value (per-install salt at `~/.secure-edge/allowlist-salt` defeats cross-install lookup). Enterprise profiles with `managed=true` disable user creation. |

Design doc: [CONFIG-F.md](./CONFIG-F.md). All three preserve the
privacy invariant: F/F2 send only truncated hashes for content-derived
fields; H persists only salted hashes locally.

### v1.0.0 — Public OSS launch (2026-05-31)

First public open-source release at
[github.com/ShieldNet-360/secure-edge-dlp](https://github.com/ShieldNet-360/secure-edge-dlp)
under the MIT license. Beyond the engine, this milestone is about **trust you can
verify**:

| Area | Shipped |
|---|---|
| **Release** | `v1.0.0` — agent (5 platforms), Electron installers, browser extensions, `SHA256SUMS`, CycloneDX **SBOM**. |
| **Verifiability** | **Reproducible agent builds** (CI-enforced, 5/5 bit-identical) + SLSA provenance + Sigstore. See [Reproducible builds](reproducible-builds.md). |
| **Evidence** | [Whitepaper & math](whitepaper.md), [QA](reports/qa.md), [Performance](reports/performance.md), and [Security](reports/security.md) reports — all regenerated from tests. |
| **Supply chain** | CodeQL, OpenSSF Scorecard, [OpenSSF Best Practices](https://www.bestpractices.dev/projects/13054), Dependabot, SHA-pinned actions. |
| **Distribution** | Homebrew cask + winget manifests (auto-synced per release). See [Installation](installation.md). |
| **Community** | Governance, Support, Discussions, seeded issues, and a **pattern-contribution flywheel** with an automated 0-false-positive gate. |

Headline quality: 15/15 packages pass under `-race`, **100% precision / 0% false
positives**, 0 reachable vulnerabilities.

## In progress

### Library extraction + distribution (Q3 2026, parallel to Phase 8 release)

To grow the developer community around the engine:

- Extract `agent/internal/dlp/` as a standalone Go library
  `github.com/{org}/edge-dlp` — importable in three lines.
- Ship a CLI: `go install ./cmd/edge-dlp@latest`.
- Ship a GitHub Action: `{org}/edge-dlp-action@v1` blocks secrets in PRs.
- Ship a pre-commit hook.
- Rewrite the main README hero around the homoglyph defeat demo.

## Future

### Phase 9 — Optional: signed community bloom packs (2027)

Config G as a **pull-only** mechanism — the agent fetches signed,
versioned bloom packs from a central distribution channel. The
agent never pushes telemetry; pack contributors submit upstream via
PR with hash + provenance evidence. Preserves the privacy invariant
unconditionally. Decision gated on whether the network-effect moat
materialises as a commercial requirement.

### Research preview — Config L (advanced ML scorer)

Config L is positioned as a **research preview** — a per-candidate
ONNX char-CNN scorer that sits on top of E+F+F2+H and consumes the
allowlist clicks as labelled training data. Distributed separately
from the main engine for partner demos, academic alliances, and
research positioning. **Not part of the open-source core engine.**

Build starts after Phase 8 H has accumulated enough labelled
clicks (~6 months of production use) to bootstrap training.

## Explicit non-goals

- **Vendor-API validation** (AWS STS, GitHub `/user`) — breaks the
  privacy invariant.
- **Cloud telemetry of per-scan content** — same.
- **A closed-source detector tier** — breaks the community-rule
  contribution model.
- **Per-mode forked engine** — the same Go package must run as edge
  agent, MITM proxy, network DPI sidecar, SDK, and hosted API.
  Anything that requires per-mode code forks is rejected.

## How to follow

- Tag a config milestone: `v{major}.{minor}.{patch}-config-{x}`. See
  [ENGINE-CONFIGS.md](./ENGINE-CONFIGS.md).
- Track day-to-day work via GitHub issues + the project board.
- For rationale on individual phases, see the corresponding
  [CHANGELOG.md](../CHANGELOG.md) entries.
