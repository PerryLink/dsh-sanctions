import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { apply, inject, name, TOOL_NAMES } from '../index.js'
import { ALGORITHM_VERSION, DEFAULT_MIN_SCORE, HINT_CODES } from '../lib/sanctions.mjs'

// Mirrors the DSH enforced JSON Schema subset: one scalar type per node,
// object properties/required/boolean additionalProperties, array items,
// scalar enum/const and exact-one oneOf. Any schema drift fails here.
const SUPPORTED_SCHEMA_KEYS = new Set([
  'type', 'oneOf', 'properties', 'required', 'additionalProperties', 'items',
  'enum', 'const', 'description', 'title', 'default', 'examples',
])
const SCALAR_TYPES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'])

function assertSupportedSchema(schema, path = 'schema') {
  assert.ok(schema !== null && typeof schema === 'object' && !Array.isArray(schema), `${path} must be an object`)
  for (const key of Object.keys(schema)) {
    assert.ok(SUPPORTED_SCHEMA_KEYS.has(key), `${path} uses unsupported keyword "${key}"`)
  }
  if (schema.type !== undefined) {
    assert.ok(SCALAR_TYPES.has(schema.type), `${path}.type must be one scalar type`)
  }
  if (schema.oneOf !== undefined) {
    assert.ok(Array.isArray(schema.oneOf) && schema.oneOf.length >= 2, `${path}.oneOf needs at least two branches`)
    schema.oneOf.forEach((branch, index) => assertSupportedSchema(branch, `${path}.oneOf[${index}]`))
  }
  if (schema.properties !== undefined) {
    assert.equal(schema.type, 'object', `${path}.properties requires type object`)
    for (const [key, child] of Object.entries(schema.properties)) {
      assertSupportedSchema(child, `${path}.properties.${key}`)
    }
  }
  if (schema.items !== undefined) {
    assert.equal(schema.type, 'array', `${path}.items requires type array`)
    assertSupportedSchema(schema.items, `${path}.items`)
  }
  if (schema.required !== undefined) {
    assert.ok(Array.isArray(schema.required))
    for (const key of schema.required) {
      assert.ok(schema.properties && key in schema.properties, `${path}.required names undeclared property "${key}"`)
    }
  }
  if (schema.additionalProperties !== undefined) {
    assert.equal(typeof schema.additionalProperties, 'boolean', `${path}.additionalProperties must be a boolean`)
  }
  if (schema.enum !== undefined) {
    assert.ok(Array.isArray(schema.enum) && schema.enum.length > 0)
    for (const item of schema.enum) {
      assert.ok(item === null || ['string', 'number', 'boolean'].includes(typeof item), `${path}.enum must be scalar`)
    }
  }
}

function validateValue(schema, value, path = 'value') {
  if (schema.oneOf !== undefined) {
    let matched = 0
    for (const branch of schema.oneOf) {
      try {
        validateValue(branch, value, path)
        matched += 1
      } catch { /* try the next branch */ }
    }
    assert.equal(matched, 1, `${path} must match exactly one oneOf branch`)
    return
  }
  if (schema.enum !== undefined) assert.ok(schema.enum.includes(value), `${path} must be one of ${JSON.stringify(schema.enum)}`)
  if (schema.const !== undefined) assert.deepEqual(value, schema.const, `${path} must equal const`)
  if (schema.type !== undefined) {
    switch (schema.type) {
      case 'object':
        assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value), `${path} must be an object`)
        break
      case 'array':
        assert.ok(Array.isArray(value), `${path} must be an array`)
        break
      case 'string':
        assert.equal(typeof value, 'string', `${path} must be a string`)
        break
      case 'integer':
        assert.ok(Number.isInteger(value), `${path} must be an integer`)
        break
      case 'number':
        assert.ok(typeof value === 'number' && Number.isFinite(value), `${path} must be a number`)
        break
      case 'boolean':
        assert.equal(typeof value, 'boolean', `${path} must be a boolean`)
        break
      case 'null':
        assert.equal(value, null, `${path} must be null`)
        break
      default:
        assert.fail(`${path} has unknown type ${schema.type}`)
    }
  }
  if (schema.type === 'object') {
    if (schema.required) {
      for (const key of schema.required) assert.ok(key in value, `${path}.${key} is required`)
    }
    if (schema.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        assert.ok(schema.properties && key in schema.properties, `${path}.${key} is not declared`)
      }
    }
    if (schema.properties) {
      for (const [key, child] of Object.entries(schema.properties)) {
        if (key in value && value[key] !== undefined) validateValue(child, value[key], `${path}.${key}`)
      }
    }
  }
  if (schema.type === 'array' && schema.items) {
    value.forEach((item, index) => validateValue(schema.items, item, `${path}[${index}]`))
  }
}

