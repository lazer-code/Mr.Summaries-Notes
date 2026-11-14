import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import postcss from 'postcss'
import { createServer } from 'vite'

test('inline equations preserve their position and use an inline node view in RTL text', async () => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' })
  try {
    const { MathNode, MathNodeView } = await server.ssrLoadModule('/src/App.jsx')
    const schema = getSchema([StarterKit, MathNode])
    const latex = 'f=\\left\\lbrack a,b\\right\\rbrack\\to\\mathbb{R}*{+}'
    const inlineRule = schema.nodes.math.spec.parseDOM.find(rule => rule.tag === 'span[data-math-inline]')
    const attrs = inlineRule.getAttrs({ getAttribute: name => name === 'data-math-inline' ? latex : null })
    const math = schema.nodes.math.create(attrs)
    const paragraph = schema.nodes.paragraph.create(null, [schema.text('על ידי '), math, schema.text('וגם')])
    assert.equal(paragraph.child(1).attrs.latex, latex)
    assert.equal(paragraph.child(1).attrs.display, false)
    assert.equal(paragraph.child(2).text, 'וגם')
    const view = renderToStaticMarkup(React.createElement(MathNodeView, { node: math, getPos: () => 8 }))
    assert.match(view, /^<span[^>]*class="math-node math-inline"/)
    assert.match(view, /<math-field\b/)

    const block = schema.nodes.math.create({ latex: 'x^2', display: true })
    const blockView = renderToStaticMarkup(React.createElement(MathNodeView, { node: block, getPos: () => 1 }))
    assert.match(blockView, /^<div[^>]*class="math-node math-block"/)
  } finally {
    await server.close()
  }
})

test('inline math inherits sentence color and isolates left-to-right math in RTL text', () => {
  const css = postcss.parse(readFileSync(new URL('./styles.css', import.meta.url), 'utf8'))
  const rule = selector => css.nodes.find(node => node.type === 'rule' && node.selectors.includes(selector))
  const has = (node, prop, value) => node.nodes.some(decl => decl.prop === prop && decl.value === value)
  assert.ok(has(rule('.math-node.math-inline'), 'unicode-bidi', 'isolate'))
  assert.ok(has(rule('.math-node.math-inline'), 'vertical-align', 'baseline'))
  assert.ok(has(rule('.math-node.math-inline math-field'), 'color', 'inherit'))
  assert.ok(has(rule('.math-node.math-inline math-field'), 'font-size', '1em'))
  assert.ok(has(rule('.math-node.math-inline math-field'), 'padding', '0'))
  assert.ok(has(rule('.math-node.math-inline math-field::part(container)'), 'padding-inline', '0'))
  assert.ok(has(rule('.math-node.math-inline math-field::part(content)'), 'padding-inline', '0'))
})

test('ordinary editor updates do not reopen the equation editor', () => {
  const app = readFileSync(new URL('./App.jsx', import.meta.url), 'utf8')
  const update = app.match(/onUpdate\(\{ editor: e \}\) \{([\s\S]*?)\n    \}/)
  assert.ok(update, 'editor update handler must exist')
  assert.doesNotMatch(update[1], /\b(?:openEquation|setEquation)\s*\(/)
})
