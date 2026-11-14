import { marked } from 'marked'
import DOMPurify from 'dompurify'

export function markdownOutputName(path) {
  const name = path.split(/[\\/]/).pop()
  if (!name || !/\.md$/i.test(name)) throw new Error('Choose a Markdown file with a .md extension.')
  return `${name.slice(0, -3) || 'document'}.html`
}

export function markdownToHtml(markdown, path, sanitize = DOMPurify.sanitize) {
  const name = markdownOutputName(path).slice(0, -5)
  const title = name.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]))
  const content = sanitize(marked.parse(markdown))
  return `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>\n<body>\n${content}</body>\n</html>\n`
}

export function requireHtmlPath(path) {
  if (!/\.html?$/i.test(path)) throw new Error('Choose an output file ending in .html or .htm.')
}
