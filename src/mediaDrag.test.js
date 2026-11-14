import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { createServer } from 'vite'

test('media drags use the editor node view while resize handles remain separate', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { ResizableMediaView } = await server.ssrLoadModule('/src/App.jsx')
    for (const type of ['image', 'video']) {
      const node = { type: { name: type }, attrs: { src: 'data:media', width: '40px', height: '20px' } }
      const html = renderToStaticMarkup(React.createElement(ResizableMediaView, { node, updateAttributes() {} }))
      const tag = type === 'image' ? 'img' : 'video'
      const media = html.match(new RegExp(`<${tag}\\b[^>]*>`))?.[0]
      assert.match(media, /data-drag-handle="true"/)
      assert.match(media, /draggable="true"/)
      assert.doesNotMatch(html, /class="resize-handle[^"]*"[^>]*data-drag-handle/)
      if (type === 'video') assert.match(media, /controls=""/)
    }
  } finally {
    await server.close()
  }
})

test('editor image and video nodes center new media and allow alignment changes', async () => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' })
  try {
    const { MediaImage, VideoNode } = await server.ssrLoadModule('/src/App.jsx')
    const schema = getSchema([StarterKit, MediaImage, VideoNode])
    for (const type of ['image', 'video']) {
      const node = schema.nodes[type].create({ src: 'data:media' })
      assert.equal(node.attrs.align, 'center')
      assert.equal(schema.nodes[type].create({ ...node.attrs, align: 'right' }).attrs.align, 'right')
    }
  } finally {
    await server.close()
  }
})
