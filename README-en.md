# dsh-sanctions

Sanctions/restricted-list **name pre-screening** plugin for DeepSeek Harness. Minimal-core MVP version **0.1.1** · Apache-2.0 · host-only · pure ESM JavaScript, no build step, **zero runtime dependencies**.

> **Community plugin — not affiliated with DeepSeek.** DeepSeek and DeepSeek Harness are names of their respective owners.
>
> **Name-screening pre-check only.** This plugin does **not** constitute a legal, sanctions, export-control or any other compliance conclusion. It does not replace the judgment of authorities, lawyers or compliance staff, and it does not represent that any entity is or is not on any official list.
>
> **List data must be provided by the user.** The plugin does **not** fetch lists from the network and includes **no** official list. The names, versions, sources, entries and alias completeness of the list are the user's responsibility; verify the latest effective official version yourself.
>
> **`matched: true` only means a name-level candidate match**, not "sanctioned". Review it together with `hints` and the official list text.
>
> **Status (2026-12-19):** `npm test` **27/27 pass**; **no CLI** (no `bin/`, only the `sanctions_screen` tool); temporary-profile install/uninstall smoke succeeded, but activation/invocation inside a running DSH profile is **unverified**; no icon/locale metadata.

- Chinese README: [README.md](README.md)
- npm: [`dsh-sanctions@0.1.1`](https://www.npmjs.com/package/dsh-sanctions) — first published 2026-12-19 with a manual npm token (**no provenance / OIDC attestation**)
- GitHub: <https://github.com/PerryLink/dsh-sanctions>
- Verified against DeepSeek Harness `0.3.0-rc.4` (2026-12-18); see [Verification](#verification)

## Scope

Uses a **user-provided** list snapshot to perform offline, deterministic, normalized name matching for a batch of query names, returning candidate matches, false-positive review hints and list-audit metadata.

**Does:**

- Name normalization (NFKC, lowercase, diacritics removal, punctuation/whitespace removal, common company-suffix stripping).
- Normalized exact, alias, full-token containment (query is a subset of entry), and optional simple Levenshtein (off by default).
- One finding per query, including unmatched queries, with false-positive review hints.
- List-audit fields (name/version/source/entry count/query count/generated time/algorithm version/options) and a Markdown report (default) or JSON output.

**Does not:**

- Use the network, fetch, embed, verify or update any list; does not verify an official source or timeliness; `list.source` is echoed only.
- Resolve entities (ownership/control), or check addresses, dates of birth, IDs, IMO numbers, etc.
- Assess items, end use, transactions, licences, or whether sanctions are violated.
- Conclude "matched = sanctioned" or "no match = compliant".
- Write to disk, logs or `DSH_HOME` (currently no persistence at all).

## Install

```sh
# npm channel (0.1.1)
dsh plugin --profile web add dsh-sanctions

# local tarball channel
npm pack
dsh plugin --profile web add ./dsh-sanctions-0.1.1.tgz
```

The bundle declares `dsh.bundle.patch: ./cordis.patch.yml`; the patch inserts one host row `id/name: dsh-sanctions` with no configuration. No client/UI entry and no icon/locale metadata (fallback to package name/description/default icon; appearance unverified). No `Config` schema; `apply(ctx)` registers `sanctions_screen` and nothing else.

2026-12-19: temporary-profile install/uninstall smoke (`dsh plugin --profile smoke add ./dsh-sanctions-0.1.1.tgz`) and `dsh --profile smoke --dump-config` composition on DSH `0.3.0-rc.4` succeeded.

## Tool `sanctions_screen`

| Field | Type | Required | Description |
|---|---|---|---|
| `list` | object | yes | User-supplied list `{name?, version, source?, entries}`; `entries` must be non-empty. |
| `queries` | array | yes | Non-empty query list, each `{id?, name, country?, entityType?}`. |
| `options` | object | no | `{fuzzy?: false, minScore?: 0.85, generatedAt?: ISO8601}`. |
| `format` | `markdown` \| `json` | no | Default `markdown`; `json` returns structured JSON without `markdown`. |

Input shape:

```json
{
  "list": {
    "name": "optional, e.g. user-created list",
    "version": "required, e.g. 2026-12-01",
    "source": "optional URL/file note (echoed for audit only, never fetched)",
    "entries": [
      { "id": "optional", "name": "required", "aliases": ["optional"], "country": "optional", "program": "optional" }
    ]
  },
  "queries": [
    { "id": "optional", "name": "required", "country": "optional", "entityType": "optional" }
  ],
  "options": { "fuzzy": false, "minScore": 0.85, "generatedAt": "optional, for tests/reproducibility" }
}
```

Success returns `{ok:true, findings, summary:{queries, matched, noMatch}, list:{name, version, entryCount}, audit:{name, version, source, entryCount, queryCount, generatedAt, algorithmVersion, options:{fuzzy, minScore}}, format, markdown?}`. Each finding has `queryId`, `queryName`, `matched`, `matchType`, `score`, and when matched `matchedEntryId`, `matchedName`, optional `matchedAlias`, `country`, `program`, plus `queryCountry`, `queryEntityType` and `hints`. Unmatched findings omit the entry fields. `matched`/`summary.matched` count only queries with a name-level candidate match, not sanctioned hits. Validation failures return `{ok:false, error}` and never throw to the host; missing IDs default to `e1, e2...` / `q1, q2...` and explicit IDs must be unique.

## Normalization (`name-screen-1`)

Applied deterministically to entry primary names, aliases and query names, independent of locale: Unicode NFKC → lowercase → strip diacritics (NFD combining marks plus mappings such as `ß→ss`, `æ→ae`, `œ→oe`, `ø→o`, `ł→l`, `đ→d`, `ð→d`, `þ→th`, `ı→i`, `ħ→h`, `ŋ→n`, `ŧ→t`, `ĸ→k`) → merge dotted/slashed abbreviations (`S.A.→sa`, `L.L.C.→llc`, `S.p.A.→spa`, `A/S→as`, `S/A→sa`) → drop apostrophes → replace everything except Unicode letters/digits with spaces and collapse whitespace → repeatedly strip trailing company suffixes.

English tokens stripped from the end (keeping at least one token): `ltd`, `limited`, `llc`, `llp`, `lp`, `lllp`, `inc`, `incorporated`, `corp`, `corporation`, `co`, `company`, `plc`, `gmbh`, `ag`, `sa`, `sas`, `sarl`, `bv`, `nv`, `pty`, `pte`, `jsc`, `ojsc`, `cjsc`, `pjsc`, `ooo`, `oao`, `zao`, `pao`, `spa`, `srl`, `kk`, `kg`, `ab`, `as`, `asa`, `oy`, `aps`, `sro`, `doo`, `kft`, `zrt`, `sdn`, `bhd`, `tbk`, `group`, `holdings`, `holding`. Chinese suffixes stripped from the end of the last token (longest first; a standalone `公司` token is dropped): `股份有限公司`, `有限责任公司`, `集团有限公司`, `控股有限公司`, `有限公司`, `集团公司`, `控股集团`, `集团`, `公司`, `股份`, `控股`. A name consisting only of suffixes keeps its original tokens.

**Not done:** cross-script transliteration (`Газпром` ≠ `Gazprom`, `华为` ≠ `Huawei`), abbreviation expansion (`IBM` ≠ `International Business Machines`), `&`→`and`, stemming/plural normalization, or `The` prefix stripping. Examples: `ＡＣＭＥ ＴＲＡＤＩＮＧ Ｃｏ．， Ｌｔｄ．`→`acme trading`; `Société Générale S.A.`→`societe generale`; `Ørsted A/S`→`orsted`; `华为技术有限公司`→`华为技术`; `Acme Group Holdings`→`acme`.

## Matching and priority

Each query is compared with every list entry's primary name and aliases. The best per entry and then the best globally are taken; **one finding per query** (multiple entries are noted in `multiple-candidates`). Priority: `exact` > `normalized` > `alias` > `token` > `fuzzy`.

| matchType | condition | score |
|---|---|---|
| `exact` | trimmed raw query equals the raw entry **primary name** exactly (case-sensitive) | `1` |
| `normalized` | normalized query equals normalized primary name | `1` |
| `alias` | raw or normalized query equals an alias (`matchedAlias` set) | `1` |
| `token` | deduplicated query tokens are a **subset** of the entry name's/alias's deduplicated tokens | `\|Q\| / \|E\|` (rounded to 4 decimals) |
| `fuzzy` | only with `options.fuzzy === true`: normalized Levenshtein similarity `1 - distance / max(code-point length)` ≥ `minScore` (default `0.85`), primary name or alias | similarity (4 decimals) |

`minScore` applies to `fuzzy` only. `token` is one-directional (`Acme` ⊆ `Acme Trading`; `Acme Trading International` ⊄ `Acme Trading`). `fuzzy` uses dependency-free simple Levenshtein; no Jaro-Winkler, metaphone, transliteration or phonetic matching. Tie order: match-type priority → higher score → earlier list order → primary name before aliases → alias order.

## Hints

`hints` is a fixed-order array of `{code, message}`; hints only flag risk, never block or change a match, and are not compliance judgments. Without a match only `single-char` / `common-word` can appear.

| code | trigger |
|---|---|
| `single-char` | normalized query has one character |
| `common-word` | normalized query is a common generic word, or all its tokens are common words/company suffixes (e.g. `Ltd`, `Group Holdings`, `有限公司`); the built-in list is `COMMON_WORDS` in `lib/sanctions.mjs` |
| `country-mismatch` | query provides `country` and it differs from the matched entry's `country` (simple label normalization; no country alias/code mapping) |
| `entry-country-missing` | query provides `country` but the matched entry has none |
| `country-unchecked` | query omits `country`, so same-name/different-country is not excluded |
| `same-name-different-country` | another entry in the list shares the normalized name or an alias with a different `country` |
| `same-name-different-program` | same, with a different `program` (entries without `program` are skipped) |
| `multiple-candidates` | the query matches multiple entries; lists the first five names/ids and known country/program and notes the best candidate was chosen |
| `near-threshold` | `fuzzy` match with `score - minScore ≤ 0.05` |

## List audit and data minimization

`audit` carries `name`, `version`, `source` (when given), `entryCount`, `queryCount`, `generatedAt`, `algorithmVersion: "name-screen-1"` and `options: {fuzzy, minScore}`. `generatedAt` is UTC ISO 8601: current time by default, or injected via `options.generatedAt` / library `screenSanctions(input, { now })` for tests/reproducibility. **Caller-supplied `generatedAt` is not trustworthy time evidence.** `list` output is `{name, version, entryCount}` (`name` defaults to `unnamed`).

The tool writes nothing to disk, logs nothing and uses no network: it does not write `DSH_HOME` or anywhere else. Only query `id/name/country/entityType`, matched entry names/aliases/country/program and list metadata are echoed; names and aliases of unmatched entries are not echoed. No data masking or access control is performed: query names may themselves be personal or commercially sensitive, so use in a controlled environment and decide storage yourself. Audit information is metadata for this run only; it does **not** verify list version authenticity, source or timeliness, and is not regulatory evidence.

## Input validation and limits

Failures return `{ok:false, error}` and never reach the host as exceptions. Examples: `list is required and must be an object`, `list.version is required`, `list.version must be a non-empty string`, `list.entries is required and must be a non-empty array`, `list.entries[0].name must be a string`, `... must contain at least one letter or digit`, `queries is required and must be a non-empty array`, `queries[0].name must be a string`, `options.fuzzy must be a boolean`, `options.minScore must be a number between 0 and 1`, `options.generatedAt must be a valid ISO 8601 date string`, duplicate id errors. Optional fields set to `null` count as absent; non-string/empty-string values are errors; a normalized `name` must contain at least one letter or digit.

Scale limits (exceeding returns an error): entries ≤ `20000`, queries ≤ `2000`, aliases per entry ≤ `50`; names/aliases/query names ≤ `300` characters; `country`/`program`/`entityType` ≤ `200`; `id`/`version`/`list.name` ≤ `200`; `source` ≤ `2000`; `generatedAt` ≤ `100`. Input objects are not mutated; the same input and injected time produce byte-identical output (finding order follows query order).

## Security, permissions and telemetry

- **Capability surface:** host-only bundle with one model-visible tool. No client/UI entry, no CLI, no background/child process, no config, no storage and no services.
- **Files / network / model:** no filesystem, network or model access; no Node built-in imports; only in-memory string processing. `generatedAt` defaults to the current time (injectable via `options.generatedAt`).
- **Telemetry:** none; nothing is sent to PerryLink or any third party; no analytics or crash reporting.
- **Permissions:** no host permission service or capability requested; tool invocation is governed by the host's tool policy/approval layer. No access control or masking built in.
- **Data / privacy:** tool arguments and results (including list and query names) enter the DSH session record persisted by the host. Use de-identified or synthetic names where possible; the plugin does not redact or encrypt.
- **Not official / not certified:** community plugin, **not** a DeepSeek official plugin, not reviewed, certified or audited by DeepSeek, and not an official listing. Not a compliance product or legal advice.
- **Supply chain:** Apache-2.0, zero runtime dependencies, no build step, no install scripts. First npm publication (`0.1.1`) made manually with an npm token, **no provenance**.

## Known limits and risks

- **False negatives:** cross-script transliteration, incomplete aliases/former names/abbreviations, spelling variants/OCR errors/homophones beyond `minScore`, renamed/merged/split entities, name-order/middle-name variations, initialisms, wording differences (`Trading` vs `Trade`), no identifier (address, DOB, ID, IMO, LEI) matching.
- **False positives:** same name in different countries/programs/entities, duplicate names in the list, common words, single characters, generic industry words, different entities colliding after suffix/diacritic/punctuation removal or abbreviation merging (e.g. `Acme Group` and `Acme`), broad `token` subset matches for short queries, fuzzy near-threshold matches.
- **List quality is the user's responsibility:** no embedded list, no network, no official source/version verification; accuracy and scope of `country`/`program` depend on user data.
- **Not a compliance decision:** no ownership/control, item, end-use, transaction, licence, regional or industry analysis; no "match/no-match = sanction/compliance" conclusion.
- **Performance:** synchronous, no cache, no benchmark; `fuzzy=true` is quadratic for large lists × many queries (simple Levenshtein); pre-filter or batch externally for large data.
- **Runtime verification:** 2026-12-18 `node --test` 27/27 on Node `v24.22.3`; `^22.19.0` not executed. `engines.dsh: >=0.2.1-0 <0.4.0-0 || >=0.3.0-0 <0.4.0-0` was semver-probed to accept `0.3.0-rc.4` and reject `0.4.0-0`. Not installed/activated in a running DSH profile; no icon/locale metadata.

## Tests

```sh
cd plugins/dsh-sanctions
node --test tests/*.test.mjs   # or npm test
```

Coverage (`node --test`, no third-party dependencies): normalization; `exact`/`normalized`/`alias`/`token`/`fuzzy` and priority; unmatched results and country hints; same-name different country/program; multiple candidates; common-word/single-char hints; validation and scale limits; deterministic time, input immutability, data minimization; output schema/DSH subset; Markdown/JSON rendering; Cordis registration/cleanup; manifest/patch/README coherence.

2026-12-19: npm first publication of `0.1.1`; temporary-profile install/uninstall smoke and `dsh --profile smoke --dump-config` composition on DSH `0.3.0-rc.4` succeeded.

**Unverified:** running DSH profile activation/invocation, Plugin Manager display, real list data/policy outcomes, performance benchmarks, other DSH versions and 0.3.0 final.

## License

Apache-2.0, see [LICENSE](LICENSE). Community plugin, not affiliated with DeepSeek.
