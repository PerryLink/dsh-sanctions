import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ALGORITHM_VERSION,
  COMMON_WORDS,
  CN_COMPANY_SUFFIXES,
  DEFAULT_LIST_NAME,
  DEFAULT_MIN_SCORE,
  EN_COMPANY_SUFFIXES,
  HINT_CODES,
  LIMITS,
  MATCH_TYPES,
  isKnownHintCode,
  levenshtein,
  nameTokens,
  normalizeName,
  renderMarkdown,
  screenSanctions,
  similarity,
} from '../lib/sanctions.mjs'

const NOW = '2026-12-14T00:00:00Z'

// Fictional companies only; any resemblance to real entities is unintended.
const LIST = {
  name: '自建测试清单（非官方示例）',
  version: '2026-12-01',
  source: 'https://example.invalid/list.json',
  entries: [
    { id: 'e1', name: 'Acme Trading Ltd', aliases: ['Acme Global International'], country: 'Iran', program: 'SDN' },
    { id: 'e2', name: 'Northwind Logistics Co., Ltd.', aliases: ['NW Logistics'], country: 'Syldavia', program: 'EU' },
    { id: 'e3', name: 'Contoso Holdings Group', country: 'Iran', program: 'SDN' },
    { id: 'e4', name: 'Contoso Holdings Group', country: 'Ruritania', program: 'Other' },
    { id: 'e5', name: 'Fabrikam Industries', program: 'SDN' },
  ],
}

function screen(input, context = { now: NOW }) {
  return screenSanctions(input, context)
}

function codes(finding) {
  return finding.hints.map((hint) => hint.code)
}

test('normalizes names deterministically (NFKC, case, diacritics, punctuation, company suffixes)', () => {
  assert.equal(normalizeName('ＡＣＭＥ ＴＲＡＤＩＮＧ Ｃｏ．， Ｌｔｄ．'), 'acme trading')
  assert.equal(normalizeName('ACME TRADING CO., LTD.'), 'acme trading')
  assert.equal(normalizeName('Acme Trading Co., Ltd.'), 'acme trading')
  assert.equal(normalizeName('  Acme   Trading   Ltd  '), 'acme trading')
  assert.equal(normalizeName('Société Générale S.A.'), 'societe generale')
  assert.equal(normalizeName('Ørsted A/S'), 'orsted')
  assert.equal(normalizeName('Straße GmbH'), 'strasse')
  assert.equal(normalizeName("L'Oréal S.A."), 'loreal')
  assert.equal(normalizeName('O\'Brien Ltd'), 'obrien')
  assert.equal(normalizeName('S.p.A.'), 'spa')
  assert.equal(normalizeName('Acme Group Holdings'), 'acme')
  assert.equal(normalizeName('华为技术有限公司'), '华为技术')
  assert.equal(normalizeName('中国石油天然气股份有限公司'), '中国石油天然气')
  assert.equal(normalizeName('华为集团'), '华为')
  assert.equal(normalizeName('华为（中国）有限公司'), '华为 中国')
  assert.equal(normalizeName('Acme 公司'), 'acme')
  // A name made only of suffixes is kept rather than normalized to empty.
  assert.equal(normalizeName('Ltd'), 'ltd')
  assert.equal(normalizeName('有限公司'), '有限公司')
  assert.equal(normalizeName('Co Ltd'), 'co ltd')
  assert.equal(normalizeName('Group Holdings'), 'group holdings')
  assert.equal(normalizeName('!!!'), '')
  assert.equal(normalizeName(123), '')
  assert.deepEqual(nameTokens('Acme Trading  Ltd'), ['acme', 'trading'])
  for (const suffix of ['ltd', 'llc', 'inc', 'corp', 'co', 'limited', 'gmbh', 'group', 'holdings']) {
    assert.ok(EN_COMPANY_SUFFIXES.includes(suffix), `missing EN suffix ${suffix}`)
  }
  for (const suffix of ['公司', '有限公司', '股份', '集团']) {
    assert.ok(CN_COMPANY_SUFFIXES.includes(suffix), `missing CN suffix ${suffix}`)
  }
})

test('Levenshtein distance and similarity are Unicode code-point based', () => {
  assert.equal(levenshtein('kitten', 'sitting'), 3)
  assert.equal(levenshtein('abc', ''), 3)
  assert.equal(levenshtein('', ''), 0)
  assert.equal(levenshtein('华为', '华伟'), 1)
  assert.equal(levenshtein('a', 'a'), 0)
  assert.equal(similarity('abcd', 'abce'), 0.75)
  assert.ok(Math.abs(similarity('acme internation', 'acme international') - 16 / 18) < 1e-12)
  assert.equal(similarity('', ''), 1)
})

