/**
 * dsh-sanctions core — offline, deterministic name-screening pre-check.
 *
 * Given a user-supplied list (entries with name/aliases/country/program) and
 * user queries, this module normalizes names and reports candidate matches:
 *   exact > normalized > alias > token (query tokens ⊆ entry tokens) > fuzzy.
 * It also attaches false-positive review hints and list audit metadata.
 *
 * It never touches the network or the filesystem, does not contain or fetch
 * any official sanctions list, and does not decide whether a match is a real
 * sanctions designation. Matching names is a pre-check, not a compliance
 * conclusion.
 */

export const ALGORITHM_VERSION = 'name-screen-1'
export const DEFAULT_FUZZY = false
export const DEFAULT_MIN_SCORE = 0.85
export const NEAR_THRESHOLD_MARGIN = 0.05
export const DEFAULT_LIST_NAME = 'unnamed'

export const DISCLAIMER =
  '本报告由 dsh-sanctions 按用户提供的清单与查询名称做离线归一化匹配预检生成，仅列名称层面的候选匹配与误报复核提示；'
  + '不构成法律、制裁、出口管制或任何合规结论，也不替代主管机关、律师或合规人员的判断。'
  + '清单数据、版本、来源与别名完整性由用户提供，请自行核对官方发布。'

export const LIMITS = Object.freeze({
  maxEntries: 20000,
  maxQueries: 2000,
  maxAliasesPerEntry: 50,
  maxNameLength: 300,
  maxLabelLength: 200,
  maxIdLength: 200,
  maxVersionLength: 200,
  maxListNameLength: 200,
  maxSourceLength: 2000,
})

/** English legal-form / trailing corporate tokens removed from the end of a name. */
export const EN_COMPANY_SUFFIXES = Object.freeze([
  'ltd', 'limited', 'llc', 'llp', 'lp', 'lllp', 'inc', 'incorporated',
  'corp', 'corporation', 'co', 'company', 'plc', 'gmbh', 'ag', 'sa', 'sas', 'sarl',
  'bv', 'nv', 'pty', 'pte', 'jsc', 'ojsc', 'cjsc', 'pjsc', 'ooo', 'oao', 'zao', 'pao',
  'spa', 'srl', 'kk', 'kg', 'ab', 'as', 'asa', 'oy', 'aps', 'sro', 'doo', 'kft', 'zrt',
  'sdn', 'bhd', 'tbk', 'group', 'holdings', 'holding',
])

/** Chinese legal-form / group suffixes stripped from the end of a token (longest first). */
export const CN_COMPANY_SUFFIXES = Object.freeze([
  '股份有限公司', '有限责任公司', '集团有限公司', '控股有限公司',
  '有限公司', '集团公司', '控股集团', '集团', '公司', '股份', '控股',
])

/**
 * Common ordinary / generic words used only for false-positive review hints.
 * They never block or change a match.
 */
export const COMMON_WORDS = Object.freeze([
  'a', 'an', 'the', 'and', 'or', 'of', 'global', 'international', 'trading', 'trade',
  'group', 'holding', 'holdings', 'company', 'bank', 'energy', 'technology', 'technologies',
  'services', 'service', 'solutions', 'industries', 'industrial', 'enterprise', 'enterprises',
  'general', 'united', 'national', 'first', 'new', 'star', 'sun', 'ocean', 'pacific', 'atlantic',
  'orient', 'eastern', 'western', 'east', 'west', 'north', 'south', 'alpha', 'beta', 'delta',
  'prime', 'royal', 'golden', 'gold', 'silver', 'diamond', 'dragon', 'phoenix', 'eagle', 'trust',
  'fund', 'capital', 'investment', 'investments', 'finance', 'financial', 'logistics', 'shipping',
  'marine', 'oil', 'gas', 'mining', 'steel', 'chemical', 'chemicals', 'electronics', 'telecom',
  'communications', 'media', 'construction', 'engineering', 'development', 'import', 'export',
  'imports', 'exports', 'worldwide', 'world',
  '公司', '集团', '有限公司', '股份', '贸易', '商贸', '工贸', '实业', '科技', '技术', '发展',
  '国际', '环球', '东方', '中华', '中国', '投资', '控股', '能源', '金融', '银行', '物流',
  '航运', '海运', '进出口', '电子', '通信', '建设', '工程', '开发', '资源', '矿业', '石油',
  '天然气', '化工', '钢铁', '汽车', '食品', '纺织', '机械', '设备', '材料',
])

