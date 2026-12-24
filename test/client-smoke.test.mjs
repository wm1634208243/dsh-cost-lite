import test from 'node:test'
import assert from 'node:assert/strict'

const TODAY = {
  ok: true, period: 'today', calls: 3, unpricedCalls: 0, costCny: 0.2398,
  generatedAt: '2026-12-24T05:30:00.000Z', today: '2026-12-24',
  usage: { input: 100, cacheRead: 500, cacheWrite: 0, output: 200, reasoning: 0 },
  peak: { enabled: true, phase: 'offPeak', weekend: false, holiday: false, prevChangeAt: Date.parse('2026-12-24T04:00:00Z'), nextChangeAt: Date.parse('2026-12-24T06:00:00Z'), nextPhase: 'peak' },
  byModel: {
    'deepseek-flash': { calls: 3, unpricedCalls: 0, costCny: 0.2398, usage: { input: 100, cacheRead: 500, cacheWrite: 0, output: 200, reasoning: 0 } },
  },
  byDay: { '2026-12-24': { calls: 3, unpricedCalls: 0, costCny: 0.2398 } },
  byChannel: {
    official: { calls: 3, unpricedCalls: 0, costCny: 0.2398, equivalentCny: 0, usage: { input: 100, cacheRead: 500, cacheWrite: 0, output: 200, reasoning: 0 } },
    'third-party': { calls: 0, unpricedCalls: 0, costCny: 0, equivalentCny: 0, usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, reasoning: 0 } },
  },
  byHour: {
    '09': { calls: 1, unpricedCalls: 0, costCny: 0.1 },
    '13': { calls: 2, unpricedCalls: 0, costCny: 0.1398 },
  },
}

const WEEK = {
  ok: true, period: '7d', calls: 5, unpricedCalls: 1, costCny: 0.5,
  generatedAt: '2026-12-24T05:30:00.000Z', today: '2026-12-24',
  usage: { input: 900, cacheRead: 1500, cacheWrite: 0, output: 300, reasoning: 0 },
  peak: { enabled: true, phase: 'offPeak', weekend: false, holiday: false, prevChangeAt: Date.parse('2026-12-24T04:00:00Z'), nextChangeAt: Date.parse('2026-12-24T06:00:00Z'), nextPhase: 'peak' },
  byModel: {
    'deepseek-flash': { calls: 4, unpricedCalls: 0, costCny: 0.5, usage: { input: 900, cacheRead: 1500, cacheWrite: 0, output: 300, reasoning: 0 } },
    'other-model': { calls: 1, unpricedCalls: 1, costCny: 0, usage: { input: 10, cacheRead: 0, cacheWrite: 0, output: 20, reasoning: 0 } },
  },
  byDay: {
    '2026-12-23': { calls: 2, unpricedCalls: 0, costCny: 0.2 },
    '2026-12-24': { calls: 3, unpricedCalls: 1, costCny: 0.3 },
  },
}

const SESSION = { ...TODAY, period: 'total' }
const TURN = { ok: true, calls: 2, costCny: 0.05, unpricedCalls: 0, usage: { input: 10, cacheRead: 20, cacheWrite: 0, output: 30, reasoning: 0 } }
const BALANCE = { ok: true, balance: { currency: 'CNY', totalBalance: 46.84, grantedBalance: 0, toppedUpBalance: 46.84, source: 'account' } }
const PLATFORM = { ok: true, platform: { date: '2026-12-24', currency: 'CNY', costCny: 5.69, requests: 422, tokens: 94638613, breakdown: { cacheHit: { tokens: 1, costCny: 1 }, cacheMiss: { tokens: 1, costCny: 1 }, output: { tokens: 1, costCny: 1 }, prompt: { tokens: 0, costCny: 0 }, requests: { count: 422, costCny: 0 } }, month: { costCny: 5.69, requests: 422, tokens: 94638613 }, fetchedAt: '2026-12-24T05:30:00.000Z' } }

function textOf(node) {
  if (node === null || node === undefined || node === false) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return (node.children || []).map(textOf).join('')
}

