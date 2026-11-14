function requireClipboard(clipboard, method) {
  if (!clipboard || typeof clipboard[method] !== 'function') {
    throw new Error('Clipboard access is unavailable in this window. Use the keyboard shortcut instead.')
  }
}

export async function copyMedia(editor, cut = false, clipboard = navigator.clipboard) {
  const { selection, doc } = editor.state
  const node = selection.node
  if (!node || !['image', 'video'].includes(node.type.name)) {
    throw new Error('Select an image or video first.')
  }
  requireClipboard(clipboard, 'write')
  if (typeof ClipboardItem === 'undefined') throw new Error('Rich clipboard access is unavailable in this window.')

  const { dom } = editor.view.serializeForClipboard(selection.content())
  const item = new ClipboardItem({
    'text/html': new Blob([dom.innerHTML], { type: 'text/html' }),
    'text/plain': new Blob([node.attrs.src || ''], { type: 'text/plain' })
  })
  await clipboard.write([item])
  if (cut) {
    if (editor.state.doc !== doc) throw new Error('The media was copied, but the note changed before it could be cut.')
    editor.view.dispatch(editor.state.tr.delete(selection.from, selection.to))
  }
}

function readBlobAsDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error || new Error('Could not read the clipboard media.'))
    reader.readAsDataURL(blob)
  })
}

export async function pasteClipboard(editor, clipboard = navigator.clipboard) {
  const { selection, doc } = editor.state
  let content
  if (typeof clipboard?.read === 'function') {
    const items = await clipboard.read()
    for (const item of items) {
      const type = item.types.find(value => value === 'text/html')
        || item.types.find(value => value.startsWith('image/') || value.startsWith('video/'))
        || item.types.find(value => value === 'text/plain')
      if (!type) continue
      const blob = await item.getType(type)
      content = type.startsWith('image/') || type.startsWith('video/')
        ? { type: type.startsWith('image/') ? 'image' : 'video', src: await readBlobAsDataURL(blob) }
        : { type, text: await blob.text() }
      break
    }
  } else {
    requireClipboard(clipboard, 'readText')
    content = { type: 'text/plain', text: await clipboard.readText() }
  }
  if (!content) throw new Error('The clipboard has no supported content.')
  if (editor.state.doc !== doc) throw new Error('The note changed before the clipboard could be pasted. Please try again.')
  editor.view.dispatch(editor.state.tr.setSelection(selection))
  editor.view.focus()
  if (content.type === 'text/html') editor.view.pasteHTML(content.text)
  else if (content.type === 'text/plain') editor.view.pasteText(content.text)
  else editor.commands.insertContent({ type: content.type, attrs: { src: content.src } })
}
