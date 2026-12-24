/**
 * dsh-cost-lite append-only call log and report aggregation.
 *
 * Layout under $DSH_HOME/storages/dsh-cost-lite/:
 *   calls/YYYY-MM-DD.jsonl   one JSON object per accounted model call
 *   config.json              optional user overrides (pricing, peak switch)
 *
 * The writer only appends a complete line; readers tolerate partial or
 * malformed lines. Nothing here performs network I/O.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { peakInfo } from './pricing.js'

export const STORAGE_NAME = 'dsh-cost-lite'

export function resolvePaths(env = process.env) {
  const home = typeof env?.DSH_HOME === 'string' && env.DSH_HOME.trim()
    ? env.DSH_HOME.trim()
    : join(homedir(), '.dsh')
  const dir = join(home, 'storages', STORAGE_NAME)
  return {
    home,
    dir,
    callsDir: join(dir, 'calls'),
    configPath: join(dir, 'config.json'),
  }
}

/** Local calendar day of the host (the same day boundary the UI lives in). */
export function localDayKey(atMs = Date.now()) {
  const d = new Date(atMs)
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Move a YYYY-MM-DD calendar key by whole days. */
export function addDays(dayKey, delta) {
  const [y, m, d] = String(dayKey).split('-').map(Number)
  const t = Date.UTC(y, m - 1, d) + delta * 86_400_000
  return new Date(t).toISOString().slice(0, 10)
}

/** Read optional config; missing/invalid config is an empty override set. */
export function readConfig(paths) {
  try {
    if (!existsSync(paths.configPath)) return {}
    const parsed = JSON.parse(readFileSync(paths.configPath, 'utf8'))
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/** Append one accounted call. Creates the directory tree on first use. */
export function appendCall(paths, record) {
  mkdirSync(paths.callsDir, { recursive: true, mode: 0o700 })
  const file = join(paths.callsDir, `${record.day}.jsonl`)
  appendFileSync(file, `${JSON.stringify(record)}\n`, { encoding: 'utf8', mode: 0o600 })
}

export function listCallFiles(paths) {
  try {
    return readdirSync(paths.callsDir)
      .filter(name => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(name))
      .sort()
  } catch (error) {
    if (error && error.code === 'ENOENT') return []
    throw error
  }
}

/**
 * Read call records. Optionally bounded to an inclusive day range.
 * Malformed lines are skipped rather than failing the whole report.
 */
export function readCalls(paths, { fromDay = null, toDay = null } = {}) {
  const out = []
  for (const name of listCallFiles(paths)) {
    const day = name.slice(0, 10)
    if (fromDay && day < fromDay) continue
    if (toDay && day > toDay) continue
    let raw
    try {
      raw = readFileSync(join(paths.callsDir, name), 'utf8')
    } catch {
      continue
    }
    for (const line of raw.split('\n')) {
      const text = line.trim()
      if (!text) continue
      try {
        const record = JSON.parse(text)
        if (record && typeof record === 'object') out.push(record)
      } catch {
        // A torn tail line is ignored; earlier complete lines stay valid.
      }
    }
  }
  return out
}

export function periodRange(period, now = Date.now()) {
  const today = localDayKey(now)
  if (period === '7d') return { fromDay: addDays(today, -6), toDay: today }
  if (period === 'total') return { fromDay: null, toDay: null }
  return { fromDay: today, toDay: today }
}

function emptyBucket() {
  return {
    calls: 0,
    unpricedCalls: 0,
    costCny: 0,
    equivalentCny: 0,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 },
  }
}

function accumulate(bucket, record) {
  bucket.calls += 1
  if (record.priced === false) bucket.unpricedCalls += 1
  const cost = Number(record.costCny)
  if (Number.isFinite(cost) && cost > 0) bucket.costCny += cost
  const equivalent = Number(record.equivalentCny)
  if (Number.isFinite(equivalent) && equivalent > 0) bucket.equivalentCny += equivalent
  const usage = record.usage && typeof record.usage === 'object' ? record.usage : {}
  for (const key of ['input', 'output', 'cacheRead', 'cacheWrite', 'reasoning']) {
    const n = Number(usage[key])
    if (Number.isFinite(n) && n > 0) bucket.usage[key] += n
  }
}

/**
 * Aggregate call records into a report for `period` ("today" | "7d" | "total").
 * `sessionId` optionally narrows the report to one conversation.
 */
export function summarize(calls, {
  period = 'today',
  now = Date.now(),
  sessionId = null,
  turn = null,
  peakEnabled = true,
  holidays = undefined,
} = {}) {
  const normalizedPeriod = period === '7d' || period === 'total' ? period : 'today'
  const { fromDay, toDay } = periodRange(normalizedPeriod, now)
  const total = emptyBucket()
  const byModel = new Map()
  const bySession = new Map()
  const byDay = new Map()
  const byHour = new Map()
  const byPlan = new Map()
  const byChannel = new Map()
  const warningsMap = new Map()

  for (const record of Array.isArray(calls) ? calls : []) {
    if (!record || typeof record !== 'object') continue
    if (typeof sessionId === 'string' && sessionId && record.sessionId !== sessionId) continue
    if (Number.isInteger(turn) && record.turn !== turn) continue
    const day = typeof record.day === 'string' ? record.day : null
    if (!day) continue
    if (fromDay && day < fromDay) continue
    if (toDay && day > toDay) continue

    accumulate(total, record)

    const providerText = typeof record.provider === 'string' ? record.provider.toLowerCase() : ''
    const channelKey = record.channel === 'official' || record.channel === 'third-party'
      ? record.channel
      : ((record.priceSource === 'official' || providerText.includes('deepseek')) ? 'official' : 'third-party')
    if (!byChannel.has(channelKey)) byChannel.set(channelKey, emptyBucket())
    accumulate(byChannel.get(channelKey), record)

    if (Array.isArray(record.warnings)) {
      for (const warning of record.warnings) {
        if (!warning || typeof warning.code !== 'string' || typeof warning.message !== 'string') continue
        const key = `${warning.code}\u0000${warning.message}`
        const existing = warningsMap.get(key)
        if (existing) existing.count += 1
        else warningsMap.set(key, { code: warning.code, message: warning.message, count: 1 })
      }
    }

    if (record.billing === 'plan' && record.planId) {
      const planKey = String(record.planId)
      if (!byPlan.has(planKey)) byPlan.set(planKey, { ...emptyBucket(), planId: planKey, planLabel: record.planLabel || planKey })
      accumulate(byPlan.get(planKey), record)
    }

    const modelKey = record.pricedModel || record.model || 'unknown'
    if (!byModel.has(modelKey)) byModel.set(modelKey, emptyBucket())
    accumulate(byModel.get(modelKey), record)

    const sessionKey = typeof record.sessionId === 'string' && record.sessionId ? record.sessionId : '(no-session)'
    if (!bySession.has(sessionKey)) bySession.set(sessionKey, emptyBucket())
    accumulate(bySession.get(sessionKey), record)

    if (!byDay.has(day)) byDay.set(day, emptyBucket())
    accumulate(byDay.get(day), record)

    if (Number.isFinite(Number(record.at))) {
      const hour = String(new Date(Number(record.at)).getHours()).padStart(2, '0')
      if (!byHour.has(hour)) byHour.set(hour, emptyBucket())
      accumulate(byHour.get(hour), record)
    }
  }

  const totalOf = bucket => (Number(bucket.costCny) || 0) + (Number(bucket.equivalentCny) || 0)
  const asObject = map => Object.fromEntries([...map.entries()].sort((a, b) => totalOf(b[1]) - totalOf(a[1])))
  return {
    generatedAt: new Date(now).toISOString(),
    currency: 'CNY',
    period: normalizedPeriod,
    today: localDayKey(now),
    turn: Number.isInteger(turn) ? turn : null,
    range: { fromDay, toDay },
    ...total,
    totalCny: totalOf(total),
    peak: peakInfo(now, { peakEnabled, holidays }),
    byModel: asObject(byModel),
    bySession: asObject(bySession),
    byDay: asObject(byDay),
    byHour: Object.fromEntries([...byHour.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))),
    byPlan: Object.fromEntries([...byPlan.entries()].sort((a, b) => totalOf(b[1]) - totalOf(a[1]))),
    byChannel: {
      official: byChannel.get('official') ?? emptyBucket(),
      'third-party': byChannel.get('third-party') ?? emptyBucket(),
    },
    warnings: [...warningsMap.values()],
  }
}
