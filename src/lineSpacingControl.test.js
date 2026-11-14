import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('spacing controls expose expanded choices, scope, and current state', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { LineSpacingSelect } = await server.ssrLoadModule('/src/App.jsx')
    const editor = {
      state: { doc: { descendants: visit => { visit({ type: { name: 'paragraph' }, attrs: { lineHeight: '1.25' } }) } } },
      getAttributes: type => type === 'heading' ? {} : { lineHeight: '1.3' },
      isActive: () => false
    }
    const documentControl = renderToStaticMarkup(React.createElement(LineSpacingSelect, { editor, scope: 'document' }))
    const selectionControl = renderToStaticMarkup(React.createElement(LineSpacingSelect, { editor, scope: 'selection' }))
    assert.match(documentControl, /aria-label="Document line spacing"/)
    assert.match(selectionControl, /aria-label="Selection line spacing"/)
    assert.match(documentControl, /<svg[^>]*aria-hidden="true"/)
    assert.match(documentControl, /<option value="1\.25" selected="">1\.25<\/option>/)
    assert.match(selectionControl, /<option value="1\.3" selected="">1\.3<\/option>/)
    for (const value of ['0.75', '1.15', '1.5', '2', '2.5', '3']) {
      assert.ok(documentControl.includes(`value="${value}"`))
    }
    assert.ok(documentControl.includes('<option value="">Default</option>'))
    assert.doesNotMatch(documentControl, /Line spacing: default/i)
    editor.state.doc.descendants = visit => {
      visit({ type: { name: 'paragraph' }, attrs: { lineHeight: '1' } })
      visit({ type: { name: 'paragraph' }, attrs: { lineHeight: '2' } })
    }
    const mixed = renderToStaticMarkup(React.createElement(LineSpacingSelect, { editor, scope: 'document' }))
    assert.match(mixed, /<option value="mixed" disabled="" selected="">Mixed<\/option>/)
    editor.state.doc.descendants = visit => visit({ type: { name: 'paragraph' }, attrs: { lineHeight: null } })
    const defaults = renderToStaticMarkup(React.createElement(LineSpacingSelect, { editor, scope: 'document' }))
    assert.match(defaults, /<option value="" selected="">Default<\/option>/)
  } finally {
    await server.close()
  }
})