function findElement(node, predicate) {
  if (!node || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) { const hit = findElement(child, predicate); if (hit) return hit }
    return null
  }
  if (predicate(node)) return node
  for (const child of node.children || []) { const hit = findElement(child, predicate); if (hit) return hit }
  return null
}

test('client.js registers chip + dialog + turn + composer entries and reads Host routes', async () => {
  let captured = null
  const previousWindow = globalThis.window
  const previousFetch = globalThis.fetch
  const fetchCalls = []
  const responses = new Map([
    ['/dsh-cost-lite/report?period=today', TODAY],
    ['/dsh-cost-lite/report?period=7d', WEEK],
    ['/dsh-cost-lite/report?period=total&sessionId=sess-1', SESSION],
    ['/dsh-cost-lite/turn?sessionId=sess-1&turn=2', TURN],
    ['/dsh-cost-lite/balance?refresh=0', BALANCE],
    ['/dsh-cost-lite/platform?refresh=0', PLATFORM],
  ])
  globalThis.window = { __ModuleLoader__: { load(definition) { captured = definition } } }
  globalThis.fetch = async url => {
    fetchCalls.push(url)
    const body = responses.get(url)
    if (!body) return { ok: false, status: 404, async json() { return { ok: false, error: 'not found' } } }
    return { ok: true, status: 200, async json() { return body } }
  }

  try {
    await import(`../client.js?smoke=${Date.now()}`)
    assert.equal(captured?.id, 'dsh-cost-lite')

    const fakeReact = {
      createElement(type, props, ...children) { if (typeof type === 'function') return type({ ...(props || {}), children }); return { type, props, children } },
      useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
      useState(init) { return [typeof init === 'function' ? init() : init, () => {}] },
      useRef(init) { return { current: init } },
      useEffect() {},
    }
    const plugin = captured.factory(name => (name === 'react' ? fakeReact : null))
    assert.deepEqual(plugin.inject, ['slots'])

    const registered = []
    const effects = []
    const injectedSlots = []
    const ctx = {
      effect(fn) { const dispose = fn(); effects.push(dispose); return () => {} },
      slots: {
        register(definition, component) { const reg = { definition, component }; registered.push(reg); return reg },
        inject(name, generator) { injectedSlots.push(name); for (const _ of generator()) { /* collect */ } },
      },
    }
    plugin.apply(ctx)
    assert.deepEqual(injectedSlots, [
      'sidebar.footer.action', 'shell.overlay', 'conversation.chat.turnTail', 'conversation.composer.dock',
    ])
    assert.deepEqual(registered.map(r => r.definition.name), injectedSlots)
    const comp = name => registered.find(r => r.definition.name === name).component

    // --- sidebar card: balance + today + peak progress ---
    const card = comp('sidebar.footer.action')
    const firstCard = card()
    assert.equal(firstCard.type, 'div')
    assert.match(textOf(firstCard), /余额/)
    assert.match(textOf(firstCard), /今日/)
    await new Promise(resolve => setTimeout(resolve, 10))
    const readyCard = card()
    const cardText = textOf(readyCard)
    assert.match(cardText, /余额¥46\.84/)
    assert.match(cardText, /本机今日¥0\.2398/)
    assert.match(cardText, /官方今日¥5\.6900 ↗/)
    assert.match(cardText, /平价/)
    assert.match(cardText, /30 分钟后进入高峰/)
    assert.match(cardText, /Cost Lite/)
    const animSpans = []
    const collectAnim = node => {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) { for (const c of node) collectAnim(c); return }
      if (node.props && node.props.className === 'dcl-val-anim') animSpans.push(node)
      for (const c of node.children || []) collectAnim(c)
    }
    collectAnim(readyCard)
    const numSpans = []
    const collectNum = node => {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) { for (const c of node) collectNum(c); return }
      if (node.props && typeof node.props.className === 'string' && node.props.className.includes('dcl-animated-number')) numSpans.push(node)
      for (const c of node.children || []) collectNum(c)
    }
    collectNum(readyCard)
    assert.ok(numSpans.length >= 3, 'balance/today/official values are animated number spans')
    const mark = findElement(readyCard, n => n.props && n.props.className === 'dcl-mark')
    assert.ok(mark)
    assert.equal(mark.children.length, 3)
    assert.ok(mark.children.every(child => child.type === 'i'))
    assert.equal(textOf(mark), '')
    const officialLink = findElement(readyCard, n => n.type === 'a')
    assert.ok(officialLink)
    assert.equal(officialLink.props.href, 'https://platform.deepseek.com/usage')
    assert.equal(officialLink.props.target, '_blank')
    assert.equal(officialLink.props.rel, 'noopener noreferrer')
    assert.equal(typeof officialLink.props.onClick, 'function')
    assert.equal(readyCard.props['data-phase'], 'offPeak')
    assert.match(readyCard.props.title, /3 次调用/)
    const bar = findElement(readyCard, n => n.props && n.props.className === 'dcl-peakbar')
    assert.ok(bar)
    assert.equal(bar.children[0].props.style.width, '75.0%') // 90 of 120 minutes into the off-peak phase

    // --- dialog opens on chip click ---
    readyCard.props.onClick()
    const dialog = comp('shell.overlay')
    void dialog() // opening triggers loadPlatform()
    await new Promise(resolve => setTimeout(resolve, 10))
    const tree = dialog()
    const allText = textOf(tree)
    assert.match(allText, /官方平台 · 今日/)
    assert.match(allText, /官方消费 ¥5\.6900 · 422 次 · 94,638,613 tokens/)
    assert.match(allText, /官方与本机官方渠道估算差额 \+¥5\.4502/)
    assert.match(allText, /官方 DeepSeek API/)
    assert.match(allText, /第三方渠道（API \/ 订阅）/)
    assert.match(allText, /打开官方用量信息页面 ↗/)
    assert.ok(fetchCalls.includes('/dsh-cost-lite/platform?refresh=0'))
    const dialogLink = findElement(tree, n => n.type === 'a' && n.props && n.props.href === 'https://platform.deepseek.com/usage')
    assert.ok(dialogLink)
    assert.match(allText, /DSH Cost Lite · 费用账本/)
    assert.match(allText, /¥0\.2398/)
    assert.match(allText, /按模型/)
    assert.match(allText, /deepseek-flash/)
    assert.match(allText, /当前计价：平价/)
    assert.match(allText, /缓存命中率/)
    assert.match(allText, /83\.3%/) // 500 / (100 + 500)
    assert.match(allText, /费用趋势 · 今日按小时/)
    const chartSvg = findElement(tree, n => n.type === 'svg' && n.props && n.props.role === 'img')
    assert.ok(chartSvg)
    const areaPath = findElement(tree, n => n.type === 'path' && n.props && typeof n.props.d === 'string' && n.props.fill === 'url(#dclChartFill)')
    assert.ok(areaPath)
    const donutCircles = []
    const collect = (node, pred, out) => {
      if (!node || typeof node !== 'object') return
      if (Array.isArray(node)) { for (const c of node) collect(c, pred, out); return }
      if (pred(node)) out.push(node)
      for (const c of node.children || []) collect(c, pred, out)
    }
    collect(tree, n => n.type === 'circle' && typeof n.props.strokeDasharray === 'string', donutCircles)
    assert.equal(donutCircles.length, 3) // cacheRead, input, output
    assert.equal(tree.props.onMouseDown !== undefined, true)

    // --- switch to 7d tab, should fetch and render trend bars ---
    const weekTab = findElement(tree, n => n.type === 'button' && textOf(n.children) === '近 7 天')
    assert.ok(weekTab, '7d tab exists')
    weekTab.props.onClick()
    await new Promise(resolve => setTimeout(resolve, 10))
    const weekTree = dialog()
    const weekText = textOf(weekTree)
    assert.match(weekText, /¥0\.5000/)
    assert.match(weekText, /按天趋势 · 近 7 天/)
    assert.match(weekText, /other-model/)
    const bars = []
    collect(weekTree, n => n.type === 'rect' && n.props && typeof n.props.rx === 'number' && n.props.height !== undefined, bars)
    assert.ok(bars.length >= 2)
    assert.match(weekText, /未定价 1 次/)
    assert.ok(fetchCalls.includes('/dsh-cost-lite/report?period=7d'))

    // --- close button hides dialog ---
    const closeBtn = findElement(weekTree, n => n.type === 'button' && n.props['aria-label'] === '关闭')
    assert.ok(closeBtn)
    const bodyEl = findElement(weekTree, n => n.props && n.props.className === 'dcl-body')
    assert.ok(bodyEl, 'scrollable body exists')
    assert.equal(findElement(bodyEl, n => n.props && n.props['aria-label'] === '关闭'), null, 'close button must stay outside scroll area')
    closeBtn.props.onClick()
    assert.equal(dialog(), null)

    // --- per-turn line ---
    const Turn = comp('conversation.chat.turnTail')
    assert.equal(Turn({ sessionId: 'sess-1', turn: { turn: 2 } }), null) // loading first
    await new Promise(resolve => setTimeout(resolve, 10))
    const turnEl = Turn({ sessionId: 'sess-1', turn: { turn: 2 } })
    assert.equal(textOf(turnEl), '本轮 ¥0.0500 · 2 次调用')
    assert.equal(Turn({ sessionId: 'sess-1', turn: { start: { data: { turn: 2 } } } }).props !== undefined, true)
    assert.equal(Turn({ sessionId: null, turn: 2 }), null)

    // --- composer dock per-session cost ---
    const Dock = comp('conversation.composer.dock')
    assert.equal(Dock({ sessionId: 'sess-1' }), null) // loading first
    await new Promise(resolve => setTimeout(resolve, 10))
    const dockEl = Dock({ sessionId: 'sess-1' })
    assert.equal(textOf(dockEl), '本会话 ¥0.2398 · 3 次')
    assert.equal(Dock({}), null)

    for (const dispose of effects) { if (typeof dispose === 'function') dispose() }
  } finally {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
    if (previousFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = previousFetch
  }
})

