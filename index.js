/**
 * dsh-sanctions — offline name-screening pre-check for user-supplied lists.
 *
 * Host-only Cordis plugin registering one model-visible tool, `sanctions_screen`.
 * All normalization, matching, false-positive hints, audit metadata and Markdown
 * rendering live in lib/sanctions.mjs. The tool never touches the network or
 * the filesystem, contains no official sanctions list, and does not decide
 * whether a name match is a real designation.
 */
import { renderMarkdown, screenSanctions } from './lib/sanctions.mjs'

export const name = 'dsh-sanctions'
export const inject = ['tools']
export const TOOL_NAMES = Object.freeze(['sanctions_screen'])

// ---------------------------------------------------------------------------
// Output schema (DSH enforced JSON Schema subset: one scalar type per node,
// object properties/required/additionalProperties, array items, scalar enums,
// exact-one oneOf; no nullable type unions).
// ---------------------------------------------------------------------------

const HINT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['code', 'message'],
  properties: {
    code: { type: 'string' },
    message: { type: 'string' },
  },
}

const FINDING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['queryId', 'queryName', 'matched', 'matchType', 'score', 'hints'],
  properties: {
    queryId: { type: 'string' },
    queryName: { type: 'string' },
    matched: { type: 'boolean' },
    matchType: { type: 'string', enum: ['exact', 'normalized', 'alias', 'token', 'fuzzy', 'none'] },
    score: { type: 'number' },
    matchedEntryId: { type: 'string' },
    matchedName: { type: 'string' },
    matchedAlias: { type: 'string' },
    country: { type: 'string' },
    program: { type: 'string' },
    queryCountry: { type: 'string' },
    queryEntityType: { type: 'string' },
    hints: { type: 'array', items: HINT_SCHEMA },
  },
}

const SUMMARY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['queries', 'matched', 'noMatch'],
  properties: {
    queries: { type: 'integer' },
    matched: { type: 'integer' },
    noMatch: { type: 'integer' },
  },
}

const LIST_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'version', 'entryCount'],
  properties: {
    name: { type: 'string' },
    version: { type: 'string' },
    entryCount: { type: 'integer' },
  },
}

const AUDIT_OPTIONS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['fuzzy', 'minScore'],
  properties: {
    fuzzy: { type: 'boolean' },
    minScore: { type: 'number' },
  },
}

const AUDIT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'version', 'entryCount', 'queryCount', 'generatedAt', 'algorithmVersion', 'options'],
  properties: {
    name: { type: 'string' },
    version: { type: 'string' },
    source: { type: 'string' },
    entryCount: { type: 'integer' },
    queryCount: { type: 'integer' },
    generatedAt: { type: 'string' },
    algorithmVersion: { type: 'string' },
    options: AUDIT_OPTIONS_SCHEMA,
  },
}

const OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['ok'],
  properties: {
    ok: { type: 'boolean' },
    error: { type: 'string' },
    format: { type: 'string', enum: ['markdown', 'json'] },
    findings: { type: 'array', items: FINDING_SCHEMA },
    summary: SUMMARY_SCHEMA,
    list: LIST_SCHEMA,
    audit: AUDIT_SCHEMA,
    markdown: { type: 'string' },
  },
}

// ---------------------------------------------------------------------------
// Input schema (open objects: extra fields on user list entries are tolerated)
// ---------------------------------------------------------------------------

const ENTRY_PARAM_SCHEMA = {
  type: 'object',
  required: ['name'],
  properties: {
    id: { type: 'string', description: '条目 id（可选；缺省为 e1、e2…，需在清单内唯一）。' },
    name: { type: 'string', description: '清单条目主名称（必填，非空字符串）。' },
    aliases: { type: 'array', items: { type: 'string' }, description: '别名列表（可选）。' },
    country: { type: 'string', description: '条目国家（可选；用于同名异国提示）。' },
    program: { type: 'string', description: '清单项目/program，如 SDN（可选；用于同名不同 program 提示）。' },
  },
}

const LIST_PARAM_SCHEMA = {
  type: 'object',
  required: ['version', 'entries'],
  properties: {
    name: { type: 'string', description: '清单名称（可选，如 OFAC SDN / EU Consolidated / 用户自建；缺省 unnamed）。' },
    version: { type: 'string', description: '清单版本（必填，如 2026-12-01）；由用户提供并自行核实。' },
    source: { type: 'string', description: '清单来源说明或 URL（可选）；仅写入审计信息，不抓取。' },
    entries: {
      type: 'array',
      items: ENTRY_PARAM_SCHEMA,
      description: '清单条目（必填，非空）；本工具不内置、不联网获取任何官方清单。',
    },
  },
}

const QUERY_PARAM_SCHEMA = {
  type: 'object',
  required: ['name'],
  properties: {
    id: { type: 'string', description: '查询 id（可选；缺省为 q1、q2…，需在本次查询内唯一）。' },
    name: { type: 'string', description: '待筛查的名称（必填，非空字符串）。' },
    country: { type: 'string', description: '查询方提供的国家（可选；用于同名异国提示）。' },
    entityType: { type: 'string', description: '实体类型，如 company / individual / vessel（可选；仅回显，不参与匹配）。' },
  },
}

