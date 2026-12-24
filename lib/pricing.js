/**
 * dsh-cost-lite pricing engine.
 *
 * Built-in rates are DeepSeek's official CNY list prices per 1,000,000 tokens,
 * as published for the 2026-09 price schedule: CNY 0.02 / 1 / 4 for Flash
 * (cache read / uncached input / output) at off-peak, doubled at peak.
 * Pro keeps its own table: CNY 0.15 / 4.5 / 13.5 at off-peak, doubled at peak.
 *
 * These rates are a maintained-in-source snapshot, not a live feed. They are
 * used for local ESTIMATES only and are never an invoice.
 */

/** Tag written next to every priced call. Bump when the tables below change. */
export const PRICE_VERSION = 'cny-deepseek-2026-09'

/** Price eras (epoch ms, UTC). */
export const LEGACY_BASE_BOUNDARY = Date.parse('2026-08-16T16:00:00Z')
export const FLASH_PRICE_EFFECTIVE_AT = Date.parse('2026-09-10T04:00:00Z')
export const WEEKEND_OFFPEAK_EFFECTIVE_AT = Date.parse('2026-08-22T16:00:00Z')

/** Weekday peak windows, UTC hours, half-open [start, end). */
export const PEAK_WINDOWS = Object.freeze([
  Object.freeze({ start: 1, end: 4 }),
  Object.freeze({ start: 6, end: 10 }),
])

/** Chinese public holidays (Beijing calendar day) in effect after the weekend change. */
export const DEFAULT_HOLIDAYS = Object.freeze([
  '2026-09-25', '2026-09-26', '2026-09-27',
  '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04',
  '2026-10-05', '2026-10-06', '2026-10-07',
])

const FLASH_IDS = Object.freeze([
  'deepseek-flash',
  'deepseek-v4.1-flash',
  'deepseek-v4-flash',
  'deepseek-v4-flash-vision-exp',
])
const PRO_IDS = Object.freeze(['deepseek-v4-pro'])

const FLASH_LEGACY = Object.freeze({ cacheHit: 0.02, cacheMiss: 1, output: 2 })
const FLASH_AUG_OFF = Object.freeze({ cacheHit: 0.05, cacheMiss: 1.5, output: 4.5 })
const FLASH_AUG_PEAK = Object.freeze({ cacheHit: 0.1, cacheMiss: 3, output: 9 })
const FLASH_SEP_OFF = Object.freeze({ cacheHit: 0.02, cacheMiss: 1, output: 4 })
const FLASH_SEP_PEAK = Object.freeze({ cacheHit: 0.04, cacheMiss: 2, output: 8 })
const PRO_LEGACY = Object.freeze({ cacheHit: 0.025, cacheMiss: 3, output: 6 })
const PRO_OFF = Object.freeze({ cacheHit: 0.15, cacheMiss: 4.5, output: 13.5 })
const PRO_PEAK = Object.freeze({ cacheHit: 0.3, cacheMiss: 9, output: 27 })

/** Strip provider prefixes such as `deepseek-account:` or `deepseek/`. */
export function normalizeModelName(raw) {
  if (typeof raw !== 'string') return ''
  let s = raw.trim().toLowerCase()
  if (!s) return ''
  const colon = s.lastIndexOf(':')
  if (colon >= 0) s = s.slice(colon + 1)
  const slash = s.lastIndexOf('/')
  if (slash >= 0) s = s.slice(slash + 1)
  return s.trim()
}

export function familyOf(model) {
  const name = typeof model === 'string' && FLASH_IDS.includes(model)
    ? model
    : normalizeModelName(model)
  if (FLASH_IDS.includes(name)) return 'flash'
  if (PRO_IDS.includes(name)) return 'pro'
  return null
}