export const HINT_CODES = Object.freeze({
  SINGLE_CHAR: 'single-char',
  COMMON_WORD: 'common-word',
  COUNTRY_MISMATCH: 'country-mismatch',
  ENTRY_COUNTRY_MISSING: 'entry-country-missing',
  COUNTRY_UNCHECKED: 'country-unchecked',
  SAME_NAME_DIFFERENT_COUNTRY: 'same-name-different-country',
  SAME_NAME_DIFFERENT_PROGRAM: 'same-name-different-program',
  MULTIPLE_CANDIDATES: 'multiple-candidates',
  NEAR_THRESHOLD: 'near-threshold',
})

export const MATCH_TYPES = Object.freeze(['exact', 'normalized', 'alias', 'token', 'fuzzy'])

const EN_SUFFIX_SET = new Set(EN_COMPANY_SUFFIXES)
const COMMON_WORD_SET = new Set(COMMON_WORDS)
const HINT_CODE_SET = new Set(Object.values(HINT_CODES))

/** Characters that do not decompose under NFD but have a common simple Latin fold. */
const SPECIAL_LATIN_FOLD = Object.freeze({
  ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th',
  ı: 'i', ħ: 'h', ŋ: 'n', ŧ: 't', ĸ: 'k',
})
const SPECIAL_LATIN_RE = /[ßæœøłđðþıħŋŧĸ]/gu

/** Error raised for invalid caller input; always converted to `{ok:false,error}` by screenSanctions. */
export class SanctionsInputError extends Error {
  constructor(message) {
    super(message)
    this.name = 'SanctionsInputError'
  }
}

function fail(message) {
  throw new SanctionsInputError(message)
}

// ---------------------------------------------------------------------------
// Name normalization
// ---------------------------------------------------------------------------

function stripDiacritics(text) {
  return text.normalize('NFD').replace(/\p{M}+/gu, '').normalize('NFC')
}

function stripCjkSuffix(token) {
  let current = token
  while (current.length > 0) {
    const suffix = CN_COMPANY_SUFFIXES.find((candidate) => current.endsWith(candidate))
    if (suffix === undefined) break
    current = current.slice(0, current.length - suffix.length)
  }
  return current
}

function stripCompanySuffixes(tokens) {
  if (tokens.length === 0) return tokens
  const result = tokens.slice()
  let changed = true
  while (changed) {
    changed = false
    const last = result[result.length - 1]
    // Chinese legal-form suffix on the last token: "华为技术有限公司" -> "华为技术";
    // a standalone "公司" token after a space is dropped ("Acme 公司" -> "acme").
    const strippedLast = stripCjkSuffix(last)
    if (strippedLast !== last) {
      if (strippedLast === '') {
        // Single token made only of suffixes is kept as-is (never normalize to empty).
        if (result.length > 1) {
          result.pop()
          changed = true
        }
      } else {
        result[result.length - 1] = strippedLast
        changed = true
      }
      continue
    }
    // Trailing English legal-form tokens: "Acme Trading Co Ltd" -> ["acme", "trading"].
    if (result.length > 1 && EN_SUFFIX_SET.has(last)) {
      result.pop()
      changed = true
    }
  }
  // If nothing but suffix tokens remains (e.g. "Co Ltd", "Group Holdings"),
  // fall back to the un-stripped tokens instead of returning a lone suffix.
  if (result.length === 1 && (EN_SUFFIX_SET.has(result[0]) || stripCjkSuffix(result[0]) === '')) {
    return tokens
  }
  return result
}

/**
 * Normalize a name for comparison (pure, deterministic, locale-independent).
 *
 * Steps: NFKC -> lowercase -> fold dotted/slashed acronyms -> remove apostrophes
 * -> NFD strip combining marks + simple Latin letter folds -> replace remaining
 * punctuation/symbols with spaces -> strip trailing company suffixes.
 * No transliteration between scripts is performed.
 */
