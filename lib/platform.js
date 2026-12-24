/**
 * Official DeepSeek Platform usage reader (account-level).
 *
 * The public API docs publish prices but no usage API. The Platform web
 * console uses private endpoints:
 *
 *   GET https://platform.deepseek.com/api/v0/usage/cost?month=M&year=Y
 *   GET https://platform.deepseek.com/api/v0/usage/amount?month=M&year=Y
 *
 * A signed-in DSH DeepSeek account can read them with its stored grant:
 * `x-dsh-auth-token: <grant>` plus the x-client-* headers from
 * `deepseekAccount.getPlatformSession()`. (A plain `Authorization: Bearer`
 * with that grant is rejected with code 40003; the header above is required.)
 *
 * The data is account-wide: it includes every client, every day of the month
 * and peak/off-peak usage. Tokens and costs are returned per day and model as
 * `usage: [{ type, amount }]` items.
 */

export const PLATFORM_ORIGIN = 'https://platform.deepseek.com'
export const PLATFORM_API = `${PLATFORM_ORIGIN}/api/v0`

const TYPE_MAP = {
  PROMPT_CACHE_HIT_TOKEN: 'cacheHit',
  PROMPT_CACHE_MISS_TOKEN: 'cacheMiss',
  RESPONSE_TOKEN: 'output',
  PROMPT_TOKEN: 'prompt',
  REQUEST: 'requests',
}

/** Beijing calendar parts for a timestamp. */
export function beijingParts(now = Date.now()) {
  const d = new Date(now + 8 * 3_600_000)
  const pad = n => String(n).padStart(2, '0')
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    dateKey: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
  }
}

function unwrapEnvelope(body) {
  if (!body || typeof body !== 'object') return null
  if (body.code !== undefined && body.code !== 0) return null
  const data = body.data
  if (!data || typeof data !== 'object') return null
  if (data.biz_code !== undefined && data.biz_code !== 0) return null
  return data.biz_data
}

/**
 * Flatten a month payload into Map<date, Map<type, number>> per model.
 * `kind` is 'cost' or 'amount'; both share the same `days[].data[].usage[]` shape.
 */
export function parsePlatformDays(body) {
  const biz = unwrapEnvelope(body)
  if (biz === null || biz === undefined) return new Map()
  const items = Array.isArray(biz) ? biz : [biz]
  const byDate = new Map()
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    for (const day of Array.isArray(item.days) ? item.days : []) {
      if (!day || typeof day.date !== 'string') continue
      if (!byDate.has(day.date)) byDate.set(day.date, new Map())
      const dayMap = byDate.get(day.date)
      for (const model of Array.isArray(day.data) ? day.data : []) {
        if (!model || typeof model !== 'object') continue
        for (const entry of Array.isArray(model.usage) ? model.usage : []) {
          if (!entry || typeof entry.type !== 'string') continue
          const key = TYPE_MAP[entry.type.toUpperCase()]
          if (!key) continue
          const value = Number(entry.amount)
          if (!Number.isFinite(value)) continue
          dayMap.set(key, (dayMap.get(key) ?? 0) + value)
        }
      }
    }
  }
  return byDate
}

function daySummary(costMap, amountMap) {
  const cost = { cacheHit: 0, cacheMiss: 0, output: 0, prompt: 0, requests: 0 }
  const tokens = { cacheHit: 0, cacheMiss: 0, output: 0, prompt: 0 }
  for (const [k, v] of costMap ?? []) if (k in cost) cost[k] += v
  for (const [k, v] of amountMap ?? []) if (k in tokens) tokens[k] += v
  const requests = amountMap?.get('requests') ?? 0
  const costCny = cost.cacheHit + cost.cacheMiss + cost.output + cost.prompt + cost.requests
  return { costCny, requests, tokens, cost, breakdown: tokens }
}

/**
 * Combine the cost and amount payloads into today's (Beijing date) account
 * totals plus month totals.
 */
