/**
 * dsh-cost-lite — a small, auditable DeepSeek Harness cost ledger.
 *
 * Host plugin responsibilities:
 *   1. observe each model call's `usage` chunk on the `llm/stream` waterfall
 *      (with an assistant/message fallback, mirroring the host contract);
 *   2. price it with the built-in DeepSeek CNY peak/off-peak table;
 *   3. append one JSON line to $DSH_HOME/storages/dsh-cost-lite/calls/<day>.jsonl;
 *   4. expose the aggregate as the `cost_lite_report` tool and a read-only
 *      authenticated HTTP route `GET /dsh-cost-lite/report`.
 *
 * No network access, no third-party dependencies, no prompt or message bodies.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import {
  DEFAULT_HOLIDAYS,
  estimateCost,
  normalizeUsage,
} from './lib/pricing.js'
import {
  appendCall,
  localDayKey,
  readCalls,
  readConfig,
  resolvePaths,
  summarize,
} from './lib/store.js'
import { formatSummary } from './lib/format.js'
import { fetchPlatformUsage } from './lib/platform.js'

export const name = 'dsh-cost-lite'
export const inject = ['tools']

export const REPORT_ROUTE = '/dsh-cost-lite/report'
export const TURN_ROUTE = '/dsh-cost-lite/turn'
export const BALANCE_ROUTE = '/dsh-cost-lite/balance'
export const PLATFORM_ROUTE = '/dsh-cost-lite/platform'
const streamDepth = new AsyncLocalStorage()

export const DEFAULT_POLL = Object.freeze({ reportSeconds: 30, balanceSeconds: 120, platformSeconds: 300 })

function clampPollSeconds(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

/** Normalize user-tunable polling intervals (seconds). */
export function normalizePoll(raw) {
  const p = raw && typeof raw === 'object' ? raw : {}
  return {
    reportSeconds: clampPollSeconds(p.reportSeconds, 10, 3600, DEFAULT_POLL.reportSeconds),
    balanceSeconds: clampPollSeconds(p.balanceSeconds, 30, 3600, DEFAULT_POLL.balanceSeconds),
    platformSeconds: clampPollSeconds(p.platformSeconds, 60, 3600, DEFAULT_POLL.platformSeconds),
  }
}

function walletList(list) {
  if (!Array.isArray(list)) return []
  const out = []
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue
    const currency = String(entry.currency ?? '').toUpperCase()
    if (currency !== 'CNY' && currency !== 'USD') continue
    const raw = typeof entry.balance === 'string' ? entry.balance.trim() : String(entry.balance ?? '')
    const amount = Number(raw)
    if (!raw || !Number.isFinite(amount)) continue
    out.push({ currency, amount })
  }
  return out
}

function normalizeAccountBalance(details) {
  if (!details || details.status !== 'ready') return null
  const normal = walletList(details.value)
  const bonus = walletList(details.bonusWallets)
  if (!normal.length && !bonus.length) return null
  const totals = new Map()
  for (const wallet of [...normal, ...bonus]) totals.set(wallet.currency, (totals.get(wallet.currency) ?? 0) + wallet.amount)
  const currency = totals.has('CNY') ? 'CNY' : (totals.has('USD') ? 'USD' : null)
  if (!currency) return null
  const sum = list => list.filter(w => w.currency === currency).reduce((acc, w) => acc + w.amount, 0)
  const toppedUpBalance = sum(normal)
  const grantedBalance = sum(bonus)
  return { currency, totalBalance: toppedUpBalance + grantedBalance, grantedBalance, toppedUpBalance }
}

function normalizeApiBalance(data) {
  const infos = Array.isArray(data?.balance_infos) ? data.balance_infos : []
  const pick = infos.find(i => String(i.currency).toUpperCase() === 'CNY') ?? infos[0]
  if (!pick) return null
  const num = value => { const n = Number(value); return Number.isFinite(n) ? n : 0 }
  return {
    currency: String(pick.currency || '').toUpperCase(),
    totalBalance: num(pick.total_balance),
    grantedBalance: num(pick.granted_balance),
    toppedUpBalance: num(pick.topped_up_balance),
  }
}

/**
 * Read the DeepSeek wallet balance without touching tokens directly:
 * first the signed-in host account service (same wallet as Settings → Account),
 * then an ambient DEEPSEEK_API_KEY against the official open-platform endpoint.
 */
