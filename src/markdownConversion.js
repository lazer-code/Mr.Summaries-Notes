import { Marked } from 'marked'
import DOMPurify from 'dompurify'
import katex from 'katex'

const VIDEO_EXTENSIONS = /\.(mp4|webm|ogv|ogg|mov|m4v)$/i
const escapeHtml = value => String(value).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]))

function renderMath(source, displayMode) {
  return katex.renderToString(source, { displayMode, output: 'mathml', throwOnError: false })
    .replace(/<annotation\b[^>]*>[\s\S]*?<\/annotation>/g, '')
}

function renderEquationBlock(source) {
  return `<div class="math-node math-block" data-math-block="${escapeHtml(source)}">${renderMath(source, true)}</div>\n`
}

const mathExtensions = [
  {
    name: 'mathBlock',
    level: 'block',
    start: src => src.match(/^ {0,3}\$\$/m)?.index,
    tokenizer(src) {
      const match = /^ {0,3}\$\$[ \t]*\n?([\s\S]+?)\n?[ \t]*\$\$[ \t]*(?:\n|$)/.exec(src)
      if (match) return { type: 'mathBlock', raw: match[0], text: match[1].trim() }
    },
    renderer: token => renderEquationBlock(token.text)
  },
  {
    name: 'mathInline',
    level: 'inline',
    start: src => src.indexOf('$'),
    tokenizer(src) {
      const display = /^\$\$([^\n]+?)\$\$/.exec(src)
      if (display) return { type: 'mathInline', raw: display[0], text: display[1].trim(), display: true }
      const match = /^\$(?!\s)((?:\\.|[^$\\\n])+?)(?<!\s)\$(?!\d)/.exec(src)
      if (match) return { type: 'mathInline', raw: match[0], text: match[1], display: false }
    },
    renderer: token => token.display ? renderEquationBlock(token.text) : renderMath(token.text, false)
  }
]

const absoluteReference = /^(?:[a-z][a-z0-9+.-]*:|\/|#|\\\\)/i

function splitPath(path) {
  const normalized = path.replace(/\\/g, '/')
  const drive = /^[a-z]:/i.test(normalized) ? normalized.slice(0, 2).toLowerCase() : ''
  const parts = normalized.slice(drive.length).split('/').filter(Boolean)
  return { drive, parts, absolute: normalized.slice(drive.length).startsWith('/') }
}

function normalizeParts(parts) {
  const out = []
  for (const part of parts) {
    if (part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return out
}

// Resolves a media reference written relative to the Markdown file so it still works from the HTML file's folder.
export function resolveMediaReference(reference, sourcePath, outputPath) {
  if (!sourcePath || !reference || absoluteReference.test(reference)) return reference
  const match = /^([^?#]*)([?#].*)?$/.exec(reference)
  let target
  try { target = decodeURI(match[1]) } catch { return reference }
  const source = splitPath(sourcePath)
  const full = normalizeParts([...source.parts.slice(0, -1), ...target.replace(/\\/g, '/').split('/')])
  const suffix = match[2] || ''
  const encode = parts => parts.map(part => encodeURIComponent(part).replace(/%3A/gi, ':')).join('/')
  if (outputPath) {
    const output = splitPath(outputPath)
    if (output.drive === source.drive) {
      const outDir = output.parts.slice(0, -1)
      let common = 0
      while (common < outDir.length && common < full.length - 1 && outDir[common] === full[common]) common++
      const relative = [...outDir.slice(common).map(() => '..'), ...full.slice(common)]
      return encode(relative.map(part => part)).replace(/%2E%2E/g, '..') + suffix
    }
  }
  const prefix = source.drive ? `file:///${source.drive.toUpperCase()}/` : 'file:///'
  return prefix + encode(full) + suffix
}

function rewriteMediaSources(html, sourcePath, outputPath) {
  if (!sourcePath) return html
  return html.replace(/<(img|video|source|audio)\b[^>]*>/gi, tag =>
    tag.replace(/(\s(?:src|poster)=)(["'])(.*?)\2/gi, (_, attr, quote, value) =>
      `${attr}${quote}${escapeHtml(resolveMediaReference(unescapeAttribute(value), sourcePath, outputPath))}${quote}`))
}

function unescapeAttribute(value) {
  return value.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}

function createParser() {
  const parser = new Marked({ extensions: mathExtensions })
  parser.use({
    renderer: {
      paragraph({ tokens }) {
        if (!tokens.some(token => token.type === 'mathInline' && token.display)) return false
        let result = ''
        let inline = []
        const flush = () => {
          if (inline.length) result += `<p>${this.parser.parseInline(inline)}</p>\n`
          inline = []
        }
        for (const token of tokens) {
          if (token.type === 'mathInline' && token.display) {
            flush()
            result += renderEquationBlock(token.text)
          } else inline.push(token)
        }
        flush()
        return result
      },
      image({ href, title, text }) {
        const caption = title ? ` title="${escapeHtml(title)}"` : ''
        const alt = escapeHtml(text || '')
        if (VIDEO_EXTENSIONS.test((href || '').split(/[?#]/)[0])) {
          return `<video controls preload="metadata" src="${escapeHtml(href)}"${caption} aria-label="${alt}">${alt}</video>`
        }
        return `<img src="${escapeHtml(href)}" alt="${alt}"${caption}>`
      }
    }
  })
  return parser
}

const sanitizeOptions = {
  USE_PROFILES: { html: true, mathMl: true },
  ADD_TAGS: ['video', 'source'],
  ADD_ATTR: ['controls', 'preload', 'poster', 'playsinline', 'loop', 'muted']
}

const defaultSanitize = html => DOMPurify.sanitize(html, sanitizeOptions)

export function markdownOutputName(path) {
  const name = path.split(/[\\/]/).pop()
  if (!name || !/\.md$/i.test(name)) throw new Error('Choose a Markdown file with a .md extension.')
  return `${name.slice(0, -3) || 'document'}.html`
}

export function markdownToHtml(markdown, path, sanitize = defaultSanitize, { sourcePath, outputPath } = {}) {
  const name = markdownOutputName(path).slice(0, -5)
  const title = name.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]))
  const content = rewriteMediaSources(sanitize(createParser().parse(markdown)), sourcePath, outputPath)
  return `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>img,video{max-width:100%;height:auto}.math-node.math-block{display:block;width:100%;margin:1.4rem 0;overflow-x:auto;text-align:center;direction:ltr}</style></head>\n<body>\n${content}</body>\n</html>\n`
}

export function requireHtmlPath(path) {
  if (!/\.html?$/i.test(path)) throw new Error('Choose an output file ending in .html or .htm.')
}