test('client.js shows plan equivalent totals and a 订阅方案 section for subscription providers', async () => {
  let captured = null
  const previousWindow = globalThis.window
  const previousFetch = globalThis.fetch
  const PLAN_TODAY = {
    ok: true, period: 'today', calls: 1, unpricedCalls: 0, costCny: 0, equivalentCny: 0.5, totalCny: 0.5,
    generatedAt: '2026-12-24T05:30:00.000Z', today: '2026-12-24',
    usage: { input: 1000, cacheRead: 2000, cacheWrite: 0, output: 300, reasoning: 0 },
    peak: { enabled: true, phase: 'offPeak', weekend: false, holiday: false, prevChangeAt: Date.parse('2026-12-24T04:00:00Z'), nextChangeAt: Date.parse('2026-12-24T06:00:00Z'), nextPhase: 'peak' },
    byModel: { 'deepseek-v4.1-flash': { calls: 1, unpricedCalls: 0, costCny: 0, equivalentCny: 0.5, usage: { input: 1000, cacheRead: 2000, cacheWrite: 0, output: 300, reasoning: 0 } } },
    byDay: { '2026-12-24': { calls: 1, unpricedCalls: 0, costCny: 0, equivalentCny: 0.5 } },
    byHour: { '13': { calls: 1, unpricedCalls: 0, costCny: 0, equivalentCny: 0.5 } },
    byPlan: { alibaba: { planId: 'alibaba', planLabel: '阿里百炼 Coding Plan', calls: 1, unpricedCalls: 0, costCny: 0, equivalentCny: 0.5, usage: { input: 1000, cacheRead: 2000, cacheWrite: 0, output: 300, reasoning: 0 } } },
    byChannel: {
      official: { calls: 0, unpricedCalls: 0, costCny: 0, equivalentCny: 0, usage: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0, reasoning: 0 } },
      'third-party': { calls: 1, unpricedCalls: 0, costCny: 0, equivalentCny: 0.5, usage: { input: 1000, cacheRead: 2000, cacheWrite: 0, output: 300, reasoning: 0 } },
    },
    warnings: [
      { code: 'price-mismatch', message: '「阿里百炼 Coding Plan」的 deepseek-v4.1-flash 价格与 DeepSeek 官方不一致：渠道固定 ¥0.03/¥1.50/¥6.00；官方空闲 ¥0.02/¥1.00/¥4.00，高峰 ¥0.04/¥2.00/¥8.00（每百万：缓存读/未缓存输入/输出）', count: 1 },
      { code: 'peak-mismatch', message: '「阿里百炼 Coding Plan」未采用 DeepSeek 官方峰谷计价（渠道为固定价，不随官方高峰/空闲时段变化）；官方高峰为北京时间工作日 09:00–12:00、14:00–18:00', count: 1 },
    ],
  }
  const responses = new Map([
    ['/dsh-cost-lite/report?period=today', PLAN_TODAY],
    ['/dsh-cost-lite/balance?refresh=0', { ok: true, balance: null, error: 'n/a' }],
    ['/dsh-cost-lite/platform?refresh=0', { ok: true, platform: null, error: 'n/a' }],
  ])
  globalThis.window = { __ModuleLoader__: { load(definition) { captured = definition } } }
  globalThis.fetch = async url => {
    const body = responses.get(url) || { ok: false, error: 'not found' }
    return { ok: responses.has(url), status: responses.has(url) ? 200 : 404, async json() { return body } }
  }
  try {
    await import(`../client.js?planSmoke=${Date.now()}`)
    const fakeReact = {
      createElement(type, props, ...children) { if (typeof type === 'function') return type({ ...(props || {}), children }); return { type, props, children } },
      useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
      useState(init) { return [typeof init === 'function' ? init() : init, () => {}] },
      useRef(init) { return { current: init } },
      useEffect() {},
    }
    const plugin = captured.factory(name => (name === 'react' ? fakeReact : null))
    const registered = []
    const ctx = {
      effect(fn) { fn(); return () => {} },
      slots: {
        register(definition, component) { const reg = { definition, component }; registered.push(reg); return reg },
        inject(_name, generator) { for (const _ of generator()) { /* collect */ } },
      },
    }
    plugin.apply(ctx)
    const comp = name => registered.find(r => r.definition.name === name).component
    const card = comp('sidebar.footer.action')
    card()
    await new Promise(resolve => setTimeout(resolve, 10))
    const cardText = textOf(card())
    assert.match(cardText, /本机今日¥0\.5000/)

    // Mismatch warnings pop up as an alert while the dialog is closed.
    const overlay = comp('shell.overlay')
    const alertTree = overlay()
    const alertText = textOf(alertTree)
    assert.match(alertText, /计费口径提醒/)
    assert.match(alertText, /价格与 DeepSeek 官方不一致/)
    assert.match(alertText, /未采用 DeepSeek 官方峰谷计价/)
    assert.match(alertText, /price-mismatch/)
    const dismissBtn = findElement(alertTree, n => n.type === 'button' && textOf(n.children) === '知道了')
    assert.ok(dismissBtn)
    dismissBtn.props.onClick()
    assert.equal(overlay(), null)

    card().props.onClick()
    const tree = comp('shell.overlay')()
    assert.match(textOf(tree), /计费口径提醒/)
    const allText = textOf(tree)
    assert.match(allText, /按量 ¥0\.0000 \+ 订阅等值 ¥0\.5000/)
    assert.match(allText, /订阅方案 · API 等值（非实付）/)
    assert.match(allText, /阿里百炼 Coding Plan/)
    assert.match(allText, /¥0\.5000 等值 · 1 次/)
    assert.match(allText, /按量实付 ¥0\.0000/)
    assert.match(allText, /官方 DeepSeek API/)
    assert.match(allText, /第三方渠道（API \/ 订阅）/)
  } finally {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
    if (previousFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = previousFetch
  }
})
