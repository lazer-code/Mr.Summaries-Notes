import assert from 'node:assert/strict'
import test from 'node:test'
import { copyMedia, pasteClipboard } from './mediaClipboard.js'

class TestClipboardItem {
  constructor(data) { this.data = data }
}
globalThis.ClipboardItem = TestClipboardItem

function makeEditor(type = 'image') {
  const selection = { node: { type: { name: type }, attrs: { src: 'data:media' } }, from: 4, to: 5, content: () => 'slice' }
  const operations = []
  const tr = {
    delete: (from, to) => ({ kind: 'delete', from, to }),
    setSelection: value => ({ kind: 'selection', value })
  }
  return {
    state: { doc: {}, selection, tr },
    operations,
    view: {
      serializeForClipboard: slice => ({ dom: { innerHTML: `<${type} data-slice="${slice}"></${type}>` } }),
      dispatch: value => operations.push(value),
      focus: () => operations.push('focus'),
      pasteHTML: html => operations.push({ html }),
      pasteText: text => operations.push({ text })
    },
    commands: { insertContent: value => operations.push(value) }
  }
}

test('copy and cut preserve media HTML and only delete after writing', async () => {
  for (const type of ['image', 'video']) {
    const editor = makeEditor(type)
    const clipboard = { write: async items => {
      assert.equal(await items[0].data['text/html'].text(), `<${type} data-slice="slice"></${type}>`)
      assert.deepEqual(editor.operations, [])
    } }
    await copyMedia(editor, false, clipboard)
    assert.deepEqual(editor.operations, [])
    await copyMedia(editor, true, clipboard)
    assert.deepEqual(editor.operations, [{ kind: 'delete', from: 4, to: 5 }])
  }
})

test('cut does not delete media when clipboard write fails or the note changes', async () => {
  const editor = makeEditor()
  await assert.rejects(copyMedia(editor, true, { write: async () => { throw new Error('denied') } }), /denied/)
  await assert.rejects(copyMedia(editor, true, { write: async () => { editor.state.doc = {} } }), /note changed/)
  assert.deepEqual(editor.operations, [])
})

test('paste prefers HTML and restores the original selection', async () => {
  const editor = makeEditor()
  const original = editor.state.selection
  const clipboard = { read: async () => [{ types: ['text/plain', 'text/html'], getType: async type => new Blob([type === 'text/html' ? '<p>rich</p>' : 'plain']) }] }
  await pasteClipboard(editor, clipboard)
  assert.deepEqual(editor.operations, [{ kind: 'selection', value: original }, 'focus', { html: '<p>rich</p>' }])
})

test('paste supports clipboard media and rejects changed documents', async () => {
  const editor = makeEditor()
  globalThis.FileReader = class {
    readAsDataURL(blob) { this.result = `data:${blob.type};base64,abc`; this.onload() }
  }
  for (const [mime, type] of [['image/png', 'image'], ['video/mp4', 'video']]) {
    const item = { types: [mime], getType: async () => new Blob(['media'], { type: mime }) }
    await pasteClipboard(editor, { read: async () => [item] })
    assert.deepEqual(editor.operations.at(-1), { type, attrs: { src: `data:${mime};base64,abc` } })
  }
  editor.operations.length = 0
  await assert.rejects(pasteClipboard(editor, { read: async () => { editor.state.doc = {}; return [{ types: ['text/plain'], getType: async () => new Blob(['text']) }] } }), /note changed/)
  assert.deepEqual(editor.operations, [])
})

test('paste falls back to plain text and reports unsupported content', async () => {
  const editor = makeEditor()
  await pasteClipboard(editor, { readText: async () => 'plain' })
  assert.deepEqual(editor.operations.at(-1), { text: 'plain' })
  await assert.rejects(pasteClipboard(editor, { read: async () => [{ types: ['application/pdf'] }] }), /no supported content/)
})
