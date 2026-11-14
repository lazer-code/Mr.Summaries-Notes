import assert from 'node:assert/strict'
import test from 'node:test'
import { headingAtPosition, headingAtViewport, trackHeading } from './tocTracking.js'

const headings = [{ pos: 5 }, { pos: 20 }, { pos: 40 }]

test('caret selects the nearest preceding heading, including nested sections', () => {
  for (const [pos, expected] of [[0, null], [5, 5], [19, 5], [20, 20], [39, 20], [55, 40]]) {
    assert.equal(headingAtPosition(headings, pos), expected)
  }
  assert.equal(headingAtPosition([], 10), null)
})

test('viewport follows crossed headings, including the first visible heading', () => {
  const calculate = (tops, anchor = 100, bottom = 500) => headingAtViewport(headings, pos => tops[pos] ?? null, anchor, bottom)
  assert.equal(calculate({ 5: 600, 20: 800, 40: 1000 }), null)
  assert.equal(calculate({ 5: 200, 20: 600, 40: 800 }), 5)
  assert.equal(calculate({ 5: -100, 20: 90, 40: 400 }), 20)
  assert.equal(calculate({ 5: -500, 20: -200, 40: 80 }), 40)
  assert.equal(calculate({ 5: -200, 40: 80 }), 40)
})

test('scrolling and caret navigation update tracking and listeners are removed', () => {
  const oldWindow = globalThis.window, oldElement = globalThis.Element
  const makeTarget = () => {
    const listeners = new Map()
    return { listeners, addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: (name, fn) => { if (listeners.get(name) === fn) listeners.delete(name) } }
  }
  class TestElement { constructor(top) { this.top = top } getBoundingClientRect() { return { top: this.top } } }
  const windowTarget = makeTarget(), workspace = { ...makeTarget(), getBoundingClientRect: () => ({ top: 0, bottom: 500 }), querySelector: () => ({ getBoundingClientRect: () => ({ bottom: 60 }) }) }
  const nodes = [new TestElement(70), new TestElement(300), new TestElement(600)]
  const editorEvents = new Map()
  const editor = { view: { nodeDOM: pos => nodes[headings.findIndex(item => item.pos === pos)] }, state: { selection: { head: 5 } }, on: (name, fn) => editorEvents.set(name, fn), off: (name, fn) => { if (editorEvents.get(name) === fn) editorEvents.delete(name) } }
  globalThis.window = windowTarget
  globalThis.Element = TestElement
  try {
    const updates = []
    const stop = trackHeading(editor, workspace, headings, value => updates.push(value))
    assert.equal(updates.at(-1), 5)
    nodes[1].top = 60
    workspace.listeners.get('scroll')()
    assert.equal(updates.at(-1), 20)
    editor.state.selection.head = 45
    editorEvents.get('selectionUpdate')()
    assert.equal(updates.at(-1), 40)
    stop()
    assert.equal(workspace.listeners.size, 0)
    assert.equal(windowTarget.listeners.size, 0)
    assert.equal(editorEvents.size, 0)
  } finally {
    globalThis.window = oldWindow
    globalThis.Element = oldElement
  }
})
