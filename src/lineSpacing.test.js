import assert from 'node:assert/strict'
import test from 'node:test'
import { Schema } from '@tiptap/pm/model'
import { EditorState, TextSelection } from '@tiptap/pm/state'
import { applyLineSpacing, documentLineSpacing } from './lineSpacing.js'

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'text*', attrs: { lineHeight: { default: null } } },
    heading: { group: 'block', content: 'text*', attrs: { level: { default: 1 }, lineHeight: { default: null } } },
    codeBlock: { group: 'block', content: 'text*', attrs: { lineHeight: { default: null } } },
    text: { group: 'inline' }
  }
})

test('document spacing updates all text blocks regardless of the selection', () => {
  const doc = schema.node('doc', null, [
    schema.node('paragraph', null, schema.text('first')),
    schema.node('heading', { level: 2, lineHeight: '1' }, schema.text('second')),
    schema.node('codeBlock', null, schema.text('code')),
    schema.node('paragraph')
  ])
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 2) })
  assert.equal(documentLineSpacing(doc), 'mixed')
  const result = applyLineSpacing(state.tr, '2', 'document').doc
  for (let index = 0; index < result.childCount; index++) assert.equal(result.child(index).attrs.lineHeight, '2')
  assert.equal(documentLineSpacing(result), '2')
})

test('line spacing applies to the current paragraph, including an empty one', () => {
  const doc = schema.node('doc', null, [schema.node('paragraph'), schema.node('paragraph', null, schema.text('next'))])
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 1) })
  const result = applyLineSpacing(state.tr, '1.5').doc
  assert.equal(result.child(0).attrs.lineHeight, '1.5')
  assert.equal(result.child(1).attrs.lineHeight, null)
})

test('line spacing applies to selected paragraphs and headings and can be reset', () => {
  const doc = schema.node('doc', null, [
    schema.node('paragraph', null, schema.text('first')),
    schema.node('heading', { level: 2 }, schema.text('second')),
    schema.node('paragraph', null, schema.text('last'))
  ])
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 2, 10) })
  const updated = state.apply(applyLineSpacing(state.tr, '2'))
  assert.equal(updated.doc.child(0).attrs.lineHeight, '2')
  assert.equal(updated.doc.child(1).attrs.lineHeight, '2')
  assert.equal(updated.doc.child(1).attrs.level, 2)
  assert.equal(updated.doc.child(2).attrs.lineHeight, null)
  const reset = applyLineSpacing(updated.tr, null).doc
  assert.equal(reset.child(0).attrs.lineHeight, null)
  assert.equal(reset.child(1).attrs.lineHeight, null)
})
