import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import postcss from 'postcss'
import { createServer } from 'vite'

test('page stays centered with either contents side and open or closed', () => {
  const css = postcss.parse(readFileSync(new URL('./styles.css', import.meta.url), 'utf8'))
  const rule = (nodes, selector) => nodes.find(node => node.type === 'rule' && node.selectors.includes(selector))
  const has = (node, prop, value) => node.nodes.some(decl => decl.prop === prop && decl.value === value)
  const layout = rule(css.nodes, '.document-layout')
  assert.ok(has(layout, 'display', 'grid'))
  assert.ok(has(layout, 'grid-template-columns', 'var(--toc-space) minmax(0,1fr) var(--toc-space)'))
  assert.ok(has(layout, '--toc-space', '220px'))
  assert.ok(has(rule(css.nodes, '.document-layout.toc-collapsed'), '--toc-space', '34px'))
  assert.ok(has(rule(css.nodes, '.document-layout.toc-absent'), '--toc-space', '0px'))
  assert.ok(has(rule(css.nodes, '.document-layout>.editor-surface'), 'grid-column', '2'))
  assert.ok(has(rule(css.nodes, '.document-layout>.toc-dock'), 'grid-column', '3'))
  assert.ok(has(rule(css.nodes, '.document-layout.side-left>.toc-dock'), 'grid-column', '1'))
  const narrow = css.nodes.find(node => node.type === 'atrule' && node.name === 'container' && node.params === '(max-width:900px)')
  assert.ok(has(rule(narrow.nodes, '.document-layout'), 'display', 'flex'))
  assert.ok(has(rule(narrow.nodes, '.document-layout'), 'flex-direction', 'column'))
  assert.ok(has(rule(narrow.nodes, '.document-layout>.toc-dock'), 'order', '-1'))
})

test('contents panel exposes side, visibility, and heading controls in either direction', async () => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' })
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => null } })
  try {
    const { TocPanel } = await server.ssrLoadModule('/src/App.jsx')
    const editor = { state: { doc: { descendants: visit => visit({ type: { name: 'heading' }, textContent: 'Chapter', attrs: { level: 1 } }, 0) } } }
    for (const [side, direction] of [['left', 'rtl'], ['right', 'ltr']]) {
      const props = { editor, side, direction, open: true, setOpen() {}, setSide() {} }
      const html = renderToStaticMarkup(React.createElement(TocPanel, props))
      assert.match(html, new RegExp(`dir="${direction}"`))
      assert.match(html, new RegExp(`Move contents to ${side === 'left' ? 'right' : 'left'}`))
      assert.match(html, /Hide table of contents/)
      assert.match(html, />Chapter<\/button>/)
      const closed = renderToStaticMarkup(React.createElement(TocPanel, { ...props, open: false }))
      assert.match(closed, /Show table of contents/)
    }
  } finally {
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage)
    else delete globalThis.localStorage
    await server.close()
  }
})
