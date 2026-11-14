export function headingAtPosition(headings, position) {
  let active = null
  for (const heading of headings) {
    if (heading.pos > position) break
    active = heading.pos
  }
  return active
}

export function headingAtViewport(headings, getTop, anchor, viewportBottom) {
  let active = null
  for (const heading of headings) {
    const top = getTop(heading.pos)
    if (top == null) continue
    if (top > anchor) {
      if (active === null && top < viewportBottom) active = heading.pos
      break
    }
    active = heading.pos
  }
  return active
}

export function trackHeading(editor, workspace, headings, onChange) {
  const updateViewport = () => {
    const bounds = workspace.getBoundingClientRect()
    const toolbar = workspace.querySelector('.editor-pane .toolbar')
    const anchor = Math.max(bounds.top + 16, (toolbar?.getBoundingClientRect().bottom || bounds.top) + 16)
    onChange(headingAtViewport(headings, pos => {
      const node = editor.view.nodeDOM(pos)
      return node instanceof Element ? node.getBoundingClientRect().top : null
    }, anchor, bounds.bottom))
  }
  const updateSelection = () => onChange(headingAtPosition(headings, editor.state.selection.head))
  updateViewport()
  workspace.addEventListener('scroll', updateViewport, { passive: true })
  window.addEventListener('resize', updateViewport)
  editor.on('selectionUpdate', updateSelection)
  return () => {
    workspace.removeEventListener('scroll', updateViewport)
    window.removeEventListener('resize', updateViewport)
    editor.off('selectionUpdate', updateSelection)
  }
}
