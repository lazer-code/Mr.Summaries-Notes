import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import postcss from 'postcss'

test('find and replace overlay stacks above editor controls', () => {
  const css = postcss.parse(readFileSync(new URL('./styles.css', import.meta.url), 'utf8'))
  const levels = new Map()
  css.walkRules(rule => {
    for (const selector of rule.selectors) {
      if (!['.search-overlay', '.editor-pane .toolbar', '.app-root .selection-menu', '.context-menu'].includes(selector)) continue
      rule.walkDecls('z-index', declaration => levels.set(selector, Number(declaration.value)))
    }
  })

  const overlay = levels.get('.search-overlay')
  assert.ok(Number.isFinite(overlay))
  for (const selector of ['.editor-pane .toolbar', '.app-root .selection-menu', '.context-menu']) {
    assert.ok(Number.isFinite(levels.get(selector)) && overlay > levels.get(selector), `${selector} must be below the search overlay`)
  }
})

test('workspace stacking is isolated below context menus portaled to the app root', () => {
  const css = postcss.parse(readFileSync(new URL('./styles.css', import.meta.url), 'utf8'))
  const rules = []
  css.walkRules(rule => {
    if (rule.selectors.includes('.app-shell .workspace')) rules.push(rule)
  })
  assert.ok(rules.some(rule => rule.nodes.some(declaration => declaration.prop === 'isolation' && declaration.value === 'isolate')))
  const app = readFileSync(new URL('./App.jsx', import.meta.url), 'utf8')
  assert.match(app, /document\.querySelector\('\.app-root'\) \|\| document\.body/)
})
