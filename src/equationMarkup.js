export function normalizeEquationMarkup(html) {
  return html.replace(/<div\b((?:[^>"']|"[^"]*"|'[^']*')*)>(\s*)<\/div\s*>/gi, (original, attributes, whitespace) => {
    const names = attributes.matchAll(/(?:^|\s)([^\s"'<>/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g)
    if (![...names].some(match => match[1].toLowerCase() === 'data-math-block')) return original
    return `<span${attributes}>${whitespace}</span>`
  })
}
export function convertMathDelimiters(text) {
  if (!text || typeof text !== 'string' || (!text.includes('$') && !text.includes('\\['))) return text
  const escapeAttr = str => str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

  return text
    // Block math: $$...$$ or \[...\] (can span across multiple lines)
    .replace(/(?<!\\)\$\$([\s\S]+?)\$\$/g, (match, latex) => {
      const clean = latex.trim()
      return clean ? `<span data-math-block="${escapeAttr(clean)}" style="display:block"></span>` : match
    })
    .replace(/\\\[([\s\S]+?)\\\]/g, (match, latex) => {
      const clean = latex.trim()
      return clean ? `<span data-math-block="${escapeAttr(clean)}" style="display:block"></span>` : match
    })
    // Inline math: $...$ or \(...\)
    .replace(/(?<!\\)\$([^\s$](?:[^$\n]*?[^\s$])?)\$/g, (match, latex) => {
      const clean = latex.trim()
      return clean ? `<span data-math-inline="${escapeAttr(clean)}"></span>` : match
    })
    .replace(/\\\(([\s\S]+?)\\\)/g, (match, latex) => {
      const clean = latex.trim()
      return clean ? `<span data-math-inline="${escapeAttr(clean)}"></span>` : match
    })
}

export function convertMathInHtml(html) {
  if (!html || typeof html !== 'string' || (!html.includes('$') && !html.includes('\\['))) return html
  const parser = new DOMParser()
  const doc = parser.parseFromString(html, 'text/html')
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement
      if (!parent) return NodeFilter.FILTER_REJECT
      const tag = parent.tagName.toUpperCase()
      if (['PRE', 'CODE', 'SCRIPT', 'STYLE'].includes(tag) || parent.closest?.('[data-math-inline],[data-math-block],.math-node')) {
        return NodeFilter.FILTER_REJECT
      }
      return node.textContent.includes('$') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    }
  })

  const textNodes = []
  let current
  while ((current = walker.nextNode())) textNodes.push(current)

  for (const node of textNodes) {
    const text = node.textContent
    if (!text.includes('$')) continue
    const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const converted = convertMathDelimiters(escaped)
    if (converted !== escaped) {
      const span = doc.createElement('span')
      span.innerHTML = converted
      node.replaceWith(...span.childNodes)
    }
  }
  return doc.body.innerHTML
}
