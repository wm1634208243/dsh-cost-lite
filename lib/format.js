/** Human-readable rendering of a summarize() report. */

const PERIOD_LABEL = { today: '今日', '7d': '近 7 天', total: '全部' }

export function formatCny(value) {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return '¥0.0000'
  const digits = n < 0.0001 ? 8 : 4
  return `¥${n.toFixed(digits)}`
}

function formatTokens(value) {
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? Math.round(n).toLocaleString('en-US') : '0'
}

function usageLine(usage) {
  const u = usage || {}
  return `未缓存输入 ${formatTokens(u.input)} · 缓存读取 ${formatTokens(u.cacheRead)} · 缓存写入 ${formatTokens(u.cacheWrite)} · 输出 ${formatTokens(u.output)}`
}

export function formatSummary(summary) {
  const s = summary || {}
  const label = PERIOD_LABEL[s.period] || s.period || '今日'
  const lines = []
  lines.push(`DSH Cost Lite · ${label}（${s.today || ''}）`)
  const apiCost = Number(s.costCny) || 0
  const equivalent = Number(s.equivalentCny) || 0
  const totalCost = apiCost + equivalent
  lines.push(`调用 ${s.calls ?? 0} 次 · 估算费用 ${formatCny(totalCost)}（CNY；按内置峰谷价估算，不等于官方账单）`)
  if (equivalent > 0) {
    lines.push(`其中：按量估算 ${formatCny(apiCost)} · 订阅等值 ${formatCny(equivalent)}（按模型列表价折算，不是实付）`)
  }
  if (!s.calls) {
    lines.push('该周期没有记录。')
    return lines.join('\n')
  }
  if (s.peak?.enabled) {
    let phaseText = s.peak.phase === 'peak' ? '高峰' : '平价'
    if (s.peak.weekend) phaseText += '（周末全天平价）'
    else if (s.peak.holiday) phaseText += '（节假日全天平价）'
    if (s.peak.nextChangeAt && s.generatedAt) {
      const minutes = Math.max(0, Math.ceil((s.peak.nextChangeAt - Date.parse(s.generatedAt)) / 60_000))
      phaseText += ` · 约 ${minutes} 分钟后${s.peak.nextPhase === 'peak' ? '进入高峰' : '回到平价'}`
    }
    lines.push(`当前计价：${phaseText}`)
  }
  lines.push(`Token：${usageLine(s.usage)}`)
  if (s.unpricedCalls > 0) {
    lines.push(`注意：其中 ${s.unpricedCalls} 次调用未定价（非 DeepSeek 官方渠道或未知模型），token 已记录，费用按 0 计。`)
  }
  const models = Object.entries(s.byModel || {})
  if (models.length) {
    lines.push('按模型：')
    for (const [name, row] of models.slice(0, 8)) {
      const unpriced = row.unpricedCalls ? `，未定价 ${row.unpricedCalls}` : ''
      const rowTotal = (Number(row.costCny) || 0) + (Number(row.equivalentCny) || 0)
      const eqNote = Number(row.equivalentCny) > 0 ? '（含订阅等值）' : ''
      lines.push(`  - ${name}：${formatCny(rowTotal)}${eqNote} · ${row.calls} 次${unpriced} · ${usageLine(row.usage)}`)
    }
  }
  const channels = s.byChannel || {}
  const officialCh = channels.official
  const thirdPartyCh = channels['third-party']
  if (officialCh || thirdPartyCh) {
    const offApi = Number(officialCh && officialCh.costCny) || 0
    const offEq = Number(officialCh && officialCh.equivalentCny) || 0
    const thirdApi = Number(thirdPartyCh && thirdPartyCh.costCny) || 0
    const thirdEq = Number(thirdPartyCh && thirdPartyCh.equivalentCny) || 0
    lines.push(`官方 DeepSeek 渠道：${formatCny(offApi + offEq)} · ${officialCh ? officialCh.calls : 0} 次`)
    lines.push(`第三方渠道：${formatCny(thirdApi + thirdEq)} · ${thirdPartyCh ? thirdPartyCh.calls : 0} 次${thirdEq > 0 ? `（按量 ${formatCny(thirdApi)} + 订阅等值 ${formatCny(thirdEq)}）` : ''}`)
  }
  const plans = Object.entries(s.byPlan || {})
  if (plans.length) {
    lines.push('订阅方案：')
    for (const [id, row] of plans) {
      lines.push(`  - ${row.planLabel || id}：等值 ${formatCny(row.equivalentCny)} · ${row.calls} 次 · 按量实付 ${formatCny(row.costCny)}`)
    }
  }
  const sessions = Object.entries(s.bySession || {})
  if (sessions.length > 1) {
    lines.push('按会话：')
    for (const [id, row] of sessions.slice(0, 5)) {
      const short = id.length > 24 ? `${id.slice(0, 12)}…${id.slice(-8)}` : id
      lines.push(`  - ${short}：${formatCny(row.costCny)} · ${row.calls} 次`)
    }
  }
  lines.push('提醒：只统计本机 DSH 账本中入账的调用；平台账号级消费、其他客户端与升级/改价前的用量不在此数内。')
  return lines.join('\n')
}
