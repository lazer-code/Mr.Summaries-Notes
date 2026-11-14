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
