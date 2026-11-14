import assert from 'node:assert/strict'
import test from 'node:test'
import { Schema } from '@tiptap/pm/model'
import { findDocumentMatches, revealSearchMatch, searchShortcut } from './searchMatches.js'

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    bulletList: { group: 'block', content: 'listItem+' },
    listItem: { content: 'paragraph block*' },
    hardBreak: { inline: true, group: 'inline' },
    text: { group: 'inline' }
  },
  marks: { bold: {} }
})

test('find and replace shortcuts retain find scopes and use H for replace', () => {
  const shortcut = (key, shiftKey = false, modifiers = { ctrlKey: true }) => searchShortcut({ key, shiftKey, ...modifiers })
  assert.deepEqual(shortcut('f'), { initialScope: 'note', replaceMode: false })
  assert.deepEqual(shortcut('F', true), { initialScope: 'vault', replaceMode: false })
  assert.deepEqual(shortcut('h'), { initialScope: 'note', replaceMode: true })
  assert.deepEqual(shortcut('H', true), { initialScope: 'vault', replaceMode: true })
  assert.deepEqual(shortcut('h', false, { metaKey: true }), { initialScope: 'note', replaceMode: true })
  assert.equal(shortcut('r'), null)
  assert.equal(shortcut('h', false, {}), null)
})

test('find locates every match in text blocks across formatting and nested lists', () => {
  const doc = schema.node('doc', null, [
    schema.node('paragraph', null, [
      schema.text('😀 alpha '),
      schema.text('be', [schema.marks.bold.create()]),
      schema.text('ta ALPHA beta')
    ]),
    schema.node('bulletList', null, [schema.node('listItem', null, [
      schema.node('paragraph', null, schema.text('alpha beta'))
    ])])
  ])
  const matches = findDocumentMatches(doc, 'ALPHA beta')
  assert.equal(matches.length, 3)
  assert.deepEqual(matches.map(match => doc.textBetween(match.from, match.to)), ['alpha beta', 'ALPHA beta', 'alpha beta'])
  assert.ok(matches[0].before.includes('😀'))
  assert.ok(matches[0].after.includes('ALPHA'))
  assert.deepEqual(findDocumentMatches(doc, ''), [])
  assert.deepEqual(findDocumentMatches(doc, 'betaalpha'), [])
})

test('find treats metacharacters literally and does not cross inline atoms', () => {
  const doc = schema.node('doc', null, [
    schema.node('paragraph', null, [schema.text('a.'), schema.node('hardBreak'), schema.text('b a.b')])
  ])
  const matches = findDocumentMatches(doc, 'a.b')
  assert.equal(matches.length, 1)
  assert.equal(doc.textBetween(matches[0].from, matches[0].to), 'a.b')
})

test('navigating a match focuses, selects and scrolls, rejecting stale locations', () => {
  const doc = schema.node('doc', null, [schema.node('paragraph', null, schema.text('alpha beta'))])
  const [match] = findDocumentMatches(doc, 'beta')
  const calls = []
  const chain = {
    focus() { calls.push('focus'); return this },
    setTextSelection(value) { calls.push(value); return this },
    scrollIntoView() { calls.push('scroll'); return this },
    run() { return true }
  }
  const editor = { state: { doc }, chain: () => chain }
  assert.equal(revealSearchMatch(editor, match), true)
  assert.deepEqual(calls, ['focus', { from: match.from, to: match.to }, 'scroll'])
  calls.length = 0
  assert.equal(revealSearchMatch(editor, { ...match, text: 'stale' }), false)
  assert.deepEqual(calls, [])
})