test('reports exact matches with structured finding, summary and list audit metadata', () => {
  const result = screen({
    list: LIST,
    queries: [{ id: 'q-exact', name: 'Acme Trading Ltd', country: 'Iran', entityType: 'company' }],
  })
  assert.equal(result.ok, true)
  const { findings, summary, list, audit } = result
  assert.equal(findings.length, 1)
  const finding = findings[0]
  assert.equal(finding.queryId, 'q-exact')
  assert.equal(finding.queryName, 'Acme Trading Ltd')
  assert.equal(finding.matched, true)
  assert.equal(finding.matchType, 'exact')
  assert.equal(finding.score, 1)
  assert.equal(finding.matchedEntryId, 'e1')
  assert.equal(finding.matchedName, 'Acme Trading Ltd')
  assert.equal('matchedAlias' in finding, false)
  assert.equal(finding.country, 'Iran')
  assert.equal(finding.program, 'SDN')
  assert.equal(finding.queryCountry, 'Iran')
  assert.equal(finding.queryEntityType, 'company')
  assert.deepEqual(finding.hints, [])
  assert.deepEqual(summary, { queries: 1, matched: 1, noMatch: 0 })
  assert.deepEqual(list, { name: LIST.name, version: '2026-12-01', entryCount: 5 })
  assert.equal(audit.name, LIST.name)
  assert.equal(audit.version, '2026-12-01')
  assert.equal(audit.source, LIST.source)
  assert.equal(audit.entryCount, 5)
  assert.equal(audit.queryCount, 1)
  assert.equal(audit.generatedAt, '2026-12-14T00:00:00.000Z')
  assert.equal(audit.algorithmVersion, ALGORITHM_VERSION)
  assert.deepEqual(audit.options, { fuzzy: false, minScore: DEFAULT_MIN_SCORE })
})

test('reports normalized matches across case, punctuation, diacritics and legal suffixes', () => {
  const list = {
    name: '归一化测试',
    version: '1',
    entries: [
      { id: 'n1', name: 'Acme Trading Ltd', country: 'Iran' },
      { id: 'n2', name: 'Société Générale S.A.', country: 'Syldavia' },
    ],
  }
  const result = screen({
    list,
    queries: [
      { id: 'q1', name: 'ACME TRADING CO., LTD.', country: 'Iran' },
      { id: 'q2', name: 'SOCIETE GENERALE', country: 'Syldavia' },
    ],
  })
  assert.equal(result.findings[0].matchType, 'normalized')
  assert.equal(result.findings[0].score, 1)
  assert.equal(result.findings[0].matchedName, 'Acme Trading Ltd')
  assert.equal(result.findings[0].matchedEntryId, 'n1')
  assert.deepEqual(result.findings[0].hints, [])
  assert.equal(result.findings[1].matchType, 'normalized')
  assert.equal(result.findings[1].matchedEntryId, 'n2')
  assert.equal(result.findings[1].matchedName, 'Société Générale S.A.')
})

test('reports alias matches (raw and normalized) and sets matchedAlias', () => {
  const result = screen({
    list: LIST,
    queries: [
      { id: 'q-raw', name: 'NW Logistics', country: 'Syldavia' },
      { id: 'q-norm', name: 'NW LOGISTICS', country: 'Syldavia' },
    ],
  })
  for (const finding of result.findings) {
    assert.equal(finding.matched, true)
    assert.equal(finding.matchType, 'alias')
    assert.equal(finding.score, 1)
    assert.equal(finding.matchedEntryId, 'e2')
    assert.equal(finding.matchedName, 'Northwind Logistics Co., Ltd.')
    assert.equal(finding.matchedAlias, 'NW Logistics')
    assert.deepEqual(finding.hints, [])
  }
  // Raw match against the alias and normalized match against the alias are both
  // reported as `alias`; a raw primary-name match is `exact` (covered above).
  assert.equal(result.findings[0].queryName, 'NW Logistics')
  assert.equal(result.findings[1].queryName, 'NW LOGISTICS')
})

test('reports token matches when query is a subset of entry tokens (name and alias)', () => {
  const result = screen({
    list: LIST,
    queries: [
      { id: 'q-token-name', name: 'Acme', country: 'Iran' },
      { id: 'q-token-alias', name: 'Acme Global', country: 'Iran' },
      { id: 'q-superset', name: 'Acme Trading International', country: 'Iran' },
    ],
  })
  const byName = result.findings[0]
  assert.equal(byName.matched, true)
  assert.equal(byName.matchType, 'token')
  assert.equal(byName.score, 0.5)
  assert.equal(byName.matchedEntryId, 'e1')
  assert.equal(byName.matchedName, 'Acme Trading Ltd')
  assert.equal('matchedAlias' in byName, false)
  assert.deepEqual(byName.hints, [])

  const byAlias = result.findings[1]
  assert.equal(byAlias.matched, true)
  assert.equal(byAlias.matchType, 'token')
  assert.equal(byAlias.score, 0.6667)
  assert.equal(byAlias.matchedEntryId, 'e1')
  assert.equal(byAlias.matchedAlias, 'Acme Global International')
  assert.deepEqual(byAlias.hints, [])

  // Token containment is directional: query ⊄ entry (query is longer) is not a token match.
  const superset = result.findings[2]
  assert.equal(superset.matched, false)
  assert.equal(superset.matchType, 'none')
  assert.equal(superset.score, 0)
})

