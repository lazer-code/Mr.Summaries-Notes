import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import postcss from 'postcss'
import { createServer } from 'vite'

test('contents dock reserves space beside the page and stacks in narrow containers', () => {
  const css = postcss.parse(readFileSync(new URL('./styles.css', import.meta.url), 'utf8'))
  const rule = (nodes, selector) => nodes.find(node => node.type === 'rule' && node.selectors.includes(selector))
  const has = (node, prop, value) => node.nodes.some(decl => decl.prop === prop && decl.value === value)
  assert.ok(has(rule(css.nodes, '.document-layout'), 'display', 'flex'))
  assert.ok(has(rule(css.nodes, '.document-layout>.toc-dock'), 'flex', '0 0 220px'))
  assert.ok(has(rule(css.nodes, '.document-layout.side-left>.toc-dock'), 'order', '-1'))
  const narrow = css.nodes.find(node => node.type === 'atrule' && node.name === 'container' && node.params === '(max-width:700px)')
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
