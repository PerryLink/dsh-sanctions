# Changelog

## [Unreleased]

## 0.1.5 - 2026-12-27

- Compatibility: support DeepSeek Harness `0.4.0-rc.1` and Node `>=24.9.0 <25 || >=26.13.1`.

## 0.1.4 — 2026-12-24

- Compatibility: align with DeepSeek Harness 0.4.0-alpha.1 (`dsh-v0.4.0-alpha.1`); refresh devDependencies/toolchain pins, append-only peer/engines clauses, and the five-language README verification stamps.

## 0.1.3 — 2026-12-23

- Maintenance release: sync the latest repository state, metadata and documentation.

## 0.1.2 — 2026-12-21

- Maintenance release: sync the latest repository state, metadata and documentation.

## 0.1.1 — 2026-12-18

- Compatibility: declare DeepSeek Harness `0.3.0-rc.4` support in `engines.dsh` (append `>=0.3.0-0 <0.4.0-0`; existing clause kept), add the README verification stamp (`dsh-v0.3.0-rc.4` / 2026-12-18), and refresh the running-verification note for the 2026-12-18 rerun (27/27 tests).
- Add this changelog to the package; no runtime or matching behavior change.
- 2026-12-19: first npm publication of `dsh-sanctions@0.1.1` (manual npm token, **no provenance**); add `README-en.md`, an explicit security/permissions/telemetry section, npm/tarball install notes and temporary-profile smoke evidence. Runtime and matching behavior are unchanged.

## 0.1.0 — 2026-12-14

- Initial MVP: host-only `sanctions_screen` tool for user-supplied sanctions/restricted-list name screening (offline normalization, candidate matches, false-positive hints, list audit metadata); zero runtime dependencies.