test('token matching is token-order insensitive and keeps score/type deterministic', () => {
  const list = { name: '顺序测试', version: '1', entries: [{ id: 't1', name: 'Acme Trading Ltd', country: 'Iran' }] }
  const result = screen({
    list,
    queries: [
      { id: 'q-reordered', name: 'Trading Acme', country: 'Iran' },
      { id: 'q-token', name: 'Acme', country: 'Iran' },
      { id: 'q-common-token', name: 'Trading', country: 'Iran' },
    ],
  })
  assert.equal(result.findings[0].matchType, 'token')
  assert.equal(result.findings[0].score, 1)
  assert.equal(result.findings[1].matchType, 'token')
  assert.equal(result.findings[1].score, 0.5)
  assert.equal(result.findings[2].matchType, 'token')
  assert.equal(result.findings[2].score, 0.5)
  assert.ok(codes(result.findings[2]).includes(HINT_CODES.COMMON_WORD))
})

test('returns unmatched findings with summary counts and no matched fields', () => {
  const result = screen({
    list: LIST,
    queries: [
      { id: 'q1', name: 'Zephyr Quantum Widgets' },
      { id: 'q2', name: 'Acme Trading Ltd', country: 'Iran' },
    ],
  })
  assert.equal(result.ok, true)
  const [unmatched, matched] = result.findings
  assert.equal(unmatched.matched, false)
  assert.equal(unmatched.matchType, 'none')
  assert.equal(unmatched.score, 0)
  assert.equal(unmatched.queryId, 'q1')
  assert.equal(unmatched.queryName, 'Zephyr Quantum Widgets')
  for (const key of ['matchedEntryId', 'matchedName', 'matchedAlias', 'country', 'program']) {
    assert.equal(key in unmatched, false, `unmatched finding must not include ${key}`)
  }
  assert.deepEqual(unmatched.hints, [])
  assert.equal(matched.matched, true)
  assert.deepEqual(result.summary, { queries: 2, matched: 1, noMatch: 1 })
})

test('fuzzy is off by default; enabling it reports Levenshtein candidates, aliases and near-threshold hints', () => {
  const fuzzyList = {
    name: 'fuzzy 测试清单',
    version: '2026-12-01',
    entries: [
      { id: 'f1', name: 'Acme International Ltd', country: 'Iran', program: 'SDN' },
      { id: 'f2', name: 'Helios Technologies Co., Ltd.', aliases: ['Helios'], country: 'Syldavia', program: 'EU' },
    ],
  }
  const queries = [
    { id: 'q-close', name: 'Acme Internation', country: 'Iran' },
    { id: 'q-typo', name: 'Acme Internatio', country: 'Iran' },
    { id: 'q-alias', name: 'Helioss', country: 'Syldavia' },
    { id: 'q-near', name: 'Acme Tradng', country: 'Iran' },
  ]

  const off = screen({ list: fuzzyList, queries })
  for (const finding of off.findings) {
    assert.equal(finding.matched, false, `${finding.queryId} must not fuzzy-match by default`)
    assert.equal(finding.matchType, 'none')
  }

  const on = screen({ list: fuzzyList, queries, options: { fuzzy: true } })
  assert.equal(on.audit.options.fuzzy, true)
  assert.equal(on.audit.options.minScore, 0.85)

  const close = on.findings[0]
  assert.equal(close.matched, true)
  assert.equal(close.matchType, 'fuzzy')
  assert.equal(close.score, 0.8889)
  assert.equal(close.matchedEntryId, 'f1')
  assert.equal(close.matchedName, 'Acme International Ltd')
  assert.deepEqual(codes(close), [HINT_CODES.NEAR_THRESHOLD])
  assert.match(close.hints[0].message, /0\.8889/)
  assert.match(close.hints[0].message, /minScore=0\.85/)

  // Similarity 0.8333 is below the default 0.85 threshold.
  assert.equal(on.findings[1].matched, false)

  // Fuzzy match against an alias: 1 - 1/7 = 0.8571, also near the threshold.
  const viaAlias = on.findings[2]
  assert.equal(viaAlias.matched, true)
  assert.equal(viaAlias.matchType, 'fuzzy')
  assert.equal(viaAlias.score, 0.8571)
  assert.equal(viaAlias.matchedEntryId, 'f2')
  assert.equal(viaAlias.matchedName, 'Helios Technologies Co., Ltd.')
  assert.equal(viaAlias.matchedAlias, 'Helios')
  assert.deepEqual(codes(viaAlias), [HINT_CODES.NEAR_THRESHOLD])

  // Not every fuzzy match is near the threshold: "Acme Tradng" vs main-name Acme Trading Ltd.
  const mainList = { name: 'fuzzy 主清单', version: '1', entries: [{ id: 'm1', name: 'Acme Trading Ltd', country: 'Iran' }] }
  const typo = screen({
    list: mainList,
    queries: [{ id: 'q-near', name: 'Acme Tradng', country: 'Iran' }],
    options: { fuzzy: true },
  }).findings[0]
  assert.equal(typo.matched, true)
  assert.equal(typo.matchType, 'fuzzy')
  assert.equal(typo.score, 0.9167)
  assert.deepEqual(typo.hints, [])

  // Deterministic matches keep priority over fuzzy: token (0.5) wins over fuzzy.
  const priority = screen({
    list: mainList,
    queries: [{ id: 'q-token', name: 'Acme', country: 'Iran' }],
    options: { fuzzy: true },
  }).findings[0]
  assert.equal(priority.matchType, 'token')
  assert.equal(priority.score, 0.5)
})