export function parsePlatformUsage(costBody, amountBody, targetDate) {
  const costDays = parsePlatformDays(costBody)
  const amountDays = parsePlatformDays(amountBody)
  const allDates = new Set([...costDays.keys(), ...amountDays.keys()])
  let monthCost = 0
  let monthRequests = 0
  let monthTokens = 0
  let today = null
  for (const date of allDates) {
    const s = daySummary(costDays.get(date), amountDays.get(date))
    monthCost += s.costCny
    monthRequests += s.requests
    monthTokens += s.tokens.cacheHit + s.tokens.cacheMiss + s.tokens.output + s.tokens.prompt
    if (date === targetDate) today = s
  }
  if (today === null) {
    today = { costCny: 0, requests: 0, tokens: { cacheHit: 0, cacheMiss: 0, output: 0, prompt: 0 }, cost: { cacheHit: 0, cacheMiss: 0, output: 0, prompt: 0, requests: 0 }, breakdown: { cacheHit: 0, cacheMiss: 0, output: 0, prompt: 0 } }
  }
  return {
    date: targetDate,
    currency: 'CNY',
    costCny: today.costCny,
    requests: today.requests,
    tokens: today.tokens.cacheHit + today.tokens.cacheMiss + today.tokens.output + today.tokens.prompt,
    breakdown: {
      cacheHit: { tokens: today.tokens.cacheHit, costCny: today.cost.cacheHit },
      cacheMiss: { tokens: today.tokens.cacheMiss, costCny: today.cost.cacheMiss },
      output: { tokens: today.tokens.output, costCny: today.cost.output },
      prompt: { tokens: today.tokens.prompt, costCny: today.cost.prompt },
      requests: { count: today.requests, costCny: today.cost.requests },
    },
    month: { costCny: monthCost, requests: monthRequests, tokens: monthTokens },
  }
}

/**
 * Fetch official account usage through the host's DeepSeek account service.
 * @param {{ getPlatformSession?: () => Promise<any> }} account
 * @param {number} [now]
 * @returns {Promise<object|null>} null when no signed-in platform grant exists.
 */
export async function fetchPlatformUsage(account, now = Date.now()) {
  if (!account || typeof account.getPlatformSession !== 'function') return null
  const session = await account.getPlatformSession()
  if (!session || typeof session.token !== 'string' || !session.token) return null
  const origin = typeof session.origin === 'string' && session.origin === PLATFORM_ORIGIN
    ? session.origin
    : PLATFORM_ORIGIN
  if (origin !== PLATFORM_ORIGIN) throw new Error('platform origin mismatch')
  const parts = beijingParts(now)
  const headers = {
    'x-client-platform': 'desktop-mac',
    'x-client-version': '0.0.0',
    'x-client-locale': 'zh_CN',
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    Origin: origin,
    Referer: `${PLATFORM_ORIGIN}/usage`,
    Accept: 'application/json',
    ...(session.requestHeaders && typeof session.requestHeaders === 'object' ? session.requestHeaders : {}),
    'x-dsh-auth-token': session.token,
  }
  const query = `?month=${parts.month}&year=${parts.year}`
  const [costRes, amountRes] = await Promise.all([
    fetch(`${PLATFORM_API}/usage/cost${query}`, { headers, redirect: 'error', signal: AbortSignal.timeout(15_000) }),
    fetch(`${PLATFORM_API}/usage/amount${query}`, { headers, redirect: 'error', signal: AbortSignal.timeout(15_000) }),
  ])
  if (!costRes.ok || !amountRes.ok) throw new Error(`platform usage HTTP ${costRes.status}/${amountRes.status}`)
  const [costBody, amountBody] = await Promise.all([costRes.json(), amountRes.json()])
  const parsed = parsePlatformUsage(costBody, amountBody, parts.dateKey)
  return { ...parsed, fetchedAt: new Date(now).toISOString() }
}