function mockContext() {
  const tools = new Map()
  const provided = new Map()
  const effects = []
  const ctx = {
    tools: {
      register(tool) {
        tools.set(tool.name, tool)
        return () => { tools.delete(tool.name) }
      },
    },
    provide(serviceName, value) {
      provided.set(serviceName, value)
      return () => { provided.delete(serviceName) }
    },
    effect(fn, label) {
      const cleanup = fn()
      effects.push({ label, cleanup })
      return () => { if (typeof cleanup === 'function') cleanup() }
    },
  }
  return { ctx, tools, provided, effects }
}

function setup() {
  const mock = mockContext()
  apply(mock.ctx)
  return mock
}

async function callTool(tool, args = {}) {
  assertSupportedSchema(tool.parameters, `${tool.name}.parameters`)
  assertSupportedSchema(tool.output.schema, `${tool.name}.output.schema`)
  assert.equal(typeof tool.description, 'string')
  const value = await tool.execute(args, {})
  assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value), `${tool.name} output must be an object`)
  validateValue(tool.output.schema, value)
  const blocks = tool.output.render(args, value)
  assert.ok(Array.isArray(blocks) && blocks.length > 0, `${tool.name} render must return content blocks`)
  for (const block of blocks) assert.equal(block.type, 'text')
  const text = blocks.map((block) => block.text).join('\n')
  assert.equal(typeof text, 'string')
  return { value, text }
}

const LIST = {
  name: '用户自建示例清单（非官方）',
  version: '2026-12-01',
  source: 'https://example.invalid/list.json',
  entries: [
    { id: 'e1', name: 'Acme Trading Ltd', aliases: ['Acme Global International'], country: 'Iran', program: 'SDN' },
    { id: 'e2', name: 'Northwind Logistics Co., Ltd.', aliases: ['NW Logistics'], country: 'Syldavia', program: 'EU' },
  ],
}
const QUERIES = [
  { id: 'q-exact', name: 'Acme Trading Ltd', country: 'Iran', entityType: 'company' },
  { id: 'q-mismatch', name: 'Northwind Logistics', country: 'United Arab Emirates' },
  { id: 'q-none', name: 'Zephyr Quantum Widgets' },
]
const GENERATED_AT = '2026-12-14T00:00:00Z'
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/

test('apply registers sanctions_screen, provides no service, and cleans up', () => {
  const mock = setup()
  assert.equal(name, 'dsh-sanctions')
  assert.deepEqual(inject, ['tools'])
  assert.deepEqual([...TOOL_NAMES], ['sanctions_screen'])
  assert.equal(mock.provided.size, 0)
  assert.deepEqual([...mock.tools.keys()], ['sanctions_screen'])
  assert.equal(mock.effects.length, 1)
  assert.match(mock.effects[0].label, /dsh-sanctions/)

  const tool = mock.tools.get('sanctions_screen')
  assert.equal(typeof tool.description, 'string')
  assert.ok(tool.description.length > 80)
  assert.match(tool.description, /不构成/)
  assert.match(tool.description, /不联网/)
  assert.match(tool.description, /Levenshtein/)
  assertSupportedSchema(tool.parameters, 'sanctions_screen.parameters')
  assertSupportedSchema(tool.output.schema, 'sanctions_screen.output.schema')
  assert.equal(typeof tool.output.render, 'function')
  assert.equal(typeof tool.execute, 'function')

  mock.effects[0].cleanup()
  assert.equal(mock.tools.size, 0)
})

