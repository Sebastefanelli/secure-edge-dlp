# Engine Configs — Long-Lived Branch & Tag Pattern

Secure Edge ships a single DLP engine in any given binary, but the
*design* of that engine evolves as we try different layer
combinations (Config E today; F, G, H, L planned). This document
defines the git workflow that lets us:

- develop multiple engine configs **in parallel** as a team,
- **switch between any of them** at any point in the future,
- prove a config with the bench before promoting it to `develop`,
- never lose a known-good engine to experimentation churn.

## Branch & tag layout

```
main                  ← release tag target (unchanged)
develop               ← current shipping candidate (unchanged)

config-e              ← long-lived, holds Config E forever
config-f              ← long-lived, F development trunk
config-g              ← (future) G development trunk
config-h              ← (future) H development trunk
config-l              ← (future) L development trunk

config-f/<feature>    ← short-lived sub-branches off config-f
config-g/<feature>    ← ditto for G
...

tags:
  v0.7.0-config-e     ← Config E launch milestone
  v0.7.1-config-e     ← (future) E patch
  v0.8.0-config-f     ← (future) first F milestone
  v0.8.N-config-f     ← (future) subsequent F milestones
  ...
```

### Rules

1. **One config per long-lived branch.** `config-e` is Config E,
   forever. Never merge F work into `config-e`. The whole point is
   that `git checkout config-e` always gives you Config E.
2. **Tag every milestone.** Annotated tags only (`git tag -a`).
   Convention: `v{major}.{minor}.{patch}-config-{x}`. Minor bumps
   for new layer additions, patches for fixes within a config.
3. **Sub-branches off a config-X branch.** Team members work on
   `config-f/scoring-bias`, `config-f/extension-wiring`, etc., then
   PR back to `config-f`. Sub-branches are short-lived; delete
   after merge.
4. **`develop` only advances when a config is promoted.** When a
   config-X branch is proven by the bench and signed off, merge
   `config-x` → `develop`. Until then, `develop` keeps whatever was
   last promoted.

## Daily workflows

### Switch to a config

```bash
# latest of a config (includes any patches the team has merged)
git checkout config-e
git checkout config-f

# exact milestone (immutable — same bytes every time)
git checkout v0.7.0-config-e

# build and run
cd agent && make build && ./secure-edge-agent --config ../config.yaml
```

The binary at each checkout *is* that config. No flag, no env var —
the engine layers compiled into the binary define the behaviour.

### Start a new sub-feature on a config

```bash
git checkout config-f
git pull
git checkout -b config-f/per-destination-thresholds
# ... commits ...
git push -u origin config-f/per-destination-thresholds
# PR into config-f
```

### Tag a milestone

```bash
git checkout config-f
git tag -a v0.8.3-config-f -m "Config F milestone 3: scoring bias landed, bench shows 47% FP reduction"
git push origin v0.8.3-config-f
```

### Promote a config to `develop`

```bash
git checkout develop
git pull
git merge --no-ff config-f -m "promote Config F to develop (v0.8.5-config-f)"
git push origin develop
```

`--no-ff` keeps the merge commit so the history shows when the
promotion happened.

### Compare two configs

```bash
# what changed in the engine between E and F?
git diff config-e..config-f -- agent/internal/dlp/

# commits unique to F since E baseline
git log config-e..config-f --oneline -- agent/internal/dlp/

# bench both: build and run twice
git checkout config-e && cd agent && make build && \
  ./secure-edge-agent --config /tmp/bench.yaml &
PID_E=$!
# ... collect bench output ...
kill $PID_E
git checkout config-f && make build && ./secure-edge-agent --config /tmp/bench.yaml &
PID_F=$!
# ... collect bench output ...
kill $PID_F
```

### Roll a single file back to Config E without leaving your branch

```bash
git checkout v0.7.0-config-e -- agent/internal/dlp/pipeline.go
# review the change you just undid
git diff HEAD -- agent/internal/dlp/pipeline.go
```

### Nuke a feature branch and restart

```bash
git checkout config-f
git branch -D config-f/scoring-bias                  # local
git push origin --delete config-f/scoring-bias       # remote — ask before doing this
```

## Optional: runtime engine selector (future, not implemented)

The pattern above gives you **build-time** switching. If you later
want **runtime** switching (one binary that can run any config based
on `config.yaml`), the agent would need:

- a `engine_profile: config-e | config-f | ...` field in
  `config.yaml`,
- each layer (A1, A2, C1, C2, future B1, X1, …) gated by an
  `if cfg.EngineLayers.Has("A1") { p.EnableA1(...) }` switch in
  `cmd/agent/main.go`,
- engine layers added as new code that doesn't break existing
  configs (everything opt-in via the profile map).

The trade-off: runtime switching means every binary carries every
config's code (binary-size + audit-surface inflation), and forces
all future configs to be backwards-compatible at the type level.
The build-time pattern above keeps configs cleanly separated and is
the lower-risk default.

Decision: **stick with build-time switching until at least three
configs are in active use**. Revisit if/when comparing configs in
production becomes a daily activity.

## When to delete a config branch

Never delete a config branch that has shipped. If a config was
never tagged and never promoted to `develop`, it can be deleted
once the team agrees it's abandoned — but prefer to leave it
around. Branches are free; lost institutional memory isn't.

## Quick reference

| Want | Command |
|---|---|
| Run Config E exactly as launched | `git checkout v0.7.0-config-e && make build` |
| Run latest of any config X | `git checkout config-X && make build` |
| See what changed in the engine since Config E | `git log v0.7.0-config-e..HEAD -- agent/internal/dlp/` |
| Diff engine between configs | `git diff config-e..config-f -- agent/internal/dlp/` |
| Tag a new milestone | `git tag -a v0.X.Y-config-Z -m "..." && git push origin v0.X.Y-config-Z` |
| Promote a config to shipping | `git checkout develop && git merge --no-ff config-X` |
