import assert from 'node:assert/strict'
import test from 'node:test'
import { imageAspectRatio, imageWidthAttribute, mediaViewWidth } from './mediaSizing.js'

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