const OPTIONS_PARAM_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    fuzzy: { type: 'boolean', description: '是否启用简单 Levenshtein 模糊匹配（默认 false，只做归一化 exact/alias/token）。' },
    minScore: { type: 'number', description: 'fuzzy 匹配的最低相似度，0–1（默认 0.85）；不影响 exact/normalized/alias/token。' },
    generatedAt: { type: 'string', description: '可选：覆盖审计时间（ISO 8601，仅用于测试/复现；缺省取当前 UTC 时间）。' },
  },
}

const PARAMETERS_SCHEMA = {
  type: 'object',
  required: ['list', 'queries'],
  properties: {
    list: LIST_PARAM_SCHEMA,
    queries: { type: 'array', items: QUERY_PARAM_SCHEMA, description: '查询列表（必填，非空）。' },
    options: OPTIONS_PARAM_SCHEMA,
    format: { type: 'string', enum: ['markdown', 'json'], description: '输出格式：markdown（默认，含 Markdown 报告）或 json。' },
  },
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function errorText(error) {
  return String(error?.message ?? error)
}

function inputObject(args) {
  return args !== null && typeof args === 'object' && !Array.isArray(args) ? args : {}
}

function runScreen(input) {
  const format = input.format === undefined || input.format === null ? 'markdown' : input.format
  if (format !== 'markdown' && format !== 'json') {
    return { ok: false, error: 'format must be "markdown" or "json"' }
  }
  const result = screenSanctions({
    list: input.list,
    queries: input.queries,
    options: input.options,
  })
  if (result.ok !== true) return result
  if (format === 'markdown') {
    return { ...result, format, markdown: renderMarkdown(result) }
  }
  return { ...result, format }
}

// ---------------------------------------------------------------------------
// Tool
// ---------------------------------------------------------------------------

function mergeSignals(fiberSignal, execSignal) {
  const signals = [fiberSignal, execSignal].filter(Boolean)
  if (signals.length === 0) return undefined
  if (signals.length === 1) return signals[0]
  return typeof AbortSignal.any === 'function' ? AbortSignal.any(signals) : signals[0]
}

function makeScreenTool(fiberSignal) {
  return {
    name: 'sanctions_screen',
    description: [
      '制裁/受限清单名称预检（dsh-sanctions）：对用户提供的清单条目（name/aliases）与查询名称做离线、确定性的归一化匹配，返回名称候选命中、误报复核提示与清单审计信息。',
      '',
      '仅做名称预检：不联网、不内置/不抓取任何官方清单，不构成法律、制裁或出口管制合规结论；清单数据、版本与官方来源由调用方提供并自行核实。',
      '默认 fuzzy=false，只做归一化 exact、alias 与全 token 包含（query 是 entry 的子集）；options.fuzzy=true 时启用简单 Levenshtein 模糊匹配（minScore 默认 0.85，仅作用于 fuzzy）。',
      '每次查询都会返回 finding（未匹配时 matchType="none"）；hints 提示同名异国/异 program、常见普通词/单字、多个候选、相似度接近阈值等误报风险，不等于制裁命中。',
      'format=markdown（默认）返回 Markdown 预检报告；format=json 返回结构化 JSON。输入不落盘、不写日志；仅回显必要的查询名称与命中条目信息。',
    ].join('\n'),
    isConcurrencySafe: () => true,
    parameters: PARAMETERS_SCHEMA,
    output: {
      schema: OUTPUT_SCHEMA,
      render(_args, value) {
        if (value === null || typeof value !== 'object' || value.ok !== true) {
          const message = value !== null && typeof value === 'object' && typeof value.error === 'string'
            ? value.error
            : 'unknown error'
          return [{ type: 'text', text: `sanctions_screen failed: ${message}` }]
        }
        if (value.format === 'json') {
          return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
        }
        if (typeof value.markdown === 'string') {
          return [{ type: 'text', text: value.markdown }]
        }
        return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
      },
    },
    async execute(args, exec) {
      try {
        const signal = mergeSignals(fiberSignal, exec?.signal)
        if (signal?.aborted) return { ok: false, error: 'sanctions_screen aborted' }
        return runScreen(inputObject(args))
      } catch (error) {
        return { ok: false, error: errorText(error) }
      }
    },
  }
}

// ---------------------------------------------------------------------------
// Cordis plugin entry
// ---------------------------------------------------------------------------

/**
 * Apply the dsh-sanctions bundle row.
 * @param {object} ctx Cordis host plugin context (requires `tools`)
 */
export function apply(ctx) {
  const fiberSignal = ctx?.fiber?.signal
  if (fiberSignal?.aborted) return
  const tool = makeScreenTool(fiberSignal)
  ctx.effect(() => {
    const dispose = ctx.tools.register(tool)
    return () => {
      if (typeof dispose === 'function') dispose()
    }
  }, 'dsh-sanctions: sanctions_screen tool')
}
