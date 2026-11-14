export function normalizeEquationMarkup(html) {
  return html.replace(/<div\b((?:[^>"']|"[^"]*"|'[^']*')*)>(\s*)<\/div\s*>/gi, (original, attributes, whitespace) => {
    const names = attributes.matchAll(/(?:^|\s)([^\s"'<>/=]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g)
    if (![...names].some(match => match[1].toLowerCase() === 'data-math-block')) return original
    return `<span${attributes}>${whitespace}</span>`
  })
}
