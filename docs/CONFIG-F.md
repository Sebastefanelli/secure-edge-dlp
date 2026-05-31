# Config F — Source-Context Plumbing

**Status:** design proposal · **Author:** Phase 8 kick-off ·
**Targets:** 40–60 % FP reduction on the real-source-code corpus
(867k lines) where Config E only moved 1 of 554 FPs.

---

## Why Config E plateaued

A1/A2/C1/C2 are **value-only** filters. They inspect `match.Value` in
isolation — strip zero-width chars, fold homoglyphs, hash against a
public-example set, recognise placeholder shapes. The dominant
remaining FP class on real source code is **realistic-looking values
committed as test fixtures** (`AKIA9P2QRMZN…` inside `_test.go`,
`stripe.fixtures.json`, etc.). No value-only filter can distinguish
*"a real key being exfiltrated to ChatGPT"* from *"a synthetic key
landing in pkg/billing/fixtures_test.go on GitHub"* — the bytes are
indistinguishable; **only the destination differs**. Config F
threads that signal end-to-end.

## Strategic fit (one sidebar — the billion-dollar arc)

Source-context plumbing is the rails for three follow-on moats that
turn Secure Edge from a deterministic open-source tool into a
defensible OSS-core platform:

1. **Config F (now):** destination-aware scoring. Cuts FPs, no new
   data leaves the device.
2. **Config G (later):** opt-in *aggregate* `(destination_kind,
   pattern_name, blocked?)` telemetry → shared rule updates and
   per-destination bloom packs published back to all installs.
   Network effect, like rspamd / CrowdSec, with zero PII.
3. **Config H (cloud):** per-org policy bundles + marketplace
   (Phase 5 profile distribution extended). Agent stays MIT; control
   plane is the managed paid tier. Same pattern as HashiCorp Vault,
   GitGuardian, Tailscale Headscale.

Config F is the schema everyone downstream depends on. Get it
right once.

---

## 1. `SourceContext` schema

Every field is **optional**. The extension fills what it can per
interceptor; the agent uses what it gets.

| Field | Type | Source (extension side) | Used by agent for |
|---|---|---|---|
| `destination_kind` | enum string | `ai_chat` / `ai_code` / `code_host` / `paste_bin` / `social` / `email` / `unknown` — derived from `destination_host` against the existing rule files | Threshold override + per-pattern bias |
| `destination_host` | string | `window.location.hostname` (already known to the page) | Bias resolution + future per-host tuning |
| `element_kind` | enum string | `input` / `textarea` / `contenteditable` / `form_submit` / `network_body` / `drag_drop` / `clipboard` — one per interceptor | Intent strength signal |
| `in_code_fence` | bool | true when the focused element is inside a `<pre>`, a markdown-rendered code block, or a Monaco/CodeMirror instance | Filter "language demo" pastes |
| `language_hint` | string | from a `<code class="language-…">`, file-tree filename next to a Monaco instance, or `""` | Test-fixture recognition |
| `surrounding_hash` | 16-hex string | SHA-256 of normalised content+host+element, truncated to 8 bytes | Repeat-suppression key (same paste in same context = same hash) |
| `page_url_hash` | 16-hex string | SHA-256 of `host+pathname` (no query), truncated to 8 bytes | Future telemetry bucket key |

**Privacy invariant preserved.** `destination_host` is "in the
clear" because the extension is the agent owner — the agent already
knows the Tier-2 host list from `rules/ai_chat_dlp.txt`. No raw URL,
no surrounding text, and no user identifier ever crosses the
boundary. The two `*_hash` fields are one-way and truncated to 64
bits so even brute-force is prohibitively expensive without a target
plaintext.

## 2. Wire format

Extend `dlpScanRequest` in `agent/internal/api/handlers.go:393`:

```json
POST /api/dlp/scan
{
  "content": "...",
  "session_id": "uuid-or-empty",
  "source": {
    "destination_kind": "ai_chat",
    "destination_host": "chat.openai.com",
    "element_kind": "contenteditable",
    "in_code_fence": false,
    "language_hint": "",
    "surrounding_hash": "a1b2c3d4e5f60718",
    "page_url_hash": "f1e2d3c4b5a69788"
  }
}
```

Response shape unchanged (`{blocked, pattern_name, score}`) — Config
F is a *scoring* change, not a contract change.

## 3. Agent-side scoring bias rules

Bias is **additive on top of the existing per-match score**. Applied
in `evaluatePattern` (pipeline.go:361) after `ScoreMatch`, before the
threshold check.

