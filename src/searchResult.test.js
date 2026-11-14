import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import postcss from 'postcss'
import { createServer } from 'vite'

test('find excerpts highlight only the match with theme-aware colors', async () => {
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom' })
  try {
    const { SearchMatchResult, SearchMatchList } = await server.ssrLoadModule('/src/App.jsx')
    const html = renderToStaticMarkup(React.createElement(SearchMatchResult, {
      note: { id: 'one', title: 'Note' },
      match: { before: 'Before ', text: 'phrase', after: ' after' },
      scope: 'note',
      onSelectMatch: () => {}
    }))
    assert.match(html, /Before <mark class="search-match">phrase<\/mark> after/)
    assert.doesNotMatch(html, /<strong>/)
    const note = { id: 'one', title: 'Title differs', fileName: 'first.html' }
    const other = { id: 'two', title: 'Other', fileName: 'second.html' }
    const match = (from, text) => ({ from, before: '', text, after: '' })
    const results = [
      { note, match: match(1, 'one') },
      { note: other, match: match(1, 'three') },
      { note, match: match(8, 'two') }
    ]
    const group = renderToStaticMarkup(React.createElement(SearchMatchList, { results, scope: 'vault', onSelectMatch: () => {} }))
    assert.match(group, /class="search-result-group-title" dir="auto">first\.html<\/div><button.*?>.*?>one<\/mark>.*?<\/button><button.*?>.*?>two<\/mark>/)
    assert.match(group, /class="search-result-group-title" dir="auto">second\.html<\/div><button.*?>.*?>three<\/mark>/)
    assert.equal((group.match(/class="search-result-group"/g) || []).length, 2)
    const current = renderToStaticMarkup(React.createElement(SearchMatchList, { results: results.slice(0, 1), scope: 'note', onSelectMatch: () => {} }))
    assert.doesNotMatch(current, /search-result-group/)
    const rules = new Map()
    postcss.parse(readFileSync(new URL('./styles.css', import.meta.url), 'utf8')).walkRules(rule => {
      if (['.search-results .search-match', '.theme-dark .search-results .search-match'].includes(rule.selector)) {
        rules.set(rule.selector, Object.fromEntries(rule.nodes.filter(node => node.type === 'decl').map(node => [node.prop, node.value])))
      }
    })
    const light = rules.get('.search-results .search-match')
    const dark = rules.get('.theme-dark .search-results .search-match')
    assert.equal(light['font-weight'], 'inherit')
    assert.ok(light.color && light.background && dark.color && dark.background)
    assert.notEqual(light.background, dark.background)
  } finally {
    await server.close()
  }
})
