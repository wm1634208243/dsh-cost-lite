/**
 * Browser half of dsh-cost-lite.
 *
 * One contribution: a small "今日 ¥x.xxxx" chip in `sidebar.footer.action`.
 * It reads the host's read-only route `GET /dsh-cost-lite/report?period=today`
 * on mount, every 30 s, and on click. No host package is imported; the chip
 * only uses React (provided by the Client module loader) and inline styles so
 * it does not depend on a CSS pipeline or theme-specific class names.
 */
window.__ModuleLoader__.load({
  id: 'dsh-cost-lite',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const ENDPOINT = '/dsh-cost-lite/report?period=today'
    const REFRESH_MS = 30_000

    function formatCny(value) {
      const n = Number(value)
      if (!Number.isFinite(n) || n <= 0) return '¥0.0000'
      return `¥${n.toFixed(n < 0.0001 ? 8 : 4)}`
    }

    return {
      inject: ['slots'],

      apply(ctx) {
        let state = { status: 'loading', value: null, error: '' }
        const listeners = new Set()
        let disposed = false
        let timer = null

        const publish = next => {
          state = next
          for (const fn of [...listeners]) {
            try { fn() } catch {}
          }
        }

        const refresh = async () => {
          if (disposed) return
          try {
            const response = await fetch(ENDPOINT, { headers: { accept: 'application/json' } })
            const body = await response.json().catch(() => null)
            if (disposed) return
            if (!response.ok || !body || body.ok !== true) {
              throw new Error(body && typeof body.error === 'string' ? body.error : `HTTP ${response.status}`)
            }
            publish({ status: 'ready', value: body, error: '' })
          } catch (error) {
            if (disposed) return
            publish({ status: 'error', value: null, error: String((error && error.message) || error) })
          }
        }

        ctx.effect(() => {
          void refresh()
          timer = setInterval(() => { void refresh() }, REFRESH_MS)
          return () => {
            disposed = true
            if (timer !== null) clearInterval(timer)
            listeners.clear()
          }
        }, 'dsh-cost-lite: today cost polling')

        const TodayCostChip = () => {
          const snapshot = React.useSyncExternalStore(
            listener => { listeners.add(listener); return () => { listeners.delete(listener) } },
            () => state,
            () => state,
          )
          const ready = snapshot.status === 'ready' && snapshot.value
          let label = '今日 …'
          if (ready) label = `今日 ${formatCny(snapshot.value.costCny)}`
          else if (snapshot.status === 'error') label = '今日 读取失败'
          const title = ready
            ? `dsh-cost-lite 今日：${snapshot.value.calls} 次调用，估算 ${formatCny(snapshot.value.costCny)}（CNY）。点击刷新；仅统计本机 DSH 账本。`
            : 'dsh-cost-lite：点击刷新（今日费用）'
          return h('button', {
            type: 'button',
            className: 'dsh-cost-lite-chip',
            title,
            'aria-label': title,
            onClick: () => { void refresh() },
            style: {
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              maxWidth: '100%',
              padding: '4px 9px',
              border: '1px solid var(--dsw-alias-border-subtle, rgba(128,128,128,0.28))',
              borderRadius: '8px',
              background: snapshot.status === 'error'
                ? 'var(--dsw-alias-bg-warning, transparent)'
                : 'transparent',
              color: 'var(--dsw-alias-label-secondary, inherit)',
              font: 'inherit',
              fontSize: '12px',
              lineHeight: '16px',
              whiteSpace: 'nowrap',
              cursor: 'pointer',
            },
          }, label)
        }

        ctx.slots.inject('sidebar.footer.action', function* () {
          yield ctx.slots.register({
            name: 'sidebar.footer.action',
            id: 'dsh-cost-lite-today',
            order: 55,
          }, TodayCostChip)
        })
      },
    }
  },
})
