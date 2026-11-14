import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import postcss from 'postcss'

const stylesheet = postcss.parse(readFileSync(new URL('./styles.css', import.meta.url), 'utf8'))

function declaration(selector, property) {
  let result
  stylesheet.walkRules(rule => {
    if (!rule.selectors.some(value => value.replace(/\s/g, '') === selector.replace(/\s/g, ''))) return
    rule.walkDecls(property, decl => { result = decl })
  })
  return result
}

test('default list paragraphs and items have compact vertical spacing', () => {
  const paragraphMargin = declaration('.editor-content li>p', 'margin')
  const itemMargin = declaration('.editor-content li', 'margin')
  const lineHeight = declaration('.editor-content li>p', 'line-height')

  assert.ok(paragraphMargin && /^0(?:px)?$/.test(paragraphMargin.value))
  assert.ok(itemMargin && /^\d+(?:\.\d+)?px\s+0$/.test(itemMargin.value) && parseFloat(itemMargin.value) <= 3)
  assert.ok(lineHeight && /^\d+(?:\.\d+)?$/.test(lineHeight.value) && Number(lineHeight.value) >= 1 && Number(lineHeight.value) <= 1.5)
  assert.equal(lineHeight.important, undefined)
})

test('nested lists and multiple paragraphs retain separation', () => {
  const nestedMargin = declaration('.editor-content li>ul', 'margin')
  const orderedMargin = declaration('.editor-content li>ol', 'margin')
  const paragraphMargin = declaration('.editor-content li>p+p', 'margin-top')

  assert.ok(nestedMargin && parseFloat(nestedMargin.value) > 0)
  assert.ok(orderedMargin && parseFloat(orderedMargin.value) > 0)
  assert.ok(paragraphMargin && parseFloat(paragraphMargin.value) > 0)
})
