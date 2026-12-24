import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  estimateCost,
  resolvePrice,
  isPeakAt,
  normalizeModelName,
  normalizeUsage,
  PRICE_VERSION,
  peakInfo,
} from '../lib/pricing.js'
import { DEFAULT_POLL, normalizePoll } from '../index.js'
import {
  addDays,
  appendCall,
  localDayKey,
  readCalls,
  resolvePaths,
  summarize,
} from '../lib/store.js'
import { formatSummary } from '../lib/format.js'
import { accountCall, apply, REPORT_ROUTE, TURN_ROUTE, BALANCE_ROUTE, PLATFORM_ROUTE } from '../index.js'

const USAGE = { inputTokens: 217666, outputTokens: 53589, cacheReadTokens: 3950720 }
const OFFPEAK = Date.parse('2026-12-24T05:00:00Z') // Beijing 13:00, Thursday
const PEAK = Date.parse('2026-12-24T02:00:00Z') // Beijing 10:00, Thursday

function near(actual, expected, eps = 1e-9) {
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${expected}, got ${actual}`)
}

test('normalizePoll: defaults, overrides and clamps', () => {
  assert.deepEqual(normalizePoll(undefined), DEFAULT_POLL)
  assert.deepEqual(normalizePoll({ reportSeconds: 20, balanceSeconds: 180, platformSeconds: 600 }), {
    reportSeconds: 20, balanceSeconds: 180, platformSeconds: 600,
  })
  assert.deepEqual(normalizePoll({ reportSeconds: 1, balanceSeconds: 5, platformSeconds: 10 }), {
    reportSeconds: 10, balanceSeconds: 30, platformSeconds: 60,
  })
  assert.deepEqual(normalizePoll({ reportSeconds: 'abc' }), DEFAULT_POLL)
})

test('normalizeModelName strips provider prefixes', () => {
  assert.equal(normalizeModelName('deepseek-account:deepseek-flash'), 'deepseek-flash')
  assert.equal(normalizeModelName('deepseek/deepseek-v4-pro'), 'deepseek-v4-pro')
  assert.equal(normalizeModelName('  DeepSeek-Flash '), 'deepseek-flash')
  assert.equal(normalizeModelName(null), '')
})

test('normalizeUsage keeps positive finite buckets', () => {
  assert.deepEqual(normalizeUsage({ inputTokens: 10, outputTokens: -3, cacheReadTokens: '5', cacheWriteTokens: null }), {
    input: 10, output: 0, cacheRead: 5, cacheWrite: 0, reasoning: 0,
  })
})

test('DeepSeek Flash official CNY price: off-peak formula', () => {
  const r = estimateCost(USAGE, 'deepseek-flash', { provider: 'deepseek-account', atMs: OFFPEAK })
  assert.equal(r.priced, true)
  assert.equal(r.tier, 'offPeak')
  assert.equal(r.version, PRICE_VERSION)
  assert.equal(r.rates.cacheHit, 0.02)
  assert.equal(r.rates.cacheMiss, 1)
  assert.equal(r.rates.output, 4)
  // 217666*1 + 53589*4 + 3950720*0.02 = 511036.4 -> /1e6
  near(r.costCny, 0.5110364)
})

test('DeepSeek Flash peak is double and chosen by request start time', () => {
  const r = estimateCost(USAGE, 'deepseek-flash', { provider: 'deepseek-account', atMs: PEAK })
  assert.equal(r.tier, 'peak')
  assert.equal(r.rates.cacheHit, 0.04)
  assert.equal(r.rates.cacheMiss, 2)
  assert.equal(r.rates.output, 8)
  near(r.costCny, 1.0220728)
})

test('weekends and configured holidays are off-peak all day', () => {
  const saturday = Date.parse('2026-12-26T02:00:00Z') // Beijing Saturday 10:00
  const sunday = Date.parse('2026-12-27T02:00:00Z') // Beijing Sunday 10:00
  const holiday = Date.parse('2026-10-01T02:00:00Z') // Beijing National Day 10:00
  assert.equal(isPeakAt(saturday), false)
  assert.equal(isPeakAt(sunday), false)
  assert.equal(isPeakAt(holiday), false)
  assert.equal(estimateCost(USAGE, 'deepseek-flash', { provider: 'deepseek-account', atMs: saturday }).tier, 'offPeak')
  assert.equal(estimateCost(USAGE, 'deepseek-flash', { provider: 'deepseek-account', atMs: holiday }).tier, 'offPeak')
})

test('price eras: legacy base, August schedule, September schedule', () => {
  const legacy = estimateCost(USAGE, 'deepseek-flash', { provider: 'deepseek-account', atMs: Date.parse('2026-08-01T02:00:00Z') })
  assert.equal(legacy.tier, 'legacyBase')
  near(legacy.costCny, 0.4038584) // 217666*1 + 53589*2 + 3950720*0.02

  const augPeak = estimateCost(USAGE, 'deepseek-flash', { provider: 'deepseek-account', atMs: Date.parse('2026-09-01T02:00:00Z') })
  assert.equal(augPeak.tier, 'peak-aug')
  assert.equal(augPeak.version, 'cny-deepseek-2026-08')
  near(augPeak.costCny, 1.530371) // 217666*3 + 53589*9 + 3950720*0.10
})

test('Pro keeps its own price table', () => {
  const off = estimateCost(USAGE, 'deepseek-v4-pro', { provider: 'deepseek-official', atMs: OFFPEAK })
  assert.equal(off.tier, 'offPeak')
  near(off.costCny, 2.2955565)
  const peak = estimateCost(USAGE, 'deepseek-v4-pro', { provider: 'deepseek-official', atMs: PEAK })
  assert.equal(peak.tier, 'peak')
  near(peak.costCny, 4.591113)
  assert.equal(off.pricedModel, 'deepseek-v4-pro')
})

test('aliases resolve to Flash family', () => {
  for (const id of ['deepseek-flash', 'deepseek-v4.1-flash', 'deepseek-v4-flash', 'deepseek-v4-flash-vision-exp']) {
    const r = estimateCost(USAGE, id, { provider: 'deepseek-account', atMs: OFFPEAK })
    assert.equal(r.priced, true, id)
    near(r.costCny, 0.5110364)
    assert.equal(r.family, 'flash')
  }
})

test('unknown model or non-DeepSeek provider is recorded but unpriced', () => {
  const unknown = estimateCost(USAGE, 'gpt-6', { provider: 'deepseek-account', atMs: OFFPEAK })
  assert.equal(unknown.priced, false)
  assert.equal(unknown.costCny, 0)
  assert.equal(unknown.reason, 'unknown-model')
  assert.equal(unknown.usage.input, 217666)

  const other = estimateCost(USAGE, 'deepseek-flash', { provider: 'openrouter', atMs: OFFPEAK })
  assert.equal(other.priced, false)
  assert.equal(other.reason, 'unsupported-provider')
})

test('peakEnabled=false and per-model overrides', () => {
  const off = resolvePrice('deepseek-flash', { provider: 'deepseek-account', atMs: PEAK, peakEnabled: false })
  assert.equal(off.tier, 'offPeak')

  const overridden = estimateCost({ inputTokens: 1_000_000 }, 'deepseek-flash', {
    provider: 'deepseek-account', atMs: OFFPEAK,
    models: { 'deepseek-flash': { cacheHit: 0.01, cacheMiss: 0.5, output: 2 } },
  })
  assert.equal(overridden.version, 'user-override')
  near(overridden.costCny, 0.5)

  const overriddenPeak = estimateCost({ inputTokens: 1_000_000 }, 'deepseek-flash', {
    provider: 'deepseek-account', atMs: PEAK,
    models: { 'deepseek-flash': { cacheHit: 0.01, cacheMiss: 0.5, output: 2 } },
  })
  assert.equal(overriddenPeak.tier, 'override-peak')
  near(overriddenPeak.costCny, 1.0)

  const explicitPeak = estimateCost({ inputTokens: 1_000_000 }, 'deepseek-flash', {
    provider: 'deepseek-account', atMs: PEAK,
    models: { 'deepseek-flash': { cacheHit: 0.01, cacheMiss: 0.5, output: 2, peak: { cacheHit: 0.02, cacheMiss: 1, output: 4 } } },
  })
  near(explicitPeak.costCny, 1.0)
})

test('peakInfo reports phase, next switch and weekend off-peak', () => {
  const off = peakInfo(OFFPEAK)
  assert.equal(off.enabled, true)
  assert.equal(off.phase, 'offPeak')
  assert.equal(off.nextPhase, 'peak')
  assert.equal(off.nextChangeAt, Date.parse('2026-12-24T06:00:00Z')) // Beijing 14:00
  assert.equal(off.prevChangeAt, Date.parse('2026-12-24T04:00:00Z')) // Beijing 12:00

  const peak = peakInfo(PEAK)
  assert.equal(peak.phase, 'peak')
  assert.equal(peak.nextPhase, 'offPeak')
  assert.equal(peak.nextChangeAt, Date.parse('2026-12-24T04:00:00Z')) // Beijing 12:00
  assert.equal(peak.prevChangeAt, Date.parse('2026-12-24T01:00:00Z')) // Beijing 09:00

  const saturday = peakInfo(Date.parse('2026-12-26T02:00:00Z'))
  assert.equal(saturday.phase, 'offPeak')
  assert.equal(saturday.weekend, true)
  assert.equal(saturday.nextChangeAt, Date.parse('2026-12-28T01:00:00Z')) // Monday 09:00 Beijing
  assert.equal(saturday.nextPhase, 'peak')

  assert.deepEqual(peakInfo(OFFPEAK, { peakEnabled: false }), {
    enabled: false, phase: 'offPeak', weekend: false, holiday: false, prevChangeAt: null, nextChangeAt: null, nextPhase: null,
  })
})

test('summarize includes peak state and filters by turn number', () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-cost-lite-'))
  try {
    const paths = resolvePaths({ DSH_HOME: home })
    const pricing = { peakEnabled: true, models: {} }
    accountCall({ paths, pricing, usage: USAGE, meta: { model: 'deepseek-flash', provider: 'deepseek-account', sessionId: 's1', turn: 1, step: 1, atMs: OFFPEAK } })
    accountCall({ paths, pricing, usage: { inputTokens: 1_000_000 }, meta: { model: 'deepseek-flash', provider: 'deepseek-account', sessionId: 's1', turn: 2, step: 1, atMs: OFFPEAK } })
    const calls = readCalls(paths)
    const all = summarize(calls, { period: 'total', now: OFFPEAK, sessionId: 's1' })
    assert.equal(all.calls, 2)
    assert.equal(all.peak.phase, 'offPeak')
    const localHour = String(new Date(OFFPEAK).getHours()).padStart(2, '0')
    assert.equal(all.byHour[localHour].calls, 2)
    const turn2 = summarize(calls, { period: 'total', now: OFFPEAK, sessionId: 's1', turn: 2 })
    assert.equal(turn2.calls, 1)
    assert.equal(turn2.turn, 2)
    near(turn2.costCny, 1.0)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('append-only store: day files, filtering and aggregation', () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-cost-lite-'))
  try {
    const paths = resolvePaths({ DSH_HOME: home })
    const pricing = { peakEnabled: true, models: {} }
    const now = OFFPEAK
    const today = localDayKey(now)
    const threeDaysAgo = now - 3 * 86_400_000
    const tenDaysAgo = now - 10 * 86_400_000

    accountCall({ paths, pricing, usage: USAGE, meta: { model: 'deepseek-flash', provider: 'deepseek-account', sessionId: 's1', atMs: now } })
    accountCall({ paths, pricing, usage: { inputTokens: 1_000_000 }, meta: { model: 'deepseek-flash', provider: 'deepseek-account', sessionId: 's2', atMs: threeDaysAgo } })
    accountCall({ paths, pricing, usage: USAGE, meta: { model: 'unknown-model', provider: 'openrouter', sessionId: 's3', atMs: tenDaysAgo } })

    const calls = readCalls(paths)
    assert.equal(calls.length, 3)

    const todayReport = summarize(calls, { period: 'today', now })
    assert.equal(todayReport.calls, 1)
    near(todayReport.costCny, 0.5110364)
    assert.deepEqual(Object.keys(todayReport.byModel), ['deepseek-flash'])

    const week = summarize(calls, { period: '7d', now })
    assert.equal(week.calls, 2)
    assert.equal(week.range.fromDay, addDays(today, -6))
    assert.equal(week.range.toDay, today)

    const total = summarize(calls, { period: 'total', now })
    assert.equal(total.calls, 3)
    assert.equal(total.unpricedCalls, 1)
    assert.equal(total.bySession.s3.unpricedCalls, 1)

    const onlyS2 = summarize(calls, { period: 'total', now, sessionId: 's2' })
    assert.equal(onlyS2.calls, 1)
    near(onlyS2.costCny, 1.0)

    // Torn/malformed lines are ignored rather than breaking the report.
    appendCall(paths, { day: 'not-a-day' })
    const fileCount = readCalls(paths).length
    assert.equal(fileCount, 3)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('formatSummary renders money, tokens and unpriced warning', () => {
  const text = formatSummary({
    period: 'today', today: '2026-12-24', calls: 2, unpricedCalls: 1, costCny: 0.5110364,
    usage: { input: 217666, output: 53589, cacheRead: 3950720, cacheWrite: 0 },
    byModel: { 'deepseek-flash': { calls: 1, unpricedCalls: 0, costCny: 0.5110364, usage: { input: 217666, output: 53589, cacheRead: 3950720 } } },
    bySession: { s1: { calls: 1, costCny: 0.5110364 } },
  })
  assert.match(text, /DSH Cost Lite · 今日/)
  assert.match(text, /¥0\.5110/)
  assert.match(text, /未定价/)
  assert.match(text, /1 次调用未定价/)
  assert.match(text, /不等于官方账单/)
})

function makeCtx() {
  const handlers = new Map()
  const routes = new Map()
  let tool = null
  const ctx = {
    on(event, fn) { handlers.set(event, fn) },
    tools: { register(t) { tool = t } },
    inject(names, cb) {
      if (names.includes('webServer')) {
        cb({
          webServer: { register(r) { routes.set(r.path, r); return () => {} } },
          effect(fn) { fn() },
        })
      }
    },
    get(name) {
      if (name === 'deepseekAccount') {
        return {
          async getPlatformSession() {
            return { token: 'test-grant', origin: 'https://platform.deepseek.com', requestHeaders: { 'x-client-platform': 'desktop-mac' } }
          },
          async getBalance() {
            return {
              status: 'ready',
              value: [{ currency: 'CNY', balance: '46.84' }],
              bonusWallets: [{ currency: 'CNY', balance: '0.10' }],
            }
          },
        }
      }
      return undefined
    },
  }
  return { ctx, handlers, getTool: () => tool, getRoute: (path = REPORT_ROUTE) => routes.get(path) }
}

test('apply: llm/stream usage is priced, written, and reported by tool + HTTP route', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-cost-lite-'))
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const { ctx, handlers, getTool, getRoute } = makeCtx()
    apply(ctx)
    const tool = getTool()
    const route = getRoute()
    assert.equal(tool.name, 'cost_lite_report')
    assert.equal(route.path, REPORT_ROUTE)

    const stream = handlers.get('llm/stream')
    assert.equal(typeof stream, 'function')
    const options = { model: 'deepseek-flash', provider: 'deepseek-account', sessionId: 'sess-a' }
    const source = () => (async function* () {
      yield { type: 'text', text: 'hello' }
      yield { type: 'usage', usage: USAGE }
      yield { type: 'finish', replayState: { response: { responseModel: 'deepseek-flash' } } }
    })()
    const chunks = []
    for await (const chunk of stream(options, source)) chunks.push(chunk)
    assert.equal(chunks.length, 3)
    assert.equal(chunks[1].type, 'usage')

    const paths = resolvePaths({ DSH_HOME: home })
    const calls = readCalls(paths)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].sessionId, 'sess-a')
    assert.equal(calls[0].tier, 'offPeak')
    assert.equal(calls[0].priced, true)
    near(calls[0].costCny, 0.5110364)

    const summary = await tool.execute({ period: 'today' })
    assert.equal(summary.calls, 1)
    near(summary.costCny, 0.5110364)
    assert.deepEqual(summary.poll, DEFAULT_POLL)
    assert.match(tool.output.render({}, summary)[0].text, /¥0\.5110/)

    let status = 0
    let body = ''
    await new Promise(resolve => {
      route.handler({ method: 'GET', url: `${REPORT_ROUTE}?period=today` }, {
        writeHead(code) { status = code },
        end(text) { body = text; resolve() },
      })
    })
    assert.equal(status, 200)
    const parsed = JSON.parse(body)
    assert.equal(parsed.ok, true)
    assert.equal(parsed.calls, 1)
    near(parsed.costCny, 0.5110364)

    let badStatus = 0
    route.handler({ method: 'POST', url: REPORT_ROUTE }, { writeHead(code) { badStatus = code }, end() {} })
    assert.equal(badStatus, 405)
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
    rmSync(home, { recursive: true, force: true })
  }
})

test('apply: assistant/message fallback bills a step exactly once when the stream has no usage', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-cost-lite-'))
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const { ctx, handlers } = makeCtx()
    apply(ctx)
    const stream = handlers.get('llm/stream')
    const sessionEvent = handlers.get('session/event')
    const session = { id: 'sess-b' }
    const now = Date.now()

    sessionEvent(session, { type: 'step/start', data: { turn: 1, step: 1 }, time: now - 1000 })
    const source = () => (async function* () { yield { type: 'text', text: 'no usage chunk' } })()
    for await (const _ of stream({ model: 'deepseek-flash', provider: 'deepseek-account', sessionId: 'sess-b' }, source)) { /* drain */ }

    const message = {
      type: 'assistant/message', seq: 7, time: now,
      data: { turn: 1, step: 1, usage: USAGE, message: { source: { provider: 'deepseek-account', model: 'deepseek-flash' } } },
    }
    sessionEvent(session, message)
    sessionEvent(session, message) // duplicate delivery must not double bill

    const paths = resolvePaths({ DSH_HOME: home })
    const calls = readCalls(paths)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].sessionId, 'sess-b')
    assert.equal(calls[0].turn, 1)
    assert.equal(calls[0].step, 1)
    near(calls[0].costCny, 0.5110364)
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
    rmSync(home, { recursive: true, force: true })
  }
})

test('apply: a step already billed by the stream is not billed again by assistant/message', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-cost-lite-'))
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const { ctx, handlers } = makeCtx()
    apply(ctx)
    const stream = handlers.get('llm/stream')
    const sessionEvent = handlers.get('session/event')
    const session = { id: 'sess-c' }
    const now = Date.now()
    sessionEvent(session, { type: 'step/start', data: { turn: 2, step: 1 }, time: now - 500 })

    const source = () => (async function* () {
      yield { type: 'usage', usage: USAGE }
      yield { type: 'finish' }
    })()
    for await (const _ of stream({ model: 'deepseek-flash', provider: 'deepseek-account', sessionId: 'sess-c' }, source)) { /* drain */ }

    sessionEvent(session, {
      type: 'assistant/message', seq: 9, time: now,
      data: { turn: 2, step: 1, usage: USAGE, message: { source: { provider: 'deepseek-account', model: 'deepseek-flash' } } },
    })

    const calls = readCalls(resolvePaths({ DSH_HOME: home }))
    assert.equal(calls.length, 1)
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
    rmSync(home, { recursive: true, force: true })
  }
})

test('apply: turn number is captured from step events and TURN_ROUTE filters by turn', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-cost-lite-'))
  const prev = process.env.DSH_HOME
  process.env.DSH_HOME = home
  try {
    const { ctx, handlers, getRoute } = makeCtx()
    apply(ctx)
    const stream = handlers.get('llm/stream')
    const sessionEvent = handlers.get('session/event')
    const session = { id: 'sess-t' }
    const now = Date.now()
    sessionEvent(session, { type: 'step/start', data: { turn: 3, step: 1 }, time: now - 500 })
    const source = () => (async function* () {
      yield { type: 'usage', usage: USAGE }
      yield { type: 'finish' }
    })()
    for await (const _ of stream({ model: 'deepseek-flash', provider: 'deepseek-account', sessionId: 'sess-t' }, source)) { /* drain */ }

    const calls = readCalls(resolvePaths({ DSH_HOME: home }))
    assert.equal(calls.length, 1)
    assert.equal(calls[0].turn, 3)
    assert.equal(calls[0].step, 1)

    const route = getRoute(TURN_ROUTE)
    assert.equal(typeof route.handler, 'function')
    const respond = async url => {
      let status = 0
      let body = ''
      await new Promise(resolve => {
        route.handler({ method: 'GET', url }, { writeHead(code) { status = code }, end(text) { body = text; resolve() } })
      })
      return { status, json: JSON.parse(body) }
    }
    const ok = await respond(`${TURN_ROUTE}?sessionId=sess-t&turn=3`)
    assert.equal(ok.status, 200)
    assert.equal(ok.json.ok, true)
    assert.equal(ok.json.calls, 1)
    near(ok.json.costCny, 0.5110364)
    const none = await respond(`${TURN_ROUTE}?sessionId=sess-t&turn=4`)
    assert.equal(none.status, 200)
    assert.equal(none.json.calls, 0)
    const bad = await respond(`${TURN_ROUTE}?sessionId=sess-t&turn=abc`)
    assert.equal(bad.status, 400)
    assert.equal(bad.json.ok, false)
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
    rmSync(home, { recursive: true, force: true })
  }
})

test('apply: BALANCE_ROUTE reads the DeepSeek account wallet through the host service', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-cost-lite-'))
  const prev = process.env.DSH_HOME
  const prevKey = process.env.DEEPSEEK_API_KEY
  process.env.DSH_HOME = home
  delete process.env.DEEPSEEK_API_KEY
  try {
    const { ctx, getRoute } = makeCtx()
    apply(ctx)
    const route = getRoute(BALANCE_ROUTE)
    assert.equal(typeof route.handler, 'function')
    let status = 0
    let body = ''
    await new Promise(resolve => {
      route.handler({ method: 'GET', url: `${BALANCE_ROUTE}?refresh=0` }, { writeHead(code) { status = code }, end(text) { body = text; resolve() } })
    })
    assert.equal(status, 200)
    const json = JSON.parse(body)
    assert.equal(json.ok, true)
    assert.equal(json.balance.currency, 'CNY')
    near(json.balance.totalBalance, 46.94)
    near(json.balance.toppedUpBalance, 46.84)
    near(json.balance.grantedBalance, 0.1)
    assert.equal(json.balance.source, 'account')
  } finally {
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
    if (prevKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = prevKey
    rmSync(home, { recursive: true, force: true })
  }
})

test('apply: PLATFORM_ROUTE reads official account usage with the DSH account grant', async () => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-cost-lite-'))
  const prev = process.env.DSH_HOME
  const prevFetch = globalThis.fetch
  process.env.DSH_HOME = home
  const d = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10)
  const costBody = { code: 0, data: { biz_code: 0, biz_data: [{ days: [{ date: d, data: [{ model: 'deepseek-flash', usage: [
    { type: 'PROMPT_TOKEN', amount: '0' },
    { type: 'PROMPT_CACHE_HIT_TOKEN', amount: '3.09613568' },
    { type: 'PROMPT_CACHE_MISS_TOKEN', amount: '1.046233' },
    { type: 'RESPONSE_TOKEN', amount: '2.1532' },
    { type: 'REQUEST', amount: 0 },
  ] }] }] }] } }
  const amountBody = { code: 0, data: { biz_code: 0, biz_data: [{ days: [{ date: d, data: [{ model: 'deepseek-flash', usage: [
    { type: 'PROMPT_TOKEN', amount: 0 },
    { type: 'PROMPT_CACHE_HIT_TOKEN', amount: 112778880 },
    { type: 'PROMPT_CACHE_MISS_TOKEN', amount: 763799 },
    { type: 'RESPONSE_TOKEN', amount: 402500 },
    { type: 'REQUEST', amount: 462 },
  ] }] }] }] } }
  const fetchCalls = []
  let authHeader = null
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    fetchCalls.push(u)
    authHeader = init.headers['x-dsh-auth-token']
    assert.ok(u.startsWith('https://platform.deepseek.com/api/v0/usage/'))
    return { ok: true, status: 200, async json() { return u.includes('/usage/cost?') ? costBody : amountBody } }
  }
  try {
    const { ctx, getRoute } = makeCtx()
    apply(ctx)
    const route = getRoute(PLATFORM_ROUTE)
    assert.equal(typeof route.handler, 'function')
    let status = 0
    let body = ''
    await new Promise(resolve => {
      route.handler({ method: 'GET', url: `${PLATFORM_ROUTE}?refresh=1` }, { writeHead(code) { status = code }, end(text) { body = text; resolve() } })
    })
    assert.equal(status, 200)
    const json = JSON.parse(body)
    assert.equal(json.ok, true)
    assert.equal(authHeader, 'test-grant')
    assert.equal(json.platform.date, d)
    assert.equal(json.platform.currency, 'CNY')
    near(json.platform.costCny, 6.29556868)
    assert.equal(json.platform.requests, 462)
    assert.equal(json.platform.tokens, 113945179)
    assert.equal(json.platform.breakdown.cacheHit.tokens, 112778880)
    assert.equal(json.platform.breakdown.cacheMiss.tokens, 763799)
    assert.equal(json.platform.breakdown.output.tokens, 402500)
    near(json.platform.breakdown.cacheHit.costCny, 3.09613568)
    near(json.platform.month.costCny, 6.29556868)
    assert.equal(fetchCalls.length, 2)
  } finally {
    globalThis.fetch = prevFetch
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
    rmSync(home, { recursive: true, force: true })
  }
})