test('sanctions_screen returns Markdown by default with structured fields and audit metadata', async () => {
  const mock = setup()
  const tool = mock.tools.get('sanctions_screen')
  const { value, text } = await callTool(tool, {
    list: LIST,
    queries: QUERIES,
    options: { generatedAt: GENERATED_AT },
  })

  assert.equal(value.ok, true)
  assert.equal(value.format, 'markdown')
  assert.equal(value.findings.length, 3)
  assert.deepEqual(value.summary, { queries: 3, matched: 2, noMatch: 1 })
  assert.deepEqual(value.list, { name: LIST.name, version: LIST.version, entryCount: 2 })
  assert.equal(value.audit.name, LIST.name)
  assert.equal(value.audit.version, LIST.version)
  assert.equal(value.audit.source, LIST.source)
  assert.equal(value.audit.generatedAt, '2026-12-14T00:00:00.000Z')
  assert.equal(value.audit.algorithmVersion, ALGORITHM_VERSION)
  assert.deepEqual(value.audit.options, { fuzzy: false, minScore: DEFAULT_MIN_SCORE })

  assert.equal(value.findings[0].matchType, 'exact')
  assert.equal(value.findings[0].matchedEntryId, 'e1')
  assert.equal(value.findings[1].matchType, 'normalized')
  assert.ok(value.findings[1].hints.some((hint) => hint.code === HINT_CODES.COUNTRY_MISMATCH))
  assert.equal(value.findings[2].matched, false)
  assert.equal(value.findings[2].matchType, 'none')

  assert.equal(typeof value.markdown, 'string')
  assert.equal(text, value.markdown)
  assert.match(text, /^# 制裁\/受限清单名称预检报告（dsh-sanctions）/)
  assert.match(text, /不构成法律、制裁、出口管制或任何合规结论/)
  assert.match(text, /## 清单与审计/)
  assert.match(text, /生成时间（UTC）：`2026-12-14T00:00:00\.000Z`/)
  assert.match(text, /## 有候选匹配（2）/)
  assert.match(text, /## 未匹配（1）/)
  assert.match(text, /Northwind Logistics Co\., Ltd\./)
  assert.match(text, /country-mismatch/)
  assert.match(text, /Zephyr Quantum Widgets/)
  assert.equal(text.includes('不联网抓取清单、不内置官方清单'), true)
})

test('format=json returns structured JSON without markdown and the rendered text matches it', async () => {
  const mock = setup()
  const tool = mock.tools.get('sanctions_screen')
  const { value, text } = await callTool(tool, {
    list: LIST,
    queries: QUERIES,
    options: { generatedAt: GENERATED_AT, fuzzy: true, minScore: 0.9 },
    format: 'json',
  })

  assert.equal(value.ok, true)
  assert.equal(value.format, 'json')
  assert.equal('markdown' in value, false)
  assert.deepEqual(JSON.parse(text), value)
  assert.deepEqual(value.audit.options, { fuzzy: true, minScore: 0.9 })
  assert.equal(value.audit.generatedAt, '2026-12-14T00:00:00.000Z')
  assert.deepEqual(value.summary, { queries: 3, matched: 2, noMatch: 1 })
})

test('generatedAt is injectable for deterministic output; default time is current UTC', async () => {
  const mock = setup()
  const tool = mock.tools.get('sanctions_screen')
  const args = {
    list: LIST,
    queries: QUERIES,
    options: { generatedAt: GENERATED_AT },
    format: 'json',
  }
  const first = await callTool(tool, args)
  const second = await callTool(tool, args)
  assert.deepEqual(first.value, second.value)
  assert.equal(first.text, second.text)
  assert.equal(first.value.audit.generatedAt, '2026-12-14T00:00:00.000Z')

  const live = await callTool(tool, { list: LIST, queries: QUERIES, format: 'json' })
  assert.equal(live.value.ok, true)
  assert.match(live.value.audit.generatedAt, ISO_UTC)
  assert.ok(Math.abs(Date.parse(live.value.audit.generatedAt) - Date.now()) < 60_000)
})

test('validation failures return {ok:false,error} envelopes and never throw to the host', async () => {
  const mock = setup()
  const tool = mock.tools.get('sanctions_screen')
  const validEntry = [{ name: 'Acme Trading Ltd', country: 'Iran' }]
  const validQuery = [{ name: 'Acme Trading Ltd', country: 'Iran' }]
  const cases = [
    [{ list: { entries: validEntry }, queries: validQuery }, /list\.version is required/],
    [{ list: { version: '1', entries: [] }, queries: validQuery }, /list\.entries must be a non-empty array/],
    [{ list: { version: '1', entries: validEntry }, queries: [] }, /queries must be a non-empty array/],
    [{ list: { version: '1', entries: validEntry }, queries: [{ name: 42 }] }, /queries\[0\]\.name must be a string/],
    [{ list: 'bad', queries: validQuery }, /list must be an object/],
    [{ list: { version: '1', entries: [{ name: 'Acme' }] }, queries: [{ name: 'Acme' }], options: { fuzzy: 'yes' } }, /options\.fuzzy must be a boolean/],
    [{ list: { version: '1', entries: [{ name: 'Acme' }] }, queries: [{ name: 'Acme' }], options: { generatedAt: 'nope' } }, /generatedAt must be a valid ISO 8601 date string/],
    [{ list: { version: '1', entries: [{ name: 'Acme' }] }, queries: [{ name: 'Acme' }], format: 'xml' }, /format must be "markdown" or "json"/],
    [{}, /list is required/],
    [null, /list is required/],
    [[], /list is required/],
    ['x', /list is required/],
  ]
  for (const [args, pattern] of cases) {
    let result
    await assert.doesNotReject(async () => { result = await callTool(tool, args) }, `args ${JSON.stringify(args)} must not reject`)
    assert.equal(result.value.ok, false)
    assert.equal(typeof result.value.error, 'string')
    assert.match(result.value.error, pattern)
    assert.equal('findings' in result.value, false)
    assert.match(result.text, /^sanctions_screen failed: /)
  }
})

test('unmatched list entries and aliases are not echoed through the tool', async () => {
  const mock = setup()
  const tool = mock.tools.get('sanctions_screen')
  const listWithSecret = {
    ...LIST,
    entries: [
      ...LIST.entries,
      { id: 'e9', name: 'Secret Unmatched Entity LLC', aliases: ['Secret Alias'], country: 'Ruritania' },
    ],
  }
  const { value, text } = await callTool(tool, {
    list: listWithSecret,
    queries: [{ id: 'q1', name: 'Acme Trading Ltd', country: 'Iran' }],
    options: { generatedAt: GENERATED_AT },
    format: 'json',
  })
  assert.equal(value.ok, true)
  assert.equal(value.list.entryCount, 3)
  assert.equal(text.includes('Secret'), false)
  assert.equal(text.includes('Secret Alias'), false)
  assert.equal(JSON.parse(text).list.entryCount, 3)
})

test('manifest, exports, bundle patch, files and README claims are coherent', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.name, 'dsh-sanctions')
  assert.equal(pkg.version, '0.1.5')
  assert.equal(pkg.license, 'Apache-2.0')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.main, './index.js')
  assert.deepEqual(pkg.exports, {
    '.': './index.js',
    './lib/sanctions.mjs': './lib/sanctions.mjs',
    './locale/*.json': './locale/*.json',
    './icon': './icon.svg',
    './package.json': './package.json',
  })
  assert.deepEqual(pkg.dsh, { manifestVersion: 1, bundle: { patch: './cordis.patch.yml' }, capabilities: ['tools:register'] })
  assert.equal(pkg.engines.node, '>=24.9.0 <25 || >=26.13.1')
  assert.equal(pkg.engines.dsh, '>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0')
  assert.match(pkg.scripts.test, /node --test/)
  assert.match(pkg.scripts.check, /node --test/)
  // Zero runtime dependencies (and no dev/peer deps needed for node --test).
  assert.equal(pkg.dependencies, undefined)
  assert.equal(pkg.devDependencies, undefined)
  assert.equal(pkg.peerDependencies, undefined)

  const files = [
    'package.json', 'index.js', 'lib/sanctions.mjs', 'cordis.patch.yml',
    'README.md', 'LICENSE', 'tests/sanctions.test.mjs', 'tests/plugin.test.mjs',
  ]
  for (const file of files) {
    assert.ok(existsSync(fileURLToPath(new URL(`../${file}`, import.meta.url))), `${file} must exist`)
  }
  for (const file of pkg.files) {
    if (file.includes('*')) {
      const [dir, pattern] = file.split('/')
      const matcher = new RegExp(`^${pattern.replaceAll('.', '\\.').replaceAll('*', '.*')}$`)
      const names = readdirSync(fileURLToPath(new URL(`../${dir}`, import.meta.url)))
      assert.ok(names.some((name) => matcher.test(name)), `package.json files glob ${file} must match at least one file`)
    } else {
      assert.ok(existsSync(fileURLToPath(new URL(`../${file}`, import.meta.url))), `package.json files entry ${file} must exist`)
    }
  }

  const patch = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.match(patch, /id: perrylink-sanctions/)
  assert.match(patch, /name: dsh-sanctions/)
  assert.match(patch, /- insert:/)

  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8')
  const readmeEn = await readFile(new URL('../README-en.md', import.meta.url), 'utf8')
  const docs = readme + '\n' + readmeEn
  const requiredClaims = [
    /not affiliated with DeepSeek/i,
    /不构成/,
    /不联网/,
    /官方原文|官方来源|official source/i,
    /归一化/,
    /公司后缀/,
    /Levenshtein/,
    /误报复核|误报/,
    /审计/,
    /用户提供/,
    /name-screen-1/,
    /不内置/,
  ]
  for (const pattern of requiredClaims) {
    assert.match(docs, pattern, `README must document ${pattern}`)
  }
})