| Signal | Delta | Rationale |
|---|---|---|
| `destination_kind == code_host` (github.com, gitlab.com, …) AND match is in a value that A1/A2/C1/C2 didn't filter | **−2** | Dominant real-world FP source per 867k bench: committed test fixtures |
| `destination_kind == ai_chat` AND `element_kind == contenteditable` | +0 (baseline) | Already the assumed common case |
| `element_kind == network_body` (raw outbound fetch/XHR) | **+1** | Programmatic exfil > human paste — higher intent |
| `in_code_fence == true` AND match severity ≤ `medium` | **−1** | Code-demo pastes ("here's how the AWS SDK works") |
| `language_hint matches /^test|fixture|spec$/i` | **−1** | Author is showing test data |
| Surrounding hash seen in the last 30 s with same verdict | **cache hit** — return cached `ScanResult` | Suppress duplicate paste/form/network triple-fires |

Per-pattern overrides live in a new optional `context_bias` map on
`Pattern`:

```json
{
  "name": "AWS Access Key",
  "context_bias": { "code_host": -3, "paste_bin": +1 }
}
```

Pattern-level bias wins over the global table. Defaults preserve
Config E behaviour exactly (empty map = no delta).

## 4. Backwards-compatibility plan

| Caller \ Agent | Config E agent | Config F agent |
|---|---|---|
| Config E extension (no `source`) | works (today) | works — neutral scoring, identical to today |
| Config F extension (sends `source`) | `source` field silently dropped by JSON unmarshal; works as today | full context-aware scoring |

No flag day. Roll the agent first (no behaviour change), then the
extension. Both can deploy independently.

## 5. Test plan

1. **Unit (handlers):** `dlpScanRequest` JSON round-trip with and
   without `source`; missing fields default sensibly.
2. **Unit (scorer):** table-driven test of every bias rule above —
   one row per signal, asserting the exact delta applied.
3. **Integration (pipeline):** same `AKIA…` content scanned twice —
   `destination_kind=ai_chat` blocks (score 4), `destination_kind=
   code_host` allows (score 2 after bias, below threshold 3).
4. **FP corpus:** extend each entry in `agent/internal/dlp/testdata/
   fp_corpus/*.txt` with an inline `# context: code_host` directive;
   `TestFPCorpus` reports precision/recall **per destination_kind**.
   New CI floor: `FP rate on code_host ≤ 0.05 %`.
5. **Browser-side (jest):** each interceptor (`paste-interceptor`,
   `form-interceptor`, `network-interceptor`, `drag-interceptor`,
   `clipboard-monitor`) populates the correct `element_kind` and
   passes through `scan-client`.
6. **End-to-end bench:** rerun the 867k-line `dlp-bench` with
   `--source-kind code_host` injected for every entry (since the
   corpus is sourced from `~/dev`). Acceptance gate: **≥ 40 % FP
   reduction vs `develop` HEAD**, no recall regression on
   `clear_secrets_must_trigger.txt`.

## 6. Out of scope (explicit non-goals)

- Active vendor-API validation (AWS STS, GitHub /user) — privacy
  invariant violation.
- Cloud telemetry of `source` fields — that's Config G, deliberately
  separate so the F → G boundary is the privacy-decision boundary.
- Per-user feedback allowlist UI — Config F priority 3, depends on
  this schema but ships separately.
- ML classifier — Config F priority 4, ~4–6 wk lift, post-launch.

## 7. Open questions

1. Should `destination_kind` be derived **agent-side** (extension
   only sends `destination_host`)? Pros: single source of truth in
   `rules/ai_chat_dlp.txt`. Cons: extension can't pre-skip Tier-1
   hosts before the round-trip. **Recommended: derive on both sides;
   extension uses its bucket for early-skip, agent re-derives for
   the authoritative scoring.**
2. `surrounding_hash` window size — 64 bytes either side, or whole
   element? **Recommended: 64 bytes either side, capped.**
3. Should `context_bias` ship as a new JSON file
   (`rules/dlp_context_bias.json`) or inline on each pattern?
   **Recommended: inline — it's per-pattern semantics and authors
   already touch `dlp_patterns.json`.**

---

**Next step after sign-off:** open three branches off `develop` —
`config-f/schema` (agent + extension types only), `config-f/scoring`
(agent bias rules), `config-f/extension-wiring` (interceptors fill
`source`). Ship in that order so the schema PR can be reviewed and
merged before the behavioural changes land.
