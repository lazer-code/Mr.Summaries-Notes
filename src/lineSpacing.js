import { Extension } from '@tiptap/core'

export function documentLineSpacing(doc) {
  const values = new Set()
  doc.descendants(node => {
    if (['paragraph', 'heading', 'codeBlock'].includes(node.type.name)) values.add(node.attrs.lineHeight || '')
  })
  return values.size > 1 ? 'mixed' : [...values][0] || ''
}

export function applyLineSpacing(tr, lineHeight, scope = 'selection') {
  const { from, to } = scope === 'document' ? { from: 0, to: tr.doc.content.size } : tr.selection
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (['paragraph', 'heading', 'codeBlock'].includes(node.type.name) && node.attrs.lineHeight !== lineHeight) {
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, lineHeight })
    }
  })
  return tr
}

export const LineSpacing = Extension.create({
  name: 'lineSpacing',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading', 'codeBlock'],
      attributes: {
        lineHeight: {
          default: null,
          parseHTML: element => element.style.lineHeight || null,
          renderHTML: attrs => attrs.lineHeight ? { style: `line-height: ${attrs.lineHeight}` } : {}
        }
      }
    }]
  },
  addCommands() {
    return {
      setLineSpacing: (lineHeight, scope = 'selection') => ({ tr, dispatch }) => {
        if (dispatch) applyLineSpacing(tr, lineHeight, scope)
        return true
      }
    }
  }
})
