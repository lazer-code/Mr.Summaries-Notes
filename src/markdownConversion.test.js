import assert from 'node:assert/strict'
import test from 'node:test'
import { markdownOutputName, markdownToHtml, requireHtmlPath, resolveMediaReference } from './markdownConversion.js'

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

test('inline and display LaTeX math render as MathML', () => {
  const html = markdownToHtml('Inline $x^2$ and cost $5 or $6.\n\n$$\n\\frac{a}{b}\n$$', 'm.md', v => v)
  assert.match(html, /<math[^>]*>[\s\S]*<msup>/)
  assert.match(html, /<math[^>]*display="block"/)
  assert.doesNotMatch(html, /\$\$/)
  assert.match(html, /cost \$5 or \$6/)
})

test('display equations become standalone editable equation blocks, including within a paragraph', () => {
  const html = markdownToHtml(
    'Before $x$ and $$a < b$$ after.\n\n$$\n\\frac{a}{b}\n$$\n\nEnd.',
    'equations.md',
    value => value
  )
  assert.match(html, /<p>Before <span class="katex">[\s\S]*?<\/span> and <\/p>\s*<div class="math-node math-block" data-math-block="a &lt; b">[\s\S]*?<\/div>\s*<p> after\.<\/p>/)
  assert.match(html, /<div class="math-node math-block" data-math-block="\\frac\{a\}\{b\}">[\s\S]*?<math[^>]*display="block"[\s\S]*?<\/div>\s*<p>End\.<\/p>/)
  assert.doesNotMatch(html, /<p>(?:(?!<\/p>)[\s\S])*<div class="math-node math-block"/)
})

test('images and videos are rendered and keep alt text and controls', () => {
  const html = markdownToHtml('![A cat](cat.png "Cat")\n\n![Demo clip](clips/demo.mp4)', 'm.md', v => v)
  assert.match(html, /<img[^>]*src="cat.png"[^>]*alt="A cat"/)
  assert.match(html, /<video[^>]*controls[^>]*src="clips\/demo.mp4"[^>]*aria-label="Demo clip"/)
})

test('relative media paths resolve from the source folder when the output is elsewhere', () => {
  const opts = { sourcePath: 'C:\\notes\\sub\\a.md', outputPath: 'C:\\out\\html\\a.html' }
  const html = markdownToHtml('![x](../img/my%20pic.png)\n\n![v](vid.webm)\n\n![r](https://e.com/a.png)', 'a.md', v => v, opts)
  assert.match(html, /src="\.\.\/\.\.\/notes\/img\/my%20pic.png"/)
  assert.match(html, /src="\.\.\/\.\.\/notes\/sub\/vid.webm"/)
  assert.match(html, /src="https:\/\/e.com\/a.png"/)
  assert.equal(resolveMediaReference('a.png', 'C:\\n\\a.md', 'D:\\o\\a.html'), 'file:///C:/n/a.png')
  assert.equal(resolveMediaReference('a.png', '/n/a.md', '/n/a.html'), 'a.png')
})