async function queryHostBalance(ctx) {
  const account = ctx.get?.('deepseekAccount')
  if (account && typeof account.getBalance === 'function') {
    try {
      const details = await account.getBalance({
        version: '', locale: 'zh',
        timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
      })
      const normalized = normalizeAccountBalance(details)
      if (normalized) return { ...normalized, source: 'account' }
    } catch { /* fall through to the API-key path */ }
  }
  const key = String(process.env.DEEPSEEK_API_KEY ?? '').trim()
  if (key) {
    try {
      const response = await fetch('https://api.deepseek.com/user/balance', {
        headers: { authorization: `Bearer ${key}` },
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      })
      if (response.ok) {
        const normalized = normalizeApiBalance(await response.json())
        if (normalized) return { ...normalized, source: 'api-key' }
      }
    } catch { /* report as unavailable below */ }
  }
  throw new Error('余额不可用：未登录 DeepSeek 账号，也未配置 DEEPSEEK_API_KEY')
}

function responseModelOfReplayState(replayState) {
  const value = replayState?.response?.responseModel
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  return trimmed.length > 0 && trimmed.length <= 256 ? trimmed : ''
}

function responseModelOfEvent(event) {
  return responseModelOfReplayState(event?.data?.message?.source?.replayState)
}

/**
 * Price one call and append it to the ledger. Exported for tests.
 * @returns {object} the record that was written.
 */
export function accountCall({ paths, pricing, usage, meta, now = Date.now }) {
  const atMs = Number.isFinite(meta?.atMs) ? meta.atMs : now
  const provider = typeof meta?.provider === 'string' ? meta.provider : ''
  const requestedModel = typeof meta?.model === 'string' ? meta.model : ''
  const responseModel = typeof meta?.responseModel === 'string' ? meta.responseModel : ''
  const options = {
    atMs,
    provider,
    peakEnabled: pricing?.peakEnabled !== false,
    holidays: Array.isArray(pricing?.holidays) ? pricing.holidays : DEFAULT_HOLIDAYS,
    models: pricing?.models && typeof pricing.models === 'object' ? pricing.models : {},
    providers: pricing?.providers && typeof pricing.providers === 'object' ? pricing.providers : {},
  }

  let estimate = estimateCost(usage, requestedModel, options)
  if (!estimate.priced && responseModel) {
    const viaResponse = estimateCost(usage, responseModel, options)
    if (viaResponse.priced) estimate = viaResponse
  }

  const record = {
    at: atMs,
    day: localDayKey(atMs),
    sessionId: typeof meta?.sessionId === 'string' && meta.sessionId ? meta.sessionId : null,
    turn: Number.isInteger(meta?.turn) ? meta.turn : null,
    step: Number.isInteger(meta?.step) ? meta.step : null,
    provider: provider || null,
    model: requestedModel || responseModel || null,
    responseModel: responseModel || null,
    usage: estimate.usage,
    priced: estimate.priced === true,
    pricedModel: estimate.priced ? estimate.model : null,
    family: estimate.priced ? estimate.family : null,
    tier: estimate.priced ? estimate.tier : null,
    rates: estimate.priced ? estimate.rates : null,
    priceVersion: estimate.priced ? estimate.version : null,
    reason: estimate.priced ? null : estimate.reason,
    billing: estimate.billing === 'plan' ? 'plan' : 'api',
    planId: estimate.planId ?? null,
    planLabel: estimate.planLabel ?? null,
    costCny: estimate.priced ? estimate.costCny : 0,
    apiCostCny: estimate.priced ? (estimate.apiCostCny ?? estimate.costCny) : 0,
    equivalentCny: estimate.priced ? (estimate.equivalentCny ?? 0) : 0,
    priceSource: estimate.priceSource ?? 'official',
    channel: (estimate.priceSource === 'official' || (estimate.priceSource === 'user-override' && provider.toLowerCase().includes('deepseek')))
      ? 'official' : 'third-party',
    warnings: Array.isArray(estimate.warnings) ? estimate.warnings : [],
  }
  appendCall(paths, record)
  return record
}