test('minScore bounds fuzzy matches and near-threshold hints', () => {
  const fuzzyList = {
    name: 'fuzzy 阈值清单',
    version: '1',
    entries: [{ id: 'f1', name: 'Acme International Ltd', country: 'Iran', program: 'SDN' }],
  }
  const query = { id: 'q1', name: 'Acme Internation', country: 'Iran' } // 0.8889
  const lower = screen({ list: fuzzyList, queries: [query], options: { fuzzy: true, minScore: 0.9 } })
  assert.equal(lower.findings[0].matched, false)
  assert.equal(lower.audit.options.minScore, 0.9)

  const loose = screen({
    list: fuzzyList,
    queries: [{ id: 'q2', name: 'Acme Internatio', country: 'Iran' }], // 0.8333
    options: { fuzzy: true, minScore: 0.8 },
  })
  const finding = loose.findings[0]
  assert.equal(finding.matched, true)
  assert.equal(finding.matchType, 'fuzzy')
  assert.equal(finding.score, 0.8333)
  assert.deepEqual(codes(finding), [HINT_CODES.NEAR_THRESHOLD])
  assert.match(finding.hints[0].message, /minScore=0\.8/)
})

test('country false-positive hints: mismatch, missing entry country, and unchecked query country', () => {
  const mismatch = screen({
    list: LIST,
    queries: [{ id: 'q1', name: 'Northwind Logistics', country: 'United Arab Emirates' }],
  }).findings[0]
  assert.equal(mismatch.matched, true)
  assert.equal(mismatch.matchType, 'normalized')
  assert.equal(mismatch.country, 'Syldavia')
  assert.equal(mismatch.queryCountry, 'United Arab Emirates')
  assert.deepEqual(codes(mismatch), [HINT_CODES.COUNTRY_MISMATCH])
  assert.match(mismatch.hints[0].message, /United Arab Emirates/)
  assert.match(mismatch.hints[0].message, /Syldavia/)

  const unchecked = screen({
    list: LIST,
    queries: [{ id: 'q2', name: 'Acme Trading Ltd' }],
  }).findings[0]
  assert.equal(unchecked.matched, true)
  assert.deepEqual(codes(unchecked), [HINT_CODES.COUNTRY_UNCHECKED])
  assert.equal(unchecked.country, 'Iran') // matched entry country is still echoed
  assert.equal('queryCountry' in unchecked, false)

  const entryMissing = screen({
    list: LIST,
    queries: [{ id: 'q3', name: 'Fabrikam Industries', country: 'Iran' }],
  }).findings[0]
  assert.equal(entryMissing.matched, true)
  assert.equal(entryMissing.matchedEntryId, 'e5')
  assert.deepEqual(codes(entryMissing), [HINT_CODES.ENTRY_COUNTRY_MISSING])

  const equal = screen({
    list: LIST,
    queries: [{ id: 'q4', name: 'Fabrikam Industries' }],
  }).findings[0]
  assert.deepEqual(codes(equal), [HINT_CODES.COUNTRY_UNCHECKED])
})

