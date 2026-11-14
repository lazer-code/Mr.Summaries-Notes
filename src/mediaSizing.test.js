import assert from 'node:assert/strict'
import test from 'node:test'
import { imageAspectRatio, imageWidthAttribute, mediaAlignmentAttribute, mediaViewWidth, normalizePastedImages, resetForeignImageSize, resizeMediaDimensions } from './mediaSizing.js'

test('new media defaults to center while saved alignment and legacy media are preserved', () => {
  assert.equal(mediaAlignmentAttribute.default, 'center')
  for (const align of ['left', 'center', 'right']) {
    assert.equal(mediaAlignmentAttribute.parseHTML({ getAttribute: () => align }), align)
    assert.deepEqual(mediaAlignmentAttribute.renderHTML({ align }), { 'data-align': align, class: `media-align-${align}` })
  }
  assert.equal(mediaAlignmentAttribute.parseHTML({ getAttribute: () => null }), 'left')
})

test('pasted media without an alignment is centered without changing explicit alignment', () => {
  const media = [null, 'left', 'right'].map(align => ({
    align,
    classList: [],
    style: { removeProperty() {} },
    getAttribute(name) { return name === 'data-align' ? this.align : null },
    setAttribute(name, value) { if (name === 'data-align') this.align = value },
    hasAttribute(name) { return name === 'data-align' && this.align !== null },
    removeAttribute() {}
  }))
  const original = globalThis.DOMParser
  globalThis.DOMParser = class {
    parseFromString() {
      return {
        body: { innerHTML: 'normalized' },
        querySelectorAll: selector => selector === 'img' ? [media[0]] : media
      }
    }
  }
  try {
    assert.equal(normalizePastedImages('html'), 'normalized')
    assert.deepEqual(media.map(item => item.align), ['center', 'left', 'right'])
  } finally {
    globalThis.DOMParser = original
  }
})

test('unsized pasted images keep their intrinsic width instead of expanding', () => {
  const element = { getAttribute: () => null, style: { width: '' } }
  const width = imageWidthAttribute.parseHTML(element)
  assert.equal(width, null)
  assert.equal(imageWidthAttribute.default, null)
  assert.deepEqual(imageWidthAttribute.renderHTML({ width }), {})
  assert.equal(mediaViewWidth({ type: { name: 'image' }, attrs: { width } }), 'fit-content')
})

test('explicit image sizes and default video sizing are preserved', () => {
  const element = { getAttribute: () => '50%', style: { width: '' } }
  const width = imageWidthAttribute.parseHTML(element)
  assert.deepEqual(imageWidthAttribute.renderHTML({ width }), { width: '50%', style: 'width: 50%' })
  assert.equal(mediaViewWidth({ type: { name: 'image' }, attrs: { width } }), '50%')
  assert.equal(mediaViewWidth({ type: { name: 'image' }, attrs: { width: '120' } }), '120px')
  assert.equal(mediaViewWidth({ type: { name: 'video' }, attrs: { width: null } }), '100%')
})

test('explicit pixel dimensions retain their ratio when constrained', () => {
  assert.equal(imageAspectRatio('1200', '300px'), '1200 / 300')
  assert.equal(imageAspectRatio('50%', '300'), null)
  assert.equal(imageAspectRatio(null, null), null)
})

test('small images can be resized below 96 pixels', () => {
  const state = { direction: 'se', startX: 100, startY: 100, width: 40, height: 20, ratio: 2, free: false }
  assert.deepEqual(resizeMediaDimensions(state, { clientX: 80, clientY: 90 }, 'image'), { width: '20px', height: '10px' })
})

test('external pasted images lose sizing but copied editor images retain it', () => {
  const makeImage = own => {
    const removed = []
    return {
      removed,
      classList: own ? ['media-align-left'] : [],
      hasAttribute: key => own && key === 'data-align',
      removeAttribute: key => removed.push(key),
      style: { removeProperty: key => removed.push(key) }
    }
  }
  const foreign = makeImage(false)
  resetForeignImageSize(foreign)
  assert.ok(foreign.removed.includes('width'))
  assert.ok(foreign.removed.includes('height'))
  assert.ok(foreign.removed.includes('max-width'))
  const own = makeImage(true)
  resetForeignImageSize(own)
  assert.deepEqual(own.removed, [])
})