export function apply(ctx, _config) {
  const paths = resolvePaths(process.env)
  const config = readConfig(paths)
  const poll = normalizePoll(config.poll)
  const pricing = {
    peakEnabled: config.peakEnabled !== false,
    holidays: Array.isArray(config.holidays) ? config.holidays : DEFAULT_HOLIDAYS,
    models: config.models && typeof config.models === 'object' ? config.models : {},
    providers: config.providers && typeof config.providers === 'object' ? config.providers : {},
  }

  const account = (usage, meta) => {
    try {
      accountCall({
        paths, pricing, usage, meta,
        now: Number.isFinite(meta?.atMs) ? meta.atMs : Date.now(),
      })
      return true
    } catch (error) {
      console.warn(`[dsh-cost-lite] failed to record call: ${String(error?.message ?? error)}`)
      return false
    }
  }

  /**
   * Wrap the llm/stream waterfall. Usage is captured from the stream's `usage`
   * chunk; a nested wrapper-route stream is passed through without double billing.
   */
  const billStream = (options, next, onSettled, activeStep) => {
    const downstream = next()
    if (streamDepth.getStore() !== undefined) {
      try { onSettled?.(true) } catch {}
      return downstream
    }
    const startedAt = Date.now()
    return (async function* costLiteStream() {
      let usage = null
      let responseModel = ''
      let iterator
      let completed = false
      try {
        iterator = downstream[Symbol.asyncIterator]()
        for (;;) {
          const step = await streamDepth.run(1, () => iterator.next())
          if (step.done) break
          const chunk = step.value
          if (chunk && typeof chunk === 'object') {
            if (chunk.type === 'usage' && chunk.usage != null) {
              usage = chunk.usage
            } else if (chunk.type === 'finish') {
              const candidate = responseModelOfReplayState(chunk.replayState)
              if (candidate) responseModel = candidate
            }
          }
          yield chunk
        }
        completed = true
      } finally {
        if (!completed) {
          try { await iterator?.return?.() } catch {}
        }
        let handled = false
        if (usage !== null) {
          handled = account(usage, {
            model: options?.model,
            provider: options?.provider,
            sessionId: options?.sessionId,
            atMs: startedAt,
            responseModel: responseModel || undefined,
            turn: activeStep?.turn,
            step: activeStep?.step,
          })
        }
        try { onSettled?.(handled) } catch {}
      }
    })()
  }

  // Per-step bookkeeping so the assistant/message fallback only fires when the
  // stream path did not already bill that step.
  const steps = new Map()
  ctx.on('llm/stream', (options, next) => {
    const step = options?.purpose ? undefined : steps.get(options?.sessionId)
    if (step) step.pending += 1
    return billStream(options, next, handled => {
      if (!step) return
      step.pending -= 1
      if (handled) step.handled = true
    }, step)
  }, { global: true, prepend: true })

  ctx.on('session/event', (session, event) => {
    const id = session?.id
    if (!id || !event) return
    const { turn, step } = event.data ?? {}
    if (event.type === 'step/start') {
      if (!Number.isSafeInteger(turn) || !Number.isSafeInteger(step) || !(event.time > 0)) return
      steps.set(id, { turn, step, startedAt: event.time, pending: 0, handled: false })
      return
    }
    const current = steps.get(id)
    if (!current) return
    if (event.type === 'turn/end' && current.turn === turn) { steps.delete(id); return }
    if (turn !== current.turn || step !== current.step) return
    if (event.type === 'assistant/attempt') {
      steps.set(id, { ...current, pending: 0, handled: false })
      return
    }
    if (event.type === 'step/end') { steps.delete(id); return }
    if (event.type !== 'assistant/message') return
    steps.delete(id)
    if (current.handled || current.pending !== 0 || !event.data?.usage) return
    const source = event.data?.message?.source ?? {}
    account(event.data.usage, {
      model: source.model,
      provider: source.provider,
      sessionId: id,
      atMs: current.startedAt ?? event.time,
      turn,
      step,
      responseModel: responseModelOfEvent(event) || undefined,
    })
  }, { global: true })

  const report = args => {
    const period = ['today', '7d', 'total'].includes(args?.period) ? args.period : 'today'
    const sessionId = typeof args?.sessionId === 'string' && args.sessionId.trim() ? args.sessionId.trim() : null
    const turn = Number.isInteger(args?.turn) && args.turn >= 0 ? args.turn : null
    return { ...summarize(readCalls(paths), {
      period, sessionId, turn,
      peakEnabled: pricing.peakEnabled,
      holidays: pricing.holidays,
    }), poll }
  }

  // Upstream balance lookups never happen more often than the configured interval.
  const balanceTtlMs = Math.max(5, poll.balanceSeconds - 5) * 1000
  let balanceCache = null
  let balanceInFlight = null
  const getBalancePayload = async force => {
    if (!force && balanceCache && Date.now() - balanceCache.at < balanceTtlMs) return balanceCache.value
    if (!balanceInFlight) {
      balanceInFlight = (async () => {
        try {
          const balance = await queryHostBalance(ctx)
          const value = { balance }
          balanceCache = { at: Date.now(), value }
          return value
        } catch (error) {
          return { balance: null, error: String(error?.message ?? error) }
        } finally {
          balanceInFlight = null
        }
      })()
    }
    return balanceInFlight
  }

  // Official Platform account usage (all clients, today + month); cached for the configured interval.
  const platformTtlMs = Math.max(10, poll.platformSeconds - 5) * 1000
  let platformCache = null
  let platformInFlight = null
  const getPlatformPayload = async force => {
    if (!force && platformCache && Date.now() - platformCache.at < platformTtlMs) return platformCache.value
    if (!platformInFlight) {
      platformInFlight = (async () => {
        try {
          const platform = await fetchPlatformUsage(ctx.get('deepseekAccount'))
          if (platform === null) return { platform: null, error: '未登录 DeepSeek 账号，宿主未提供平台用量授权' }
          const value = { platform }
          platformCache = { at: Date.now(), value }
          return value
        } catch (error) {
          return { platform: null, error: String(error?.message ?? error) }
        } finally {
          platformInFlight = null
        }
      })()
    }
    return platformInFlight
  }

  // 1) Model-facing tool.
  if (ctx.tools && typeof ctx.tools.register === 'function') {
    ctx.tools.register({
      name: 'cost_lite_report',
      description: '查询本机 dsh-cost-lite 费用账本：按内置 DeepSeek 官方峰谷价（CNY）估算已上报调用的费用，支持今日、近 7 天、全部或单个会话。只统计本机 DSH 账本，不是官方账单。',
      parameters: {
        type: 'object',
        properties: {
          period: {
            type: 'string',
            enum: ['today', '7d', 'total'],
            description: '统计周期：today 今日（默认）、7d 近 7 天、total 全部保留记录。',
          },
          sessionId: {
            type: 'string',
            description: '可选：只统计指定会话 ID。',
          },
        },
      },
      output: {
        schema: { type: 'object' },
        render(_args, value) {
          return [{ type: 'text', text: formatSummary(value) }]
        },
      },
      async execute(args) {
        return report(args)
      },
    })
  }

  // 2) Read-only HTTP route for the rest of the UI / scripts.
  ctx.inject(['webServer'], inner => {
    const writeJson = (res, status, payload) => {
      res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      })
      res.end(JSON.stringify(payload))
    }
    const registerRoute = (path, resolve) => {
      inner.effect(() => inner.webServer.register({
        kind: 'exact',
        path,
        auth: 'required',
        handler: async (req, res) => {
          if (req.method !== 'GET') {
            res.writeHead(405, { 'content-type': 'application/json; charset=utf-8', allow: 'GET' })
            res.end(JSON.stringify({ ok: false, error: 'method not allowed' }))
            return
          }
          try {
            const url = new URL(req.url ?? path, 'http://localhost')
            const result = await resolve(url)
            if (result && result.__status) {
              writeJson(res, result.__status, { ok: false, error: result.error })
              return
            }
            writeJson(res, 200, { ok: true, ...result })
          } catch (error) {
            writeJson(res, 500, { ok: false, error: String(error?.message ?? error) })
          }
        },
      }), `dsh-cost-lite: GET ${path}`)
    }

    registerRoute(REPORT_ROUTE, url => report({
      period: url.searchParams.get('period') ?? 'today',
      sessionId: url.searchParams.get('sessionId') ?? undefined,
    }))

    registerRoute(TURN_ROUTE, url => {
      const sessionId = url.searchParams.get('sessionId') ?? ''
      const turnText = url.searchParams.get('turn') ?? ''
      const turn = Number(turnText)
      if (!sessionId || !/^\d+$/.test(turnText) || !Number.isSafeInteger(turn)) {
        return { __status: 400, error: 'sessionId and a non-negative integer turn are required' }
      }
      return report({ period: 'total', sessionId, turn })
    })

    registerRoute(BALANCE_ROUTE, async url => {
      const payload = await getBalancePayload(url.searchParams.get('refresh') === '1')
      return payload.balance ? { balance: payload.balance } : { balance: null, error: payload.error }
    })

    registerRoute(PLATFORM_ROUTE, async url => {
      const payload = await getPlatformPayload(url.searchParams.get('refresh') === '1')
      return payload.platform ? { platform: payload.platform } : { platform: null, error: payload.error }
    })
  })
}
