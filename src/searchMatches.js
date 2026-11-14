export function searchShortcut(event) {
  if (!(event.ctrlKey || event.metaKey)) return null
  const key = event.key.toLowerCase()
  if (key !== 'f' && key !== 'h') return null
  return { initialScope: event.shiftKey ? 'vault' : 'note', replaceMode: key === 'h' }
}

export function revealSearchMatch(editor, match) {
  const { from, to, text } = match
  if (from < 0 || from > to || to > editor.state.doc.content.size || editor.state.doc.textBetween(from, to) !== text) return false
  return editor.chain().focus().setTextSelection({ from, to }).scrollIntoView().run()
}

export function findDocumentMatches(doc, query) {
  if (!query) return []
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const matcher = new RegExp(escaped, 'giu')
  const results = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    let text = ''
    let start = 0
    const collect = () => {
      for (const match of text.matchAll(matcher)) {
        const from = pos + 1 + start + match.index
        results.push({
          from,
          to: from + match[0].length,
          text: match[0],
          before: `${match.index > 40 ? '…' : ''}${text.slice(Math.max(0, match.index - 40), match.index)}`,
          after: `${text.slice(match.index + match[0].length, match.index + match[0].length + 40)}${match.index + match[0].length + 40 < text.length ? '…' : ''}`
        })
      }
      text = ''
    }
    node.forEach((child, offset) => {
      if (child.isText) {
        if (!text) start = offset
        text += child.text
      } else {
        collect()
      }
    })
    collect()
    return false
  })
  return results
}
