import { Extension } from '@tiptap/core'

export function applyLineSpacing(tr, lineHeight) {
  const { from, to } = tr.selection
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if ((node.type.name === 'paragraph' || node.type.name === 'heading') && node.attrs.lineHeight !== lineHeight) {
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, lineHeight })
    }
  })
  return tr
}

export const LineSpacing = Extension.create({
  name: 'lineSpacing',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading'],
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
      setLineSpacing: lineHeight => ({ tr, dispatch }) => {
        if (dispatch) applyLineSpacing(tr, lineHeight)
        return true
      }
    }
  }
})
