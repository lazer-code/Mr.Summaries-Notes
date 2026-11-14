import assert from 'node:assert/strict'
import test from 'node:test'
import { Schema } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import { selectAfterEquation } from './equationNavigation.js'

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*' },
    heading: { group: 'block', content: 'inline*' },
    bulletList: { group: 'block', content: 'listItem+' },
    listItem: { content: 'paragraph block*' },
    text: { group: 'inline' },
    math: { group: 'inline', inline: true, atom: true, attrs: { display: { default: false }, latex: { default: '' } } },
    hardBreak: { group: 'inline', inline: true }
  }
})

const text = value => schema.text(value)
const math = display => schema.nodes.math.create({ display, latex: 'x' })
const paragraph = (...content) => schema.nodes.paragraph.create(null, content)

function finish(doc) {
  let position
  doc.descendants((node, pos) => { if (node.type.name === 'math') position = pos })
  const tr = EditorState.create({ doc }).tr
  assert.equal(selectAfterEquation(tr, position), true)
  return tr
}

test('inline equations keep following text in the same paragraph and select immediately after math', () => {
  const tr = finish(schema.nodes.doc.create(null, [paragraph(text('before '), math(false), text('after'))]))
  assert.equal(tr.doc.childCount, 1)
  assert.equal(tr.selection.$from.nodeBefore.type.name, 'math')
  assert.equal(tr.selection.$from.nodeAfter.text, 'after')
  tr.insertText('new ')
  assert.equal(tr.doc.firstChild.textContent, 'before new after')
})

test('block equations split the paragraph and place the cursor before following text', () => {
  const tr = finish(schema.nodes.doc.create(null, [paragraph(text('before '), math(true), text('after'))]))
  assert.equal(tr.doc.childCount, 2)
  assert.equal(tr.doc.child(0).lastChild.type.name, 'math')
  assert.equal(tr.doc.child(1).textContent, 'after')
  assert.equal(tr.selection.$from.parentOffset, 0)
  tr.insertText('new ')
  assert.equal(tr.doc.child(1).textContent, 'new after')
})

test('block at the end adds a paragraph or reuses the next paragraph without adding blank lines', () => {
  const only = finish(schema.nodes.doc.create(null, [paragraph(math(true))]))
  assert.equal(only.doc.childCount, 2)
  assert.equal(only.selection.$from.parent.type.name, 'paragraph')
  only.insertText('next')
  assert.equal(only.doc.child(1).textContent, 'next')

  const existing = finish(schema.nodes.doc.create(null, [paragraph(math(true)), paragraph(text('following'))]))
  assert.equal(existing.doc.childCount, 2)
  assert.equal(existing.selection.$from.parentOffset, 0)
  existing.insertText('new ')
  assert.equal(existing.doc.child(1).textContent, 'new following')
})

test('block equations preserve existing line breaks and work inside list items', () => {
  const existingBreak = finish(schema.nodes.doc.create(null, [paragraph(math(true), schema.nodes.hardBreak.create(), text('following'))]))
  assert.equal(existingBreak.doc.childCount, 1)
  assert.equal(existingBreak.selection.$from.nodeBefore.type.name, 'hardBreak')
  existingBreak.insertText('new ')
  assert.equal(existingBreak.doc.firstChild.textContent, 'new following')

  const item = schema.nodes.listItem.create(null, [paragraph(math(true), text('following'))])
  const list = schema.nodes.bulletList.create(null, [item])
  const nested = finish(schema.nodes.doc.create(null, [list]))
  assert.equal(nested.selection.$from.parent.type.name, 'paragraph')
  assert.equal(nested.selection.$from.parent.textContent, 'following')
  assert.equal(nested.doc.firstChild.firstChild.childCount, 2)
})

test('block equations in headings start a normal paragraph after the equation', () => {
  const heading = schema.nodes.heading.create(null, [text('title '), math(true), text('following')])
  const tr = finish(schema.nodes.doc.create(null, [heading]))
  assert.equal(tr.doc.child(0).type.name, 'heading')
  assert.equal(tr.doc.child(1).type.name, 'paragraph')
  assert.equal(tr.doc.child(1).textContent, 'following')
})