test('same-name different country/program and multiple-candidate hints', () => {
  const finding = screen({
    list: LIST,
    queries: [{ id: 'q1', name: 'Contoso Holdings', country: 'Iran' }],
  }).findings[0]
  assert.equal(finding.matched, true)
  assert.equal(finding.matchedEntryId, 'e3')
  assert.equal(finding.matchType, 'normalized')
  assert.deepEqual(codes(finding), [
    HINT_CODES.SAME_NAME_DIFFERENT_COUNTRY,
    HINT_CODES.SAME_NAME_DIFFERENT_PROGRAM,
    HINT_CODES.MULTIPLE_CANDIDATES,
  ])
  assert.match(finding.hints[0].message, /Ruritania/)
  assert.match(finding.hints[1].message, /Other/)
  assert.match(finding.hints[2].message, /2 个清单条目/)
  assert.match(finding.hints[2].message, /e3/)
  assert.match(finding.hints[2].message, /e4/)
  for (const hint of finding.hints) {
    assert.ok(isKnownHintCode(hint.code))
    assert.equal(typeof hint.message, 'string')
    assert.ok(hint.message.length > 0)
  }

  const unchecked = screen({
    list: LIST,
    queries: [{ id: 'q2', name: 'Contoso' }],
  }).findings[0]
  assert.deepEqual(codes(unchecked), [
    HINT_CODES.COUNTRY_UNCHECKED,
    HINT_CODES.SAME_NAME_DIFFERENT_COUNTRY,
    HINT_CODES.SAME_NAME_DIFFERENT_PROGRAM,
    HINT_CODES.MULTIPLE_CANDIDATES,
  ])
})

test('common-word and single-character hints flag high-false-positive names', () => {
  const unmatchedCommon = screen({
    list: LIST,
    queries: [
      { id: 'q-en', name: 'Global Trading' },
      { id: 'q-zh', name: '银行' },
    ],
  })
  for (const finding of unmatchedCommon.findings) {
    assert.equal(finding.matched, false)
    assert.deepEqual(codes(finding), [HINT_CODES.COMMON_WORD])
  }
  assert.ok(COMMON_WORDS.includes('global'))
  assert.ok(COMMON_WORDS.includes('贸易'))

  const singleList = {
    name: '单字测试',
    version: '1',
    entries: [{ id: 's1', name: 'A Trading Ltd', country: 'Iran' }],
  }
  const single = screen({
    list: singleList,
    queries: [{ id: 'q1', name: 'A', country: 'Iran' }],
  }).findings[0]
  assert.equal(single.matched, true)
  assert.equal(single.matchType, 'token')
  assert.deepEqual(codes(single), [HINT_CODES.SINGLE_CHAR, HINT_CODES.COMMON_WORD])

  const unmatchedSingle = screen({
    list: singleList,
    queries: [{ id: 'q2', name: '中' }],
  }).findings[0]
  assert.equal(unmatchedSingle.matched, false)
  assert.deepEqual(codes(unmatchedSingle), [HINT_CODES.SINGLE_CHAR])

  // Suffix-only queries are generic too, even though they never match by token.
  for (const generic of ['Ltd', 'Co Ltd', 'Group Holdings', '有限公司']) {
    const finding = screen({
      list: singleList,
      queries: [{ name: generic }],
    }).findings[0]
    assert.equal(finding.matched, false, `${generic} should not token-match "A Trading Ltd"`)
    assert.ok(codes(finding).includes(HINT_CODES.COMMON_WORD), `${generic} should raise common-word`)
  }
})