export function normalizeName(value) {
  if (typeof value !== 'string') return ''
  let text = value.normalize('NFKC').toLowerCase()
  text = stripDiacritics(text)
  text = text.replace(SPECIAL_LATIN_RE, (character) => SPECIAL_LATIN_FOLD[character] ?? character)
  // "S.A." -> "sa", "L.L.C." -> "llc", "S.p.A." -> "spa".
  text = text.replace(/(?<![\p{L}\p{N}])(?:\p{L}\.){2,}/gu, (match) => match.replace(/\./gu, ''))
  // "A/S" -> "as", "S/A" -> "sa".
  text = text.replace(/(?<![\p{L}\p{N}])(\p{L})\/(\p{L})(?![\p{L}\p{N}])/gu, '$1$2')
  // Apostrophes are dropped rather than split: "O'Brien" -> "obrien".
  text = text.replace(/['’ʼ`]/gu, '')
  // Everything that is not a letter or digit becomes a token separator.
  text = text.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  if (text === '') return ''
  const tokens = text.split(' ').filter(Boolean)
  return stripCompanySuffixes(tokens).join(' ')
}

/**
 * Normalized, de-duplicated tokens of a name (used for token-containment matches).
 * @param {string} value raw name
 * @returns {string[]}
 */
export function nameTokens(value) {
  if (typeof value !== 'string') return []
  const normalized = normalizeName(value)
  if (normalized === '') return []
  return [...new Set(normalized.split(' ').filter(Boolean))]
}

function normalizeLabel(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// ---------------------------------------------------------------------------
// Levenshtein similarity (no dependencies, Unicode code-point aware)
// ---------------------------------------------------------------------------

function toCodePoints(value) {
  return Array.from(typeof value === 'string' ? value : String(value ?? ''))
}

function levenshteinCodePoints(left, right) {
  if (left.length === 0) return right.length
  if (right.length === 0) return left.length
  let previous = new Array(right.length + 1)
  for (let j = 0; j <= right.length; j += 1) previous[j] = j
  for (let i = 1; i <= left.length; i += 1) {
    const current = new Array(right.length + 1)
    current[0] = i
    for (let j = 1; j <= right.length; j += 1) {
      const substitution = previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1)
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, substitution)
    }
    previous = current
  }
  return previous[right.length]
}

/** Plain Levenshtein edit distance over Unicode code points. */
export function levenshtein(left, right) {
  return levenshteinCodePoints(toCodePoints(left), toCodePoints(right))
}

/** Normalized similarity: 1 - distance / max(codePointLengths); 1 when both are empty. */
export function similarity(left, right) {
  const a = toCodePoints(left)
  const b = toCodePoints(right)
  const longest = Math.max(a.length, b.length)
  if (longest === 0) return 1
  return 1 - levenshteinCodePoints(a, b) / longest
}

// ---------------------------------------------------------------------------
// Input validation helpers
// ---------------------------------------------------------------------------

function isPlainRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === null || prototype === Object.prototype
}

function round4(value) {
  return Math.round(value * 10000) / 10000
}

function requiredString(value, path, maxLength) {
  if (value === undefined || value === null) fail(`${path} is required`)
  if (typeof value !== 'string') fail(`${path} must be a string`)
  const trimmed = value.trim()
  if (trimmed === '') fail(`${path} must be a non-empty string`)
  if (trimmed.length > maxLength) fail(`${path} must be at most ${maxLength} characters`)
  return trimmed
}

function optionalString(value, path, maxLength) {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string') fail(`${path} must be a string when provided`)
  const trimmed = value.trim()
  if (trimmed === '') fail(`${path} must be a non-empty string when provided`)
  if (trimmed.length > maxLength) fail(`${path} must be at most ${maxLength} characters`)
  return trimmed
}

function toIsoTimestamp(value, label, requireString) {
  let date
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') fail(`${label} must be a valid ISO 8601 date string`)
    if (trimmed.length > 100) fail(`${label} must be at most 100 characters`)
    date = new Date(trimmed)
  } else if (!requireString && value instanceof Date) {
    date = new Date(value.getTime())
  } else if (!requireString && typeof value === 'number' && Number.isFinite(value)) {
    date = new Date(value)
  } else {
    fail(`${label} must be a valid ISO 8601 date string`)
  }
  if (Number.isNaN(date.getTime())) fail(`${label} must be a valid ISO 8601 date string`)
  return date.toISOString()
}

