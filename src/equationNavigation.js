import { TextSelection } from '@tiptap/pm/state'
import { canSplit } from '@tiptap/pm/transform'

export function selectAfterEquation(tr, position) {
  const node = tr.doc.nodeAt(position)
  if (!node || node.type.name !== 'math') return false
  const after = position + node.nodeSize
  if (!node.attrs.display) {
    tr.setSelection(TextSelection.create(tr.doc, after))
    return true
  }

  const resolved = tr.doc.resolve(after)
  if (resolved.nodeAfter?.type.name === 'hardBreak') {
    tr.setSelection(TextSelection.create(tr.doc, after + resolved.nodeAfter.nodeSize))
    return true
  }
  if (resolved.parentOffset === resolved.parent.content.size && resolved.depth > 0) {
    const container = resolved.node(resolved.depth - 1)
    const index = resolved.indexAfter(resolved.depth - 1)
    if (index < container.childCount && container.child(index).type.name === 'paragraph') {
      tr.setSelection(TextSelection.create(tr.doc, resolved.after() + 1))
      return true
    }
  }
  const paragraph = tr.doc.type.schema.nodes.paragraph
  const types = paragraph ? [{ type: paragraph }] : undefined
  if (!canSplit(tr.doc, after, 1, types)) return false
  tr.split(after, 1, types)
  tr.setSelection(TextSelection.create(tr.doc, after + 2))
  return true
}