function numberOrNull(value) {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** Coerce the host usage object into the five mutually exclusive buckets. */
export function normalizeUsage(usage) {
  const pick = key => {
    const n = Number(usage?.[key])
    return Number.isFinite(n) && n > 0 ? n : 0
  }
  return {
    input: pick('inputTokens'),
    output: pick('outputTokens'),
    cacheRead: pick('cacheReadTokens'),
    cacheWrite: pick('cacheWriteTokens'),
    reasoning: pick('reasoningTokens'),
  }
}

/** Beijing calendar day index used for weekend/holiday detection. */
function beijingDayIndex(atMs) {
  return Math.floor((atMs + 8 * 3_600_000) / 86_400_000)
}

/** YYYY-MM-DD of the Beijing calendar day containing `atMs`. */
export function beijingDateKey(atMs) {
  return new Date(beijingDayIndex(atMs) * 86_400_000).toISOString().slice(0, 10)
}

/**
 * Whether `atMs` falls in a DeepSeek peak-pricing window.
 * Weekends (from 2026-08-23 Beijing time) and configured Chinese holidays are
 * off-peak all day; other days use the two UTC windows.
 */
export function isPeakAt(atMs, holidays = DEFAULT_HOLIDAYS) {
  if (!Number.isFinite(atMs)) return false
  if (atMs >= WEEKEND_OFFPEAK_EFFECTIVE_AT) {
    const weekday = (beijingDayIndex(atMs) + 4) % 7 // 0 = Sunday, 6 = Saturday
    if (weekday === 0 || weekday === 6) return false
    if (Array.isArray(holidays) && holidays.includes(beijingDateKey(atMs))) return false
  }
  const hour = new Date(atMs).getUTCHours()
  return PEAK_WINDOWS.some(w => hour >= w.start && hour < w.end)
}

function isWeekendAt(atMs) {
  if (!Number.isFinite(atMs) || atMs < WEEKEND_OFFPEAK_EFFECTIVE_AT) return false
  const weekday = (beijingDayIndex(atMs) + 4) % 7
  return weekday === 0 || weekday === 6
}

function isHolidayAt(atMs, holidays) {
  if (!Number.isFinite(atMs) || atMs < WEEKEND_OFFPEAK_EFFECTIVE_AT) return false
  return Array.isArray(holidays) && holidays.includes(beijingDateKey(atMs))
}

/**
 * Describe the current peak/off-peak phase for UI display.
 * `nextChangeAt` is the first whole minute (epoch ms) at which `isPeakAt`
 * flips, or null when no flip occurs within the next 72 hours.
 */
export function peakInfo(now = Date.now(), options = {}) {
  const enabled = options.peakEnabled !== false
  const holidays = Array.isArray(options.holidays) ? options.holidays : DEFAULT_HOLIDAYS
  if (!enabled) {
    return {
      enabled: false, phase: 'offPeak', weekend: false, holiday: false,
      prevChangeAt: null, nextChangeAt: null, nextPhase: null,
    }
  }
  const inPeak = isPeakAt(now, holidays)
  let nextChangeAt = null
  let cursor = Math.floor(now / 60_000) * 60_000
  const limit = 72 * 60
  for (let i = 0; i < limit; i += 1) {
    cursor += 60_000
    if (isPeakAt(cursor, holidays) !== inPeak) { nextChangeAt = cursor; break }
  }
  let prevChangeAt = null
  cursor = Math.floor(now / 60_000) * 60_000
  for (let i = 0; i < limit; i += 1) {
    cursor -= 60_000
    if (isPeakAt(cursor, holidays) !== inPeak) { prevChangeAt = cursor + 60_000; break }
  }
  return {
    enabled: true,
    phase: inPeak ? 'peak' : 'offPeak',
    weekend: isWeekendAt(now),
    holiday: isHolidayAt(now, holidays),
    prevChangeAt,
    nextChangeAt,
    nextPhase: nextChangeAt === null ? null : (inPeak ? 'offPeak' : 'peak'),
  }
}

function pickRates(source) {
  return {
    cacheHit: numberOrNull(source?.cacheHit) ?? 0,
    cacheMiss: numberOrNull(source?.cacheMiss ?? source?.input) ?? 0,
    output: numberOrNull(source?.output) ?? 0,
    cacheWrite: numberOrNull(source?.cacheWrite),
    reasoning: numberOrNull(source?.reasoning),
  }
}

function doubleRates(rates) {
  const out = {
    cacheHit: rates.cacheHit * 2,
    cacheMiss: rates.cacheMiss * 2,
    output: rates.output * 2,
  }
  if (rates.cacheWrite !== null) out.cacheWrite = rates.cacheWrite * 2
  if (rates.reasoning !== null) out.reasoning = rates.reasoning * 2
  return out
}

function resolveOverride(entry, atMs, peakEnabled, holidays) {
  const high = peakEnabled && isPeakAt(atMs, holidays)
  const off = entry.offPeak && typeof entry.offPeak === 'object' ? entry.offPeak : entry
  const baseRates = pickRates(off)
  let rates = baseRates
  let tier = 'override-offPeak'
  if (high) {
    rates = entry.peak && typeof entry.peak === 'object' ? pickRates(entry.peak) : doubleRates(baseRates)
    tier = 'override-peak'
  }
  return { rates, tier }
}

function sameTierRates(a, b) {
  const num = (v, f) => (Number.isFinite(v) ? v : f)
  const close = (x, y) => Math.abs(x - y) <= 1e-9
  if (!close(num(a?.cacheHit, 0), num(b?.cacheHit, 0))) return false
  if (!close(num(a?.cacheMiss, 0), num(b?.cacheMiss, 0))) return false
  if (!close(num(a?.output, 0), num(b?.output, 0))) return false
  const cwA = Number.isFinite(a?.cacheWrite) ? a.cacheWrite : num(a?.cacheHit, 0)
  const cwB = Number.isFinite(b?.cacheWrite) ? b.cacheWrite : num(b?.cacheHit, 0)
  if (!close(cwA, cwB)) return false
  if (!close(num(a?.reasoning, 0), num(b?.reasoning, 0))) return false
  return true
}

function ratesText(r) {
  return `¥${Number(r?.cacheHit ?? 0).toFixed(2)}/¥${Number(r?.cacheMiss ?? 0).toFixed(2)}/¥${Number(r?.output ?? 0).toFixed(2)}`
}

function configuredProviderFor(providers, provider) {
  if (!providers || typeof providers !== 'object' || !provider) return null
  let best = null
  let bestLen = -1
  for (const [key, cfg] of Object.entries(providers)) {
    if (!cfg || typeof cfg !== 'object') continue
    const aliases = [key, ...(Array.isArray(cfg.match) ? cfg.match : []), ...(Array.isArray(cfg.providers) ? cfg.providers : [])]
      .map(x => String(x).toLowerCase()).filter(Boolean)
    for (const alias of aliases) {
      if ((provider === alias || provider.includes(alias)) && alias.length > bestLen) {
        best = { key, cfg }
        bestLen = alias.length
      }
    }
  }
  return best
}

/**
 * Resolve the applicable rates for one call.
 *
 * @param {string} model - requested model id (alias accepted).
 * @param {object} [options]
 * @param {number} [options.atMs] - request start time (peak tier is chosen at request start).
 * @param {string} [options.provider] - host provider id; only ids containing "deepseek" are priced.
 * @param {boolean} [options.peakEnabled]
 * @param {string[]} [options.holidays]
 * @param {object} [options.models] - user price overrides keyed by model id.
 * @returns {{priced:boolean, model:string, pricedModel:string|null, family:string|null,
 *   tier:string|null, rates:object|null, version:string|null, reason:string|null}}
 */
export function resolvePrice(model, options = {}) {
  const atMs = Number.isFinite(options.atMs) ? options.atMs : Date.now()
  const peakEnabled = options.peakEnabled !== false
  const holidays = Array.isArray(options.holidays) ? options.holidays : DEFAULT_HOLIDAYS
  const requested = typeof model === 'string' ? model : ''
  const normalized = normalizeModelName(requested)
  const provider = typeof options.provider === 'string' ? options.provider.toLowerCase() : ''
  const base = {
    priced: false, model: normalized || requested, pricedModel: null, family: null,
    tier: null, rates: null, version: null, reason: null,
    billing: 'api', planId: null, planLabel: null, currency: 'CNY',
    priceSource: 'official', warnings: [],
  }

  // User-configured provider (subscription plan or third-party API gateway).
  const configured = configuredProviderFor(options.providers, provider)
  if (configured) {
    const cfg = configured.cfg
    const models = cfg.models && typeof cfg.models === 'object' ? cfg.models : {}
    const entry = (requested && Object.hasOwn(models, requested) && models[requested])
      || (normalized && Object.hasOwn(models, normalized) && models[normalized])
      || models['*'] || null
    const billing = cfg.billing === 'plan' ? 'plan' : 'api'
    const planId = configured.key
    const planLabel = typeof cfg.label === 'string' && cfg.label ? cfg.label : configured.key
    if (!entry || typeof entry !== 'object') {
      return { ...base, family: configured.key, billing, planId, planLabel, reason: 'unknown-model' }
    }
    const high = cfg.peakEnabled === true && isPeakAt(atMs, holidays)
    const offRates = pickRates(entry.offPeak && typeof entry.offPeak === 'object' ? entry.offPeak : entry)
    const peakRates = cfg.peakEnabled === true
      ? (entry.peak && typeof entry.peak === 'object' ? pickRates(entry.peak) : doubleRates(offRates))
      : offRates
    const rates = high ? peakRates : offRates

    // Compare this channel's prices and peak schedule with DeepSeek's official table.
    const warnings = []
    const officialFamily = familyOf(normalized)
    if (officialFamily) {
      const officialOff = officialFamily === 'pro' ? PRO_OFF : FLASH_SEP_OFF
      const officialPeak = officialFamily === 'pro' ? PRO_PEAK : FLASH_SEP_PEAK
      const offBad = !sameTierRates(offRates, officialOff)
      const peakBad = cfg.peakEnabled === true ? !sameTierRates(peakRates, officialPeak) : false
      if (offBad || peakBad) {
        const channelText = cfg.peakEnabled === true
          ? `空闲 ${ratesText(offRates)}，高峰 ${ratesText(peakRates)}`
          : `固定 ${ratesText(offRates)}`
        warnings.push({
          code: 'price-mismatch',
          message: `「${planLabel}」的 ${normalized} 价格与 DeepSeek 官方不一致：渠道${channelText}；官方空闲 ${ratesText(officialOff)}，高峰 ${ratesText(officialPeak)}（每百万：缓存读/未缓存输入/输出）`,
        })
      }
      if (cfg.peakEnabled !== true) {
        warnings.push({
          code: 'peak-mismatch',
          message: `「${planLabel}」未采用 DeepSeek 官方峰谷计价（渠道为固定价，不随官方高峰/空闲时段变化）；官方高峰为北京时间工作日 09:00–12:00、14:00–18:00`,
        })
      }
    }
    return {
      ...base, priced: true, family: configured.key, tier: high ? 'peak' : 'offPeak', rates,
      version: `provider:${configured.key}`, billing, planId, planLabel, reason: null,
      priceSource: 'configured-provider', warnings,
    }
  }

  const isOfficialProvider = provider.includes('deepseek')

  const overrides = options.models && typeof options.models === 'object' ? options.models : {}
  const override = (requested && Object.hasOwn(overrides, requested) && overrides[requested])
    || (normalized && Object.hasOwn(overrides, normalized) && overrides[normalized])
    || null
  if (override && typeof override === 'object') {
    const { rates, tier } = resolveOverride(override, atMs, peakEnabled, holidays)
    return {
      ...base, priced: true, family: 'override', tier, rates,
      version: 'user-override', reason: null, priceSource: 'user-override',
    }
  }

  const family = familyOf(normalized)
  if (!family) return { ...base, reason: 'unknown-model' }
  const priceSource = isOfficialProvider ? 'official' : 'official-fallback'

  if (family === 'pro') {
    if (atMs < LEGACY_BASE_BOUNDARY) {
      return { ...base, priced: true, family, tier: 'legacyBase', rates: PRO_LEGACY, version: PRICE_VERSION, priceSource }
    }
    const high = peakEnabled && isPeakAt(atMs, holidays)
    return {
      ...base, priced: true, family, tier: high ? 'peak' : 'offPeak',
      rates: high ? PRO_PEAK : PRO_OFF, version: PRICE_VERSION, priceSource,
    }
  }

  // Flash family
  if (atMs < LEGACY_BASE_BOUNDARY) {
    return { ...base, priced: true, family, tier: 'legacyBase', rates: FLASH_LEGACY, version: PRICE_VERSION, priceSource }
  }
  const high = peakEnabled && isPeakAt(atMs, holidays)
  if (atMs < FLASH_PRICE_EFFECTIVE_AT) {
    return {
      ...base, priced: true, family, tier: high ? 'peak-aug' : 'offPeak-aug',
      rates: high ? FLASH_AUG_PEAK : FLASH_AUG_OFF, version: 'cny-deepseek-2026-08', priceSource,
    }
  }
  return {
    ...base, priced: true, family, tier: high ? 'peak' : 'offPeak',
    rates: high ? FLASH_SEP_PEAK : FLASH_SEP_OFF, version: PRICE_VERSION, priceSource,
  }
}

/**
 * Estimate the CNY cost of one call.
 *
 *   cost = ( input   * cacheMiss
 *          + output  * output
 *          + cacheRead * cacheHit
 *          + cacheWrite * (cacheWrite rate ?? cacheHit rate)
 *          + reasoning * reasoning rate (default 0) ) / 1_000_000
 *
 * Unpriced calls return `priced: false, costCny: 0` while keeping their usage.
 */
export function estimateCost(usage, model, options = {}) {
  const resolved = resolvePrice(model, options)
  const u = normalizeUsage(usage)
  if (!resolved.priced) return { ...resolved, usage: u, costCny: 0, apiCostCny: 0, equivalentCny: 0, listCostCny: 0, breakdown: null }
  const r = resolved.rates
  const cacheWriteRate = Number.isFinite(r.cacheWrite) ? r.cacheWrite : r.cacheHit
  const reasoningRate = Number.isFinite(r.reasoning) ? r.reasoning : 0
  const breakdown = {
    input: (u.input * r.cacheMiss) / 1e6,
    output: (u.output * r.output) / 1e6,
    cacheRead: (u.cacheRead * r.cacheHit) / 1e6,
    cacheWrite: (u.cacheWrite * cacheWriteRate) / 1e6,
    reasoning: (u.reasoning * reasoningRate) / 1e6,
  }
  let listCost = Object.values(breakdown).reduce((a, b) => a + b, 0)
  if (!Number.isFinite(listCost) || listCost < 0) listCost = 0
  const plan = resolved.billing === 'plan'
  const apiCost = plan ? 0 : listCost
  const equivalent = plan ? listCost : 0
  return {
    ...resolved, pricedModel: resolved.model, usage: u,
    costCny: apiCost, apiCostCny: apiCost, equivalentCny: equivalent, listCostCny: listCost, breakdown,
  }
}