test('validates malformed input and never throws', () => {
  const validList = { version: '1', entries: [{ name: 'Acme Trading Ltd', country: 'Iran' }] }
  const validQueries = [{ name: 'Acme Trading Ltd', country: 'Iran' }]
  const cases = [
    [null, /input must be an object/],
    [undefined, /input must be an object/],
    ['x', /input must be an object/],
    [[], /input must be an object/],
    [{}, /list is required/],
    [{ queries: validQueries }, /list is required/],
    [{ list: [], queries: validQueries }, /list must be an object/],
    [{ list: { entries: validList.entries }, queries: validQueries }, /list\.version is required/],
    [{ list: { version: 20261201, entries: validList.entries }, queries: validQueries }, /list\.version must be a string/],
    [{ list: { version: '   ', entries: validList.entries }, queries: validQueries }, /list\.version must be a non-empty string/],
    [{ list: { version: '1', entries: [] }, queries: validQueries }, /list\.entries must be a non-empty array/],
    [{ list: { version: '1' }, queries: validQueries }, /list\.entries is required/],
    [{ list: { version: '1', entries: 'x' }, queries: validQueries }, /list\.entries must be an array/],
    [{ list: { version: '1', entries: ['x'] }, queries: validQueries }, /list\.entries\[0\] must be an object/],
    [{ list: { version: '1', entries: [{}] }, queries: validQueries }, /list\.entries\[0\]\.name is required/],
    [{ list: { version: '1', entries: [{ name: 42 }] }, queries: validQueries }, /list\.entries\[0\]\.name must be a string/],
    [{ list: { version: '1', entries: [{ name: '  ' }] }, queries: validQueries }, /must be a non-empty string/],
    [{ list: { version: '1', entries: [{ name: '!!!' }] }, queries: validQueries }, /at least one letter or digit/],
    [{ list: { version: '1', entries: [{ name: 'Acme', aliases: 'x' }] }, queries: validQueries }, /aliases must be an array/],
    [{ list: { version: '1', entries: [{ name: 'Acme', aliases: [7] }] }, queries: validQueries }, /aliases\[0\] must be a string/],
    [{ list: { version: '1', entries: [{ name: 'Acme', aliases: ['---'] }] }, queries: validQueries }, /at least one letter or digit/],
    [{ list: { version: '1', entries: [{ id: 'x', name: 'A' }, { id: 'x', name: 'B' }] }, queries: validQueries }, /duplicates another entry id/],
    [{ list: validList }, /queries is required/],
    [{ list: validList, queries: [] }, /queries must be a non-empty array/],
    [{ list: validList, queries: 'x' }, /queries must be an array/],
    [{ list: validList, queries: [null] }, /queries\[0\] must be an object/],
    [{ list: validList, queries: [{}] }, /queries\[0\]\.name is required/],
    [{ list: validList, queries: [{ name: 7 }] }, /queries\[0\]\.name must be a string/],
    [{ list: validList, queries: [{ name: '' }] }, /queries\[0\]\.name must be a non-empty string/],
    [{ list: validList, queries: [{ name: '###' }] }, /at least one letter or digit/],
    [{ list: validList, queries: [{ id: 'q', name: 'A' }, { id: 'q', name: 'B' }] }, /duplicates another query id/],
    [{ list: validList, queries: validQueries, options: [] }, /options must be an object/],
    [{ list: validList, queries: validQueries, options: { fuzzy: 'yes' } }, /options\.fuzzy must be a boolean/],
    [{ list: validList, queries: validQueries, options: { minScore: 'high' } }, /options\.minScore must be a number between 0 and 1/],
    [{ list: validList, queries: validQueries, options: { minScore: 1.5 } }, /options\.minScore must be a number between 0 and 1/],
    [{ list: validList, queries: validQueries, options: { minScore: Number.NaN } }, /options\.minScore must be a number between 0 and 1/],
    [{ list: validList, queries: validQueries, options: { generatedAt: 'not-a-date' } }, /options\.generatedAt must be a valid ISO 8601 date string/],
    [{ list: validList, queries: validQueries, options: { generatedAt: 123 } }, /options\.generatedAt must be an ISO 8601 date string/],
    [{ list: { version: '1', entries: validList.entries, name: 12 }, queries: validQueries }, /list\.name must be a string/],
    [{ list: { version: '1', entries: validList.entries, source: false }, queries: validQueries }, /list\.source must be a string/],
  ]
  for (const [input, pattern] of cases) {
    let result
    assert.doesNotThrow(() => { result = screen(input) }, `input ${JSON.stringify(input)} must not throw`)
    assert.equal(result.ok, false, `expected error for ${JSON.stringify(input)}`)
    assert.equal(typeof result.error, 'string')
    assert.match(result.error, pattern)
    assert.equal('findings' in result, false)
    assert.equal('markdown' in result, false)
  }
})

test('enforces documented size limits', () => {
  const baseEntry = { name: 'Acme Trading Ltd' }
  const tooLongName = { name: 'a'.repeat(LIMITS.maxNameLength + 1) }
  assert.match(screen({ list: { version: '1', entries: [tooLongName] }, queries: [{ name: 'Acme' }] }).error, new RegExp(`at most ${LIMITS.maxNameLength} characters`))

  const tooManyAliases = { name: 'Acme', aliases: Array.from({ length: LIMITS.maxAliasesPerEntry + 1 }, (_, i) => `Alias ${i}`) }
  assert.match(screen({ list: { version: '1', entries: [tooManyAliases] }, queries: [{ name: 'Acme' }] }).error, new RegExp(`at most ${LIMITS.maxAliasesPerEntry} aliases`))

  const tooManyQueries = Array.from({ length: LIMITS.maxQueries + 1 }, (_, i) => ({ name: `Query ${i}` }))
  assert.match(screen({ list: { version: '1', entries: [baseEntry] }, queries: tooManyQueries }).error, new RegExp(`at most ${LIMITS.maxQueries} queries`))

  const tooManyEntries = Array.from({ length: LIMITS.maxEntries + 1 }, (_, i) => ({ name: `Entry ${i}` }))
  assert.match(screen({ list: { version: '1', entries: tooManyEntries }, queries: [{ name: 'Entry 0' }] }).error, new RegExp(`at most ${LIMITS.maxEntries} entries`))
})

