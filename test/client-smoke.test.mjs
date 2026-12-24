import test from 'node:test'
import assert from 'node:assert/strict'

test('client.js registers a sidebar footer chip and renders today cost from the host route', async () => {
  let captured = null
  const previousWindow = globalThis.window
  const previousFetch = globalThis.fetch
  globalThis.window = { __ModuleLoader__: { load(definition) { captured = definition } } }
  globalThis.fetch = async (url) => {
    assert.equal(url, '/dsh-cost-lite/report?period=today')
    return {
      ok: true,
      status: 200,
      async json() {
        return { ok: true, calls: 3, costCny: 0.0121, usage: { input: 1, output: 2, cacheRead: 3 } }
      },
    }
  }

  try {
    await import(`../client.js?smoke=${Date.now()}`)
    assert.equal(captured?.id, 'dsh-cost-lite')
    assert.equal(typeof captured.factory, 'function')

    const fakeReact = {
      createElement(type, props, ...children) { return { type, props, children } },
      useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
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
    assert.deepEqual(injectedSlots, ['sidebar.footer.action'])
    assert.equal(registered.length, 1)
    assert.equal(registered[0].definition.name, 'sidebar.footer.action')
    assert.equal(registered[0].definition.id, 'dsh-cost-lite-today')
    assert.equal(typeof registered[0].component, 'function')

    // Let the mocked fetch resolve and publish the ready state.
    await new Promise(resolve => setTimeout(resolve, 10))
    const element = registered[0].component({ wide: true })
    assert.equal(element.type, 'button')
    assert.match(String(element.children[0]), /^今日 ¥0\.0121$/)
    assert.match(element.props.title, /3 次调用/)
    assert.equal(element.props['aria-label'], element.props.title)
    assert.equal(typeof element.props.onClick, 'function')

    // Clicking triggers another fetch without throwing.
    element.props.onClick()
    await new Promise(resolve => setTimeout(resolve, 10))
    for (const dispose of effects) { if (typeof dispose === 'function') dispose() }
  } finally {
    if (previousWindow === undefined) delete globalThis.window
    else globalThis.window = previousWindow
    if (previousFetch === undefined) delete globalThis.fetch
    else globalThis.fetch = previousFetch
  }
})