function validateOptions(rawOptions) {
  let fuzzy = DEFAULT_FUZZY
  let minScore = DEFAULT_MIN_SCORE
  let generatedAtInput
  if (rawOptions === undefined || rawOptions === null) return { fuzzy, minScore, generatedAtInput }
  if (!isPlainRecord(rawOptions)) fail('options must be an object')
  if (rawOptions.fuzzy !== undefined && rawOptions.fuzzy !== null) {
    if (typeof rawOptions.fuzzy !== 'boolean') fail('options.fuzzy must be a boolean')
    fuzzy = rawOptions.fuzzy
  }
  if (rawOptions.minScore !== undefined && rawOptions.minScore !== null) {
    if (typeof rawOptions.minScore !== 'number' || !Number.isFinite(rawOptions.minScore)
      || rawOptions.minScore < 0 || rawOptions.minScore > 1) {
      fail('options.minScore must be a number between 0 and 1')
    }
    minScore = rawOptions.minScore
  }
  if (rawOptions.generatedAt !== undefined && rawOptions.generatedAt !== null) {
    if (typeof rawOptions.generatedAt !== 'string') fail('options.generatedAt must be an ISO 8601 date string')
    generatedAtInput = rawOptions.generatedAt
  }
  return { fuzzy, minScore, generatedAtInput }
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

const MATCH_TYPE_RANK = Object.freeze({ exact: 0, normalized: 1, alias: 2, token: 3, fuzzy: 4 })

function makeCandidate(kind, raw, aliasIndex) {
  const norm = normalizeName(raw)
  const tokens = norm === '' ? [] : [...new Set(norm.split(' ').filter(Boolean))]
  return { kind, raw, norm, tokens, tokenSet: new Set(tokens), aliasIndex }
}

function evaluateCandidate(query, candidate, options) {
  if (query.raw === candidate.raw) {
    return { matchType: candidate.kind === 'alias' ? 'alias' : 'exact', score: 1, rawScore: 1 }
  }
  if (query.norm === candidate.norm) {
    return { matchType: candidate.kind === 'alias' ? 'alias' : 'normalized', score: 1, rawScore: 1 }
  }
  // Token containment: every query token appears in the candidate tokens
  // (query is a subset; equal-size reordered token sets count with score 1).
  if (query.tokens.length > 0 && query.tokens.length <= candidate.tokens.length
    && query.tokens.every((token) => candidate.tokenSet.has(token))) {
    const rawScore = query.tokens.length / candidate.tokens.length
    return { matchType: 'token', score: round4(rawScore), rawScore }
  }
  if (options.fuzzy) {
    const rawScore = similarity(query.norm, candidate.norm)
    if (rawScore >= options.minScore) {
      return { matchType: 'fuzzy', score: round4(rawScore), rawScore }
    }
  }
  return null
}

function compareRanked(left, right) {
  return (MATCH_TYPE_RANK[left.match.matchType] - MATCH_TYPE_RANK[right.match.matchType])
    || (right.match.rawScore - left.match.rawScore)
    || (left.entryIndex - right.entryIndex)
    || (left.candidateIndex - right.candidateIndex)
}

function findNamePeers(entry, entries, entriesByNorm) {
  const indexes = new Set()
  for (const candidate of entry.candidates) {
    const owners = entriesByNorm.get(candidate.norm)
    if (owners === undefined) continue
    for (const index of owners) {
      if (index !== entry.index) indexes.add(index)
    }
  }
  return [...indexes].sort((a, b) => a - b).map((index) => entries[index])
}

function isGenericToken(token) {
  return COMMON_WORD_SET.has(token) || EN_SUFFIX_SET.has(token) || stripCjkSuffix(token) === ''
}

function queryQualityHints(query) {
  const hints = []
  if (Array.from(query.norm).length === 1) {
    hints.push({
      code: HINT_CODES.SINGLE_CHAR,
      message: `查询名称归一化后仅 1 个字符（"${query.norm}"）；单字名称极易误报，请补充全称或人工复核。`,
    })
  }
  // Common ordinary words, or a name made only of generic legal-form words
  // such as "Ltd", "Co Ltd", "Group Holdings", "有限公司".
  const isCommonWord = isGenericToken(query.norm)
    || (query.tokens.length > 0 && query.tokens.every((token) => isGenericToken(token)))
  if (isCommonWord) {
    hints.push({
      code: HINT_CODES.COMMON_WORD,
      message: `查询名称归一化后为常见普通词/通用词（或仅由公司后缀组成，"${query.norm}"）；误报率高，请人工复核。`,
    })
  }
  return hints
}

function buildHints(query, best, matches, entries, entriesByNorm, options) {
  const hints = queryQualityHints(query)
  if (best === null) return hints
  const entry = best.entry

  // Country check between query and matched entry.
  if (query.country !== undefined) {
    if (entry.country === undefined) {
      hints.push({
        code: HINT_CODES.ENTRY_COUNTRY_MISSING,
        message: `命中条目未提供国家，无法排除同名异国；查询国家为 "${query.country}"。`,
      })
    } else if (normalizeLabel(query.country) !== normalizeLabel(entry.country)) {
      hints.push({
        code: HINT_CODES.COUNTRY_MISMATCH,
        message: `查询国家 "${query.country}" 与命中条目国家 "${entry.country}" 不一致；同名异国请人工复核。`,
      })
    }
  } else {
    hints.push({
      code: HINT_CODES.COUNTRY_UNCHECKED,
      message: '查询未提供 country，无法排除同名异国；建议补充国家后复核。',
    })
  }

  // Same-name entries in the supplied list that differ in country / program.
  const peers = findNamePeers(entry, entries, entriesByNorm)
  if (entry.country !== undefined) {
    const differing = peers.filter((peer) => peer.country !== undefined
      && normalizeLabel(peer.country) !== normalizeLabel(entry.country))
    if (differing.length > 0) {
      const sample = differing[0]
      hints.push({
        code: HINT_CODES.SAME_NAME_DIFFERENT_COUNTRY,
        message: `清单中另有 ${differing.length} 个同名/别名条目与命中条目国家不同（如 ${sample.name}：${sample.country}）；同名异国请人工复核。`,
      })
    }
  }
  if (entry.program !== undefined) {
    const differing = peers.filter((peer) => peer.program !== undefined
      && normalizeLabel(peer.program) !== normalizeLabel(entry.program))
    if (differing.length > 0) {
      const sample = differing[0]
      hints.push({
        code: HINT_CODES.SAME_NAME_DIFFERENT_PROGRAM,
        message: `清单中另有 ${differing.length} 个同名/别名条目与命中条目 program 不同（如 ${sample.name}：${sample.program}）；同名不同 program 请人工复核。`,
      })
    }
  }

  if (matches.length > 1) {
    const names = matches.slice(0, 5).map((match) => {
      const tags = [match.entry.country, match.entry.program].filter(Boolean).join('/')
      return tags.length > 0
        ? `${match.entry.name} [${match.entry.id}; ${tags}]`
        : `${match.entry.name} [${match.entry.id}]`
    })
    const more = matches.length > 5 ? ` 等 ${matches.length} 条` : ''
    hints.push({
      code: HINT_CODES.MULTIPLE_CANDIDATES,
      message: `查询同时匹配 ${matches.length} 个清单条目（${names.join(' / ')}${more}）；已按 exact > normalized > alias > token > fuzzy、score 与输入顺序取最佳候选，请人工复核全部候选（含各自 country/program）。`,
    })
  }

  if (best.match.matchType === 'fuzzy'
    && best.match.rawScore - options.minScore <= NEAR_THRESHOLD_MARGIN + 1e-9) {
    hints.push({
      code: HINT_CODES.NEAR_THRESHOLD,
      message: `fuzzy 相似度 ${best.match.score} 距阈值 minScore=${options.minScore} 不超过 ${NEAR_THRESHOLD_MARGIN}；近似拼写匹配误报风险较高，请人工复核。`,
    })
  }
  return hints
}

function buildFinding(query, best, hints) {
  const queryMeta = {
    ...(query.country !== undefined ? { queryCountry: query.country } : {}),
    ...(query.entityType !== undefined ? { queryEntityType: query.entityType } : {}),
  }
  if (best === null) {
    return {
      queryId: query.id,
      queryName: query.name,
      matched: false,
      matchType: 'none',
      score: 0,
      ...queryMeta,
      hints,
    }
  }
  return {
    queryId: query.id,
    queryName: query.name,
    matched: true,
    matchType: best.match.matchType,
    score: best.match.score,
    matchedEntryId: best.entry.id,
    matchedName: best.entry.name,
    ...(best.candidate.kind === 'alias' ? { matchedAlias: best.candidate.raw } : {}),
    ...(best.entry.country !== undefined ? { country: best.entry.country } : {}),
    ...(best.entry.program !== undefined ? { program: best.entry.program } : {}),
    ...queryMeta,
    hints,
  }
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

/**
 * Screen query names against a user-supplied list.
 *
 * @param {unknown} input `{ list, queries, options? }` — see README for the schema.
 * @param {{ now?: Date|string|number }} [context] injectable clock for deterministic audit timestamps.
 * @returns {object} `{ok:true, findings, summary, list, audit}` or `{ok:false, error}`; never throws.
 */
export function screenSanctions(input, context = {}) {
  try {
    if (!isPlainRecord(input)) fail('input must be an object')

    // ---- list ----
    const rawList = input.list
    if (rawList === undefined || rawList === null) fail('list is required and must be an object')
    if (!isPlainRecord(rawList)) fail('list must be an object')

    const listName = optionalString(rawList.name, 'list.name', LIMITS.maxListNameLength) ?? DEFAULT_LIST_NAME
    const listVersion = requiredString(rawList.version, 'list.version', LIMITS.maxVersionLength)
    const listSource = optionalString(rawList.source, 'list.source', LIMITS.maxSourceLength)

    const rawEntries = rawList.entries
    if (rawEntries === undefined || rawEntries === null) {
      fail('list.entries is required and must be a non-empty array')
    }
    if (!Array.isArray(rawEntries)) fail('list.entries must be an array')
    if (rawEntries.length === 0) fail('list.entries must be a non-empty array')
    if (rawEntries.length > LIMITS.maxEntries) {
      fail(`list.entries must contain at most ${LIMITS.maxEntries} entries`)
    }

    const entries = []
    const entryIds = new Set()
    for (let i = 0; i < rawEntries.length; i += 1) {
      const path = `list.entries[${i}]`
      const rawEntry = rawEntries[i]
      if (!isPlainRecord(rawEntry)) fail(`${path} must be an object`)
      const name = requiredString(rawEntry.name, `${path}.name`, LIMITS.maxNameLength)
      if (normalizeName(name) === '') {
        fail(`${path}.name must contain at least one letter or digit`)
      }
      const explicitId = optionalString(rawEntry.id, `${path}.id`, LIMITS.maxIdLength)
      const id = explicitId ?? `e${i + 1}`
      if (entryIds.has(id)) fail(`${path}.id "${id}" duplicates another entry id`)
      entryIds.add(id)
      const country = optionalString(rawEntry.country, `${path}.country`, LIMITS.maxLabelLength)
      const program = optionalString(rawEntry.program, `${path}.program`, LIMITS.maxLabelLength)
      let aliases = []
      if (rawEntry.aliases !== undefined && rawEntry.aliases !== null) {
        if (!Array.isArray(rawEntry.aliases)) fail(`${path}.aliases must be an array`)
        if (rawEntry.aliases.length > LIMITS.maxAliasesPerEntry) {
          fail(`${path}.aliases must contain at most ${LIMITS.maxAliasesPerEntry} aliases`)
        }
        aliases = rawEntry.aliases.map((rawAlias, j) => {
          const aliasPath = `${path}.aliases[${j}]`
          const alias = requiredString(rawAlias, aliasPath, LIMITS.maxNameLength)
          if (normalizeName(alias) === '') {
            fail(`${aliasPath} must contain at least one letter or digit`)
          }
          return alias
        })
      }
      const candidates = [
        makeCandidate('name', name, null),
        ...aliases.map((alias, j) => makeCandidate('alias', alias, j)),
      ]
      entries.push({
        index: entries.length,
        id,
        name,
        aliases,
        country,
        program,
        candidates,
      })
    }

    // ---- queries ----
    const rawQueries = input.queries
    if (rawQueries === undefined || rawQueries === null) {
      fail('queries is required and must be a non-empty array')
    }
    if (!Array.isArray(rawQueries)) fail('queries must be an array')
    if (rawQueries.length === 0) fail('queries must be a non-empty array')
    if (rawQueries.length > LIMITS.maxQueries) {
      fail(`queries must contain at most ${LIMITS.maxQueries} queries`)
    }

    const queries = []
    const queryIds = new Set()
    for (let i = 0; i < rawQueries.length; i += 1) {
      const path = `queries[${i}]`
      const rawQuery = rawQueries[i]
      if (!isPlainRecord(rawQuery)) fail(`${path} must be an object`)
      const name = requiredString(rawQuery.name, `${path}.name`, LIMITS.maxNameLength)
      const norm = normalizeName(name)
      if (norm === '') fail(`${path}.name must contain at least one letter or digit`)
      const explicitId = optionalString(rawQuery.id, `${path}.id`, LIMITS.maxIdLength)
      const id = explicitId ?? `q${i + 1}`
      if (queryIds.has(id)) fail(`${path}.id "${id}" duplicates another query id`)
      queryIds.add(id)
      const country = optionalString(rawQuery.country, `${path}.country`, LIMITS.maxLabelLength)
      const entityType = optionalString(rawQuery.entityType, `${path}.entityType`, LIMITS.maxLabelLength)
      const tokens = [...new Set(norm.split(' ').filter(Boolean))]
      queries.push({
        index: i,
        id,
        name,
        country,
        entityType,
        raw: name,
        norm,
        tokens,
        tokenSet: new Set(tokens),
      })
    }

    // ---- options + audit timestamp ----
    const { fuzzy, minScore, generatedAtInput } = validateOptions(input.options)
    const contextNow = context !== null && typeof context === 'object' ? context.now : undefined
    let generatedAt
    if (generatedAtInput !== undefined) {
      generatedAt = toIsoTimestamp(generatedAtInput, 'options.generatedAt', true)
    } else if (contextNow !== undefined && contextNow !== null) {
      generatedAt = toIsoTimestamp(contextNow, 'now', false)
    } else {
      generatedAt = new Date().toISOString()
    }

    // ---- index entries by normalized names/aliases + per-query matching ----
    const entriesByNorm = new Map()
    for (const entry of entries) {
      for (const candidate of entry.candidates) {
        let owners = entriesByNorm.get(candidate.norm)
        if (owners === undefined) {
          owners = new Set()
          entriesByNorm.set(candidate.norm, owners)
        }
        owners.add(entry.index)
      }
    }

    const options = { fuzzy, minScore }
    const findings = []
    let matchedCount = 0
    for (const query of queries) {
      const matches = []
      for (const entry of entries) {
        let bestForEntry = null
        for (let candidateIndex = 0; candidateIndex < entry.candidates.length; candidateIndex += 1) {
          const candidate = entry.candidates[candidateIndex]
          const match = evaluateCandidate(query, candidate, options)
          if (match === null) continue
          const ranked = { entry, entryIndex: entry.index, candidate, candidateIndex, match }
          if (bestForEntry === null || compareRanked(ranked, bestForEntry) < 0) bestForEntry = ranked
        }
        if (bestForEntry !== null) matches.push(bestForEntry)
      }
      matches.sort(compareRanked)
      const best = matches.length > 0 ? matches[0] : null
      const hints = buildHints(query, best, matches, entries, entriesByNorm, options)
      const finding = buildFinding(query, best, hints)
      if (best !== null) matchedCount += 1
      findings.push(finding)
    }

    const noMatchCount = findings.length - matchedCount
    return {
      ok: true,
      findings,
      summary: {
        queries: findings.length,
        matched: matchedCount,
        noMatch: noMatchCount,
      },
      list: {
        name: listName,
        version: listVersion,
        entryCount: entries.length,
      },
      audit: {
        name: listName,
        version: listVersion,
        ...(listSource !== undefined ? { source: listSource } : {}),
        entryCount: entries.length,
        queryCount: findings.length,
        generatedAt,
        algorithmVersion: ALGORITHM_VERSION,
        options: { fuzzy, minScore },
      },
    }
  } catch (error) {
    if (error instanceof SanctionsInputError) return { ok: false, error: error.message }
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, error: `sanctions screening failed: ${message}` }
  }
}

// ---------------------------------------------------------------------------
// Markdown rendering
// ---------------------------------------------------------------------------

function clip(value, max = 200) {
  const text = String(value ?? '').replace(/[\r\n\t]+/gu, ' ')
  return text.length > max ? `${text.slice(0, max - 3)}...` : text
}

function mdCode(value) {
  const text = clip(value)
  if (!text.includes('`')) return `\`${text}\``
  const fence = text.includes('``') ? '```' : '``'
  return `${fence} ${text} ${fence}`
}

function mdText(value) {
  return clip(value).replace(/([\\`*_{}[\]<>#|])/g, '\\$1')
}

function renderHints(hints) {
  if (!Array.isArray(hints) || hints.length === 0) return ['- 误报复核提示：无']
  const lines = ['- 误报复核提示：']
  for (const hint of hints) {
    if (hint === null || typeof hint !== 'object') continue
    const code = typeof hint.code === 'string' ? hint.code : 'unknown'
    const message = typeof hint.message === 'string' ? hint.message : ''
    lines.push(`  - ${mdCode(code)}：${mdText(message)}`)
  }
  return lines
}

function queryInfoLine(finding) {
  const parts = []
  if (typeof finding.queryCountry === 'string') parts.push(`国家 ${mdCode(finding.queryCountry)}`)
  if (typeof finding.queryEntityType === 'string') parts.push(`entityType ${mdCode(finding.queryEntityType)}`)
  return parts.length > 0 ? `- 查询信息：${parts.join('；')}` : '- 查询信息：（未提供）'
}

/**
 * Render a successful screening result as a deterministic Markdown report.
 * @param {object} result result from screenSanctions (or the tool's success envelope)
 * @returns {string}
 */
export function renderMarkdown(result) {
  if (!isPlainRecord(result) || result.ok !== true) {
    const error = isPlainRecord(result) && typeof result.error === 'string' ? result.error : 'unknown error'
    return `sanctions_screen failed: ${error}`
  }
  const findings = Array.isArray(result.findings) ? result.findings : []
  const matchedFindings = findings.filter((finding) => finding !== null && typeof finding === 'object' && finding.matched === true)
  const unmatchedFindings = findings.filter((finding) => finding === null || typeof finding !== 'object' || finding.matched !== true)
  const summary = isPlainRecord(result.summary)
    ? result.summary
    : { queries: findings.length, matched: matchedFindings.length, noMatch: unmatchedFindings.length }
  const audit = isPlainRecord(result.audit) ? result.audit : {}
  const options = isPlainRecord(audit.options) ? audit.options : { fuzzy: DEFAULT_FUZZY, minScore: DEFAULT_MIN_SCORE }

  const lines = []
  lines.push('# 制裁/受限清单名称预检报告（dsh-sanctions）')
  lines.push('')
  lines.push(`> ${DISCLAIMER}`)
  lines.push('')
  lines.push('## 清单与审计')
  lines.push('')
  lines.push(`- 清单名称：${mdCode(audit.name ?? DEFAULT_LIST_NAME)}`)
  lines.push(`- 清单版本：${mdCode(audit.version ?? '')}`)
  lines.push(`- 清单来源：${typeof audit.source === 'string' ? mdCode(audit.source) : '（未提供）'}`)
  lines.push(`- 条目数：${audit.entryCount ?? '?'}；查询数：${audit.queryCount ?? summary.queries ?? '?'}`)
  lines.push(`- 生成时间（UTC）：${mdCode(audit.generatedAt ?? '')}`)
  lines.push(`- 算法版本：${mdCode(audit.algorithmVersion ?? ALGORITHM_VERSION)}；选项：fuzzy=${String(options.fuzzy)}，minScore=${String(options.minScore)}`)
  lines.push('')
  lines.push('## 汇总')
  lines.push('')
  lines.push(`- 查询：${summary.queries ?? '?'}`)
  lines.push(`- 有名称候选匹配：${summary.matched ?? '?'}`)
  lines.push(`- 未匹配：${summary.noMatch ?? '?'}`)
  lines.push('')
  lines.push('> 「有名称候选匹配」仅表示名称与用户提供的清单条目在归一化、别名、token 或模糊层面相似或一致，不代表该主体被列入任何官方清单，也不构成制裁、出口管制或法律合规结论。')
  lines.push('')

  lines.push(`## 有候选匹配（${matchedFindings.length}）`)
  lines.push('')
  if (matchedFindings.length === 0) {
    lines.push('（无）')
    lines.push('')
  }
  matchedFindings.forEach((finding, index) => {
    lines.push(`### ${index + 1}. ${mdCode(finding.queryId)} — ${mdCode(finding.queryName)}`)
    lines.push('')
    lines.push(`- matchType：${mdCode(finding.matchType)}；score：${mdCode(finding.score)}`)
    lines.push(`- 匹配条目：${mdCode(finding.matchedName)}（id：${mdCode(finding.matchedEntryId)}）`)
    if (typeof finding.matchedAlias === 'string') {
      lines.push(`- 匹配别名：${mdCode(finding.matchedAlias)}`)
    } else {
      lines.push('- 匹配别名：（无，按主名称匹配）')
    }
    const entryParts = []
    if (typeof finding.country === 'string') entryParts.push(`国家 ${mdCode(finding.country)}`)
    if (typeof finding.program === 'string') entryParts.push(`program ${mdCode(finding.program)}`)
    lines.push(`- 条目信息：${entryParts.length > 0 ? entryParts.join('；') : '（未提供）'}`)
    lines.push(queryInfoLine(finding))
    lines.push(...renderHints(finding.hints))
    lines.push('')
  })

  lines.push(`## 未匹配（${unmatchedFindings.length}）`)
  lines.push('')
  if (unmatchedFindings.length === 0) {
    lines.push('（无）')
    lines.push('')
  }
  unmatchedFindings.forEach((finding, index) => {
    lines.push(`### ${index + 1}. ${mdCode(finding.queryId)} — ${mdCode(finding.queryName)}`)
    lines.push('')
    lines.push('- matchType：`none`；score：`0`')
    if (typeof finding.queryCountry === 'string' || typeof finding.queryEntityType === 'string') {
      lines.push(queryInfoLine(finding))
    }
    lines.push(...renderHints(finding.hints))
    lines.push('')
  })

  lines.push('---')
  lines.push('')
  lines.push('> 说明：本工具只做离线名称筛查预检，不联网抓取清单、不内置官方清单、不判断所有权/控制关系、不评估物项或交易；清单条目、版本、来源与别名完整性由用户负责，并应自行核对官方发布。')
  lines.push('')
  return lines.join('\n')
}

/** Whether a hint code is one of the documented codes (used by tests/tools). */
export function isKnownHintCode(code) {
  return HINT_CODE_SET.has(code)
}
