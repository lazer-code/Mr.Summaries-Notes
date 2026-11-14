import assert from 'node:assert/strict'
import test from 'node:test'
import { markdownOutputName, markdownToHtml, requireHtmlPath } from './markdownConversion.js'

test('Markdown is converted into a standalone HTML document with a safe title', () => {
  const html = markdownToHtml('# Hello\n\nA **bold** word and [link](https://example.com).\n\n- one\n- two\n\n```js\nconst x = 1 < 2\n```', 'C:\\notes\\A & B.md', value => value)
  assert.match(html, /^<!doctype html>/)
  assert.match(html, /<title>A &amp; B<\/title>/)
  assert.match(html, /<h1>Hello<\/h1>/)
  assert.match(html, /<strong>bold<\/strong>/)
  assert.match(html, /<a href="https:\/\/example.com">link<\/a>/)
  assert.match(html, /<li>one<\/li>/)
  assert.match(html, /const x = 1 &lt; 2/)
})

test('output naming validates input and protects the Markdown file extension', () => {
  assert.equal(markdownOutputName('C:\\Notes\\Intro.MD'), 'Intro.html')
  assert.equal(markdownOutputName('.md'), 'document.html')
  assert.throws(() => markdownOutputName('note.txt'), /Markdown file/)
  assert.throws(() => requireHtmlPath('note.md'), /output file/)
  assert.doesNotThrow(() => requireHtmlPath('note.HTML'))
})

test('converted Markdown is passed through the HTML sanitizer', () => {
  let input
  const html = markdownToHtml('# Safe\n\n<script>alert(1)</script>', 'safe.md', value => {
    input = value
    return '<h1>Safe</h1>'
  })
  assert.match(input, /<script>/)
  assert.doesNotMatch(html, /<script>/)
  assert.match(html, /<h1>Safe<\/h1>/)
})
