import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import postcss from 'postcss'

test('editor page has a bounded surface against themed workspace backgrounds', () => {
  const css = postcss.parse(readFileSync(new URL('./styles.css', import.meta.url), 'utf8'))
  const rule = selector => css.nodes.findLast(node => node.type === 'rule' && node.selectors.includes(selector))
  const declarations = selector => Object.fromEntries(rule(selector).nodes.filter(node => node.type === 'decl').map(node => [node.prop, node.value]))
  const surface = declarations('.editor-pane .editor-surface')
  assert.equal(surface.width, '100%')
  assert.match(surface['max-width'], /^\d+px$/)
  assert.match(surface.padding, /^clamp\(/)
  assert.match(surface.border, /^1px solid /)
  assert.notEqual(surface['box-shadow'], 'none')
  for (const theme of ['light', 'dark']) {
    const canvas = declarations(`.theme-${theme} .app-shell .editor-pane`)
    const page = theme === 'light' ? surface : declarations('.theme-dark .editor-pane .editor-surface')
    assert.ok(canvas.background)
    assert.notEqual(canvas.background, page.background)
  }
  const print = css.nodes.findLast(node => node.type === 'atrule' && node.name === 'media' && node.params === 'print' && node.nodes.some(rule => rule.selectors?.includes('.theme-dark .editor-pane .editor-surface')))
  const reset = print.nodes.find(node => node.selectors?.includes('.theme-dark .editor-pane .editor-surface'))
  assert.ok(reset.nodes.some(node => node.prop === 'box-shadow' && node.value === 'none'))
})