test('injects generatedAt deterministically and echoes audit options', () => {
  const input = {
    list: LIST,
    queries: [
      { id: 'q1', name: 'Acme Trading Ltd', country: 'Iran' },
      { name: 'Zephyr Quantum Widgets' },
    ],
  }
  const fromString = screen(input, { now: '2026-12-14T00:00:00Z' })
  const fromDate = screen(input, { now: new Date('2026-12-14T00:00:00Z') })
  const fromEpoch = screen(input, { now: Date.parse('2026-12-14T00:00:00Z') })
  assert.equal(fromString.audit.generatedAt, '2026-12-14T00:00:00.000Z')
  assert.deepEqual(fromDate, fromString)
  assert.deepEqual(fromEpoch, fromString)
  assert.equal(fromString.findings[1].queryId, 'q2') // default query id

  // With the real clock (no injected time) only generatedAt is time-dependent.
  const firstDefault = screenSanctions(input)
  const secondDefault = screenSanctions(input)
  assert.deepEqual(firstDefault.findings, secondDefault.findings)
  assert.deepEqual(firstDefault.summary, secondDefault.summary)
  assert.deepEqual(firstDefault.audit.options, secondDefault.audit.options)
  assert.match(firstDefault.audit.generatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  assert.ok(Math.abs(Date.parse(firstDefault.audit.generatedAt) - Date.now()) < 60_000)

  const viaOptions = screen(
    { ...input, options: { generatedAt: '2026-12-14T08:00:00+08:00' } },
    { now: '1999-01-01T00:00:00Z' },
  )
  assert.equal(viaOptions.audit.generatedAt, '2026-12-14T00:00:00.000Z')
  assert.equal(viaOptions.audit.options.fuzzy, false)
  assert.equal(viaOptions.audit.options.minScore, 0.85)

  const custom = screenSanctions({
    list: { version: '1', entries: [{ name: 'Acme Trading Ltd' }] },
    queries: [{ name: 'Acme Trading Ltd' }],
    options: { fuzzy: true, minScore: 0.9 },
  })
  assert.match(custom.audit.generatedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  assert.ok(Math.abs(Date.parse(custom.audit.generatedAt) - Date.now()) < 60_000)
  assert.deepEqual(custom.audit.options, { fuzzy: true, minScore: 0.9 })
  assert.equal(custom.list.name, DEFAULT_LIST_NAME)
  assert.equal('source' in custom.audit, false)
  assert.equal(custom.findings[0].queryId, 'q1')
  assert.equal(custom.findings[0].matchedEntryId, 'e1')
})

test('does not mutate input and produces deterministic output for identical input', () => {
  const input = {
    list: LIST,
    queries: [
      { id: 'q1', name: 'Acme Trading Ltd', country: 'Iran' },
      { id: 'q2', name: 'Contoso Holdings', country: 'Iran' },
      { id: 'q3', name: 'Zephyr Quantum Widgets' },
    ],
    options: { fuzzy: true, minScore: 0.9 },
  }
  const snapshot = structuredClone(input)
  const first = screen(input)
  const second = screen(input)
  assert.deepEqual(input, snapshot)
  assert.deepEqual(first, second)
  assert.deepEqual(first.findings.map((finding) => finding.queryId), ['q1', 'q2', 'q3'])
  assert.equal(first.audit.generatedAt, '2026-12-14T00:00:00.000Z')
})

test('structured output shape: findings, summary, list and audit are self-consistent', () => {
  const result = screen({
    list: LIST,
    queries: [
      { id: 'q-exact', name: 'Acme Trading Ltd', country: 'Iran' },
      { id: 'q-mismatch', name: 'Northwind Logistics', country: 'United Arab Emirates' },
      { id: 'q-none', name: 'Zephyr Quantum Widgets' },
      { id: 'q-common', name: 'Global Trading' },
    ],
  })
  assert.equal(result.ok, true)
  const { findings, summary, list, audit } = result
  assert.equal(findings.length, 4)
  const matched = findings.filter((finding) => finding.matched)
  const noMatch = findings.filter((finding) => !finding.matched)
  assert.deepEqual(summary, { queries: 4, matched: matched.length, noMatch: noMatch.length })
  assert.equal(summary.matched, 2)
  assert.equal(summary.noMatch, 2)
  assert.deepEqual(list, { name: LIST.name, version: LIST.version, entryCount: LIST.entries.length })
  assert.deepEqual(Object.keys(audit), [
    'name', 'version', 'source', 'entryCount', 'queryCount', 'generatedAt', 'algorithmVersion', 'options',
  ])
  assert.equal(audit.algorithmVersion, ALGORITHM_VERSION)
  for (const finding of findings) {
    assert.equal(typeof finding.queryId, 'string')
    assert.equal(typeof finding.queryName, 'string')
    assert.equal(typeof finding.matched, 'boolean')
    assert.ok([...MATCH_TYPES, 'none'].includes(finding.matchType))
    assert.equal(typeof finding.score, 'number')
    assert.ok(finding.score >= 0 && finding.score <= 1)
    assert.ok(Array.isArray(finding.hints))
    for (const hint of finding.hints) {
      assert.equal(typeof hint.code, 'string')
      assert.equal(typeof hint.message, 'string')
      assert.ok(isKnownHintCode(hint.code))
    }
    if (finding.matched) {
      assert.notEqual(finding.matchType, 'none')
      assert.equal(typeof finding.matchedEntryId, 'string')
      assert.equal(typeof finding.matchedName, 'string')
      assert.ok(finding.score > 0)
      assert.equal(finding.matched, true)
    } else {
      assert.equal(finding.matchType, 'none')
      assert.equal(finding.score, 0)
      assert.equal('matchedEntryId' in finding, false)
    }
  }
})

test('does not echo unmatched list entries or aliases (data minimization)', () => {
  const list = {
    name: '最小化测试',
    version: '1',
    entries: [
      { id: 'e1', name: 'Acme Trading Ltd', country: 'Iran' },
      { id: 'e2', name: 'Secret Unmatched Entity LLC', aliases: ['Secret Alias'], country: 'Ruritania' },
    ],
  }
  const result = screen({
    list,
    queries: [{ id: 'q1', name: 'Acme Trading Ltd', country: 'Iran' }],
  })
  const serialized = JSON.stringify(result)
  assert.equal(serialized.includes('Secret'), false)
  assert.equal(serialized.includes('Secret Alias'), false)
  assert.equal(serialized.includes('Acme Trading Ltd'), true)
  const markdown = renderMarkdown(result)
  assert.equal(markdown.includes('Secret'), false)
})

test('renders deterministic Markdown with disclaimer, audit metadata and hints', () => {
  const result = screen({
    list: LIST,
    queries: [
      { id: 'q-exact', name: 'Acme Trading Ltd', country: 'Iran', entityType: 'company' },
      { id: 'q-mismatch', name: 'Northwind Logistics', country: 'United Arab Emirates' },
      { id: 'q-none', name: 'Zephyr Quantum Widgets' },
    ],
  })
  const markdown = renderMarkdown(result)
  assert.equal(markdown, renderMarkdown(result))
  assert.equal(markdown, renderMarkdown(screen({
    list: LIST,
    queries: [
      { id: 'q-exact', name: 'Acme Trading Ltd', country: 'Iran', entityType: 'company' },
      { id: 'q-mismatch', name: 'Northwind Logistics', country: 'United Arab Emirates' },
      { id: 'q-none', name: 'Zephyr Quantum Widgets' },
    ],
  })))
  assert.match(markdown, /^# 制裁\/受限清单名称预检报告（dsh-sanctions）/)
  assert.match(markdown, /不构成法律、制裁、出口管制或任何合规结论/)
  assert.match(markdown, /## 清单与审计/)
  assert.match(markdown, /清单名称：`自建测试清单（非官方示例）`/)
  assert.match(markdown, /清单版本：`2026-12-01`/)
  assert.match(markdown, /清单来源：`https:\/\/example\.invalid\/list\.json`/)
  assert.match(markdown, /生成时间（UTC）：`2026-12-14T00:00:00\.000Z`/)
  assert.match(markdown, /算法版本：`name-screen-1`；选项：fuzzy=false，minScore=0\.85/)
  assert.match(markdown, /## 汇总/)
  assert.match(markdown, /## 有候选匹配（2）/)
  assert.match(markdown, /## 未匹配（1）/)
  assert.match(markdown, /### 1\. `q-exact` — `Acme Trading Ltd`/)
  assert.match(markdown, /matchType：`exact`；score：`1`/)
  assert.match(markdown, /匹配条目：`Acme Trading Ltd`（id：`e1`）/)
  assert.match(markdown, /country-mismatch/)
  assert.match(markdown, /误报复核提示：无/)
  assert.match(markdown, /Zephyr Quantum Widgets/)
  assert.match(markdown, /不联网抓取清单、不内置官方清单/)
  assert.equal(markdown.includes('\n---\n\n> 说明'), true)

  // Only unmatched queries: zero-match section renders without leaking entries.
  const onlyUnmatched = screen({
    list: LIST,
    queries: [{ id: 'q-none', name: 'Zephyr Quantum Widgets' }],
  })
  const unmatchedMd = renderMarkdown(onlyUnmatched)
  assert.match(unmatchedMd, /## 有候选匹配（0）\n\n（无）\n/)
  assert.match(unmatchedMd, /## 未匹配（1）/)
  assert.equal(unmatchedMd.includes('Acme Trading Ltd'), false)

  // Error-shaped input renders a short failure line rather than throwing.
  assert.equal(renderMarkdown({ ok: false, error: 'boom' }), 'sanctions_screen failed: boom')
  assert.equal(renderMarkdown(null), 'sanctions_screen failed: unknown error')
})
