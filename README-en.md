# dsh-sanctions

[![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE) [![DSH plugin](https://img.shields.io/badge/dsh--plugin-✅-green)](https://github.com/topics/dsh-plugin)

[中文](README.md)

<!-- automd:compat -->
DeepSeek Harness `>=0.4.0-rc.1 <0.5.0-0` · Node `>=24.9.0 <25 || >=26.13.1` · In-memory offline screening, zero runtime dependencies, no network or disk writes
<!-- /automd:compat -->

<!-- automd:npm-downloads -->
> npm total downloads: **556** (2026-12-19 to 2026-12-21, [official API](https://api.npmjs.org/downloads/point/2026-12-19:2026-12-21/dsh-sanctions); raw npm count incl. CI/mirrors/bots)
<!-- /automd:npm-downloads -->

## Overview

`dsh-sanctions` is an offline sanctions and restricted-list name pre-screening plugin for DeepSeek Harness (pure JS ESM, zero build step, zero runtime dependencies). Over user-supplied list snapshots, it runs deterministic normalization, alias matching, token-subset matching, and optional Levenshtein fuzzy matching, returning Markdown or JSON reports with 9 false-positive review hints and list audit metadata.

## Quick Start

1. Install the plugin:

```sh
dsh plugin --profile web add dsh-sanctions
```

2. Minimal configuration (`cordis.patch.yml`, no plugin-level keys required):

```yaml
- insert:
    - id: dsh-sanctions
      name: dsh-sanctions
```

3. Run local tests, or try in chat: `Use sanctions_screen to screen these counterparty names against our local list snapshot and return a Markdown report with false-positive hints`:

```sh
node --test tests/*.test.mjs
```

Uninstall with `dsh plugin --profile web remove dsh-sanctions`.

## Core Capabilities

- **Deterministic Normalization (`name-screen-1`)**: Applies Unicode NFKC, lowercasing, diacritic stripping and special Latin mappings, dotted/slashed abbreviation collapse, apostrophe removal, punctuation normalization, and trailing English/Chinese corporate suffix stripping.
- **5-Tier Match Priority**: Evaluates `exact` > `normalized` > `alias` > `token` (query token subset of entry) > `fuzzy` (opt-in via `options.fuzzy: true`) and returns the best candidate per query.
- **9 False-Positive Review Hints (`hints`)**: Surfaces `single-char`, `common-word`, `country-mismatch`, `entry-country-missing`, `country-unchecked`, `same-name-different-country`, `same-name-different-program`, `multiple-candidates`, and `near-threshold`.
- **Data Minimization & Audit Trail**: Emits list metadata, algorithm version, and query counts without echoing unmatched list entries; runs strictly in memory with no disk writes, network calls, or LLM calls.

## How It Works

When `sanctions_screen` is invoked, it validates input schemas and size limits (returning `{ ok: false, error }` without throwing to the host), normalizes list entries, aliases, and queries under `name-screen-1`, scores matches by priority, attaches review `hints` and `audit` metadata, and formats output as `markdown` (default) or `json`.

## Commands, Tools & UI

This is a host-only tool plugin with no slash commands, CLI, web routes, or client UI slots. It registers 1 read-only tool:

| Tool | Risk Level | Description |
|---|---|---|
| `sanctions_screen` | R0 read-only | Runs offline deterministic name pre-screening over a user-supplied list snapshot with `hints` and `audit` |

See [docs/configuration.md](docs/configuration.md) for the input schema, normalization rules, all 9 hints, and size limits.

## Configuration

No Schemastery keys, environment variables, or disk storage paths are used. Pass `fuzzy`, `minScore`, `generatedAt`, and `format` per `sanctions_screen` call. See [docs/configuration.md](docs/configuration.md) for full details.

## Security Boundaries, Permissions & Known Limitations

- **User-Supplied Lists & Zero I/O**: Bundles no official sanctions lists and makes zero network, filesystem, or model calls; list freshness and accuracy remain the caller's responsibility. Tool arguments and outputs enter DSH session logs—use sanitized inputs as appropriate.
- **Name-Level Pre-Screening Only**: `matched: true` indicates a candidate string match, not a legal, sanctions, or compliance determination; performs no ownership/control resolution or address/DOB/ID/IMO checks.
- **False-Negative & False-Positive Limits**: Performs no cross-script transliteration (e.g., `华为` vs `Huawei`) or acronym expansion; short queries and common words can produce broad matches—always review `hints` against official source lists.

## Compatibility

| Dimension | Requirement |
|---|---|
| DeepSeek Harness | `>=0.4.0-rc.1 <0.5.0-0` |
| Node.js | `>=24.9.0 <25 || >=26.13.1` |
| Runtime Dependencies | None (zero dependencies, pure JS ESM, no build step) |
| Platform | Any environment running DSH |

## Extensions & Advanced Usage

- **Opt-In Fuzzy Screening**: Pass `options: { fuzzy: true, minScore: 0.85 }` to enable Levenshtein similarity matching; borderline hits within `0.05` of `minScore` automatically receive `near-threshold`.
- **Audit Archiving**: Since this plugin writes nothing to disk, pipe `format: "json"` results into [dsh-audit-log](https://github.com/PerryLink/dsh-audit-log) when persistent audit records are needed.

## FAQ

**Does this plugin bundle OFAC, EU, or UN sanctions lists?**  
No. Callers supply `list.entries` explicitly so screening stays offline and aligned with their own verified list versions.

**Why can a `token` match appear with a `score` below `minScore`?**  
`minScore` applies only to `fuzzy` matching; `exact`, `normalized`, `alias`, and `token` are deterministic matchers.

**How does `fuzzy: true` scale on large lists?**  
Levenshtein comparison scales quadratically with list size × query count; pre-filter or batch large datasets when enabling fuzzy mode.

## Ecosystem & Interoperability

- Registers only `sanctions_screen` with no provided services or global side effects. Pairs with [dsh-audit-log](https://github.com/PerryLink/dsh-audit-log), [dsh-legal-intake](https://github.com/PerryLink/dsh-legal-intake), and [dsh-export-ctl-check](https://github.com/PerryLink/dsh-export-ctl-check).
- See [docs/family.md](docs/family.md) for the full 99-plugin PerryLink DSH catalog.

## Development & License

```sh
node --test tests/*.test.mjs
```

Licensed under [Apache License 2.0](LICENSE). Community plugin, not affiliated with DeepSeek.

<!-- automd:footer -->
<!-- /automd:footer -->
