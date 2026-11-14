import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import appCss from './styles.css?inline'
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor } from '@tiptap/react'
import { Extension, InputRule, Node, mergeAttributes } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { DOMParser as ProseMirrorDOMParser } from '@tiptap/pm/model'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { copyMedia, pasteClipboard } from './mediaClipboard'
import { documentLineSpacing, LineSpacing } from './lineSpacing'
import { imageAspectRatio, imageWidthAttribute, mediaAlignmentAttribute, mediaViewWidth, mediaWidth, normalizePastedImages, resizeMediaDimensions } from './mediaSizing'
import { findDocumentMatches, revealSearchMatch, searchShortcut } from './searchMatches'
import { trackHeading } from './tocTracking'
import { markdownOutputName, markdownToHtml, requireHtmlPath } from './markdownConversion'
import { createSerialQueue, reconcileVaultNotes, saveTrackedNote } from './vaultSync'
import { isTauri } from '@tauri-apps/api/core'
import StarterKit from '@tiptap/starter-kit'
import Underline from '@tiptap/extension-underline'
import Color from '@tiptap/extension-color'
import { TextStyle, FontSize } from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import Link from '@tiptap/extension-link'
import Placeholder from '@tiptap/extension-placeholder'
import Image from '@tiptap/extension-image'
import { Table } from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableHeader from '@tiptap/extension-table-header'
import TableCell from '@tiptap/extension-table-cell'
import TextAlign from '@tiptap/extension-text-align'
import zumnariesLogo from './assets/zumnaries-logo.png'
import {
  AlignCenter, AlignLeft, AlignRight, AlignVerticalSpaceAround, Check, ChevronDown, ChevronRight, Code2, Eraser, File, FilePlus2, Folder, FolderPlus,
  Image as ImageIcon, Link2, Minus, Quote, Table2, Video, Copy, Scissors, ClipboardPaste, Palette,
  Keyboard, Menu, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Plus, Search, Settings,
  Sun, Moon, Trash2, Upload, X, Highlighter, FolderOpen, Printer, Download, ListTree, ArrowLeftRight, Pin
} from 'lucide-react'

function contrastText(color) {
  const hex = String(color || '').replace('#', '')
  const full = hex.length === 3 ? hex.split('').map(c => c + c).join('') : hex
  if (!/^[0-9a-f]{6}$/i.test(full)) return '#000000'
  const [r, g, b] = [0, 2, 4].map(i => {
    const channel = parseInt(full.slice(i, i + 2), 16) / 255
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff'
}

const tocFlashKey = new PluginKey('tocFlash')
const TocFlash = Extension.create({
  name: 'tocFlash',
  addProseMirrorPlugins() {
    return [new Plugin({
      key: tocFlashKey,
      state: {
        init: () => null,
        apply(tr, value) {
          const meta = tr.getMeta(tocFlashKey)
          if (meta !== undefined) return meta
          return value && tr.docChanged ? { pos: tr.mapping.map(value.pos), id: value.id } : value
        }
      },
      props: {
        decorations(state) {
          const flash = tocFlashKey.getState(state)
          const node = flash && state.doc.nodeAt(flash.pos)
          if (!node || node.type.name !== 'heading') return null
          return DecorationSet.create(state.doc, [Decoration.node(flash.pos, flash.pos + node.nodeSize, { class: 'toc-flash', 'data-flash': String(flash.id) })])
        }
      }
    })]
  }
})
const ContrastHighlight = Highlight.extend({
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: element => element.getAttribute('data-color') || element.style.backgroundColor || null,
        renderHTML: attrs => attrs.color
          ? { 'data-color': attrs.color, style: `background-color: ${attrs.color}; color: ${contrastText(attrs.color)}` }
          : {}
      }
    }
  }
})

// Ensures highlights saved before contrast support still get readable text in exports.
function normalizeHighlights(html) {
  const doc = new DOMParser().parseFromString(html || '', 'text/html')
  doc.querySelectorAll('mark[data-color]').forEach(mark => {
    const color = mark.getAttribute('data-color')
    mark.style.backgroundColor = color
    mark.style.color = contrastText(color)
  })
  return doc.body.innerHTML
}

const defaultSettings = {
  accent: '#1de9b6',
  headingColors: { h1: '#d8e4e6', h2: '#b8d0d2', h3: '#9fc0c4', h4: '#8eb0b6', h5: '#7fa2aa', h6: '#71949d' },
  headingColor: '#d8e4e6',
  boldColor: '#d3a84f',
  highlightColor: '#fde047',
  density: 'comfortable',
  defaultAlign: 'left',
  defaultDirection: 'ltr',
  dark: true,
  accentChosen: false
}
const colorPresets = [
  '#000000', '#ffffff', '#334155', '#64748b',
  '#14532d', '#166534', '#15803d', '#16a34a', '#059669', '#10b981', '#14b8a6', '#84cc16', '#a3e635', '#6ee7b7', '#39ff14',
  '#06b6d4', '#22d3ee', '#0e7490', '#2563eb', '#60a5fa',
  '#eab308', '#fde047', '#f97316', '#fb923c', '#f43f5e', '#fb7185', '#f472b6',
  '#b91c1c', '#be185d', '#c084fc'
]

const mediaViewOptions = {
  attrs: ({ node }) => ({
    class: `react-renderer node-${node.type.name} media-node media-align-${node.attrs.align || 'left'}`,
    style: `width: ${mediaViewWidth(node)}`
  })
}

export const VideoNode = Node.create({
  name: 'video',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes: () => ({
    src: { default: '' },
    controls: { default: true },
    align: mediaAlignmentAttribute,
    width: { default: '100%' },
    height: { default: null }
  }),
  parseHTML: () => [{ tag: 'video[data-video-src]', getAttrs: node => ({ src: node.getAttribute('data-video-src'), align: node.getAttribute('data-align') || 'left', width: node.getAttribute('width') || '100%', height: node.getAttribute('height') || null }) }],
  renderHTML: ({ node }) => ['video', { 'data-video-src': node.attrs.src, src: node.attrs.src, controls: 'controls', preload: 'metadata', 'data-align': node.attrs.align, width: node.attrs.width, height: node.attrs.height || undefined, style: `width: ${mediaWidth(node.attrs.width)}`, class: `media-align-${node.attrs.align}` }],
  addNodeView: () => ReactNodeViewRenderer(ResizableMediaView, mediaViewOptions)
})

export const MediaImage = Image.extend({
  addAttributes() {
    return {
      ...(this.parent?.() || {}),
      align: mediaAlignmentAttribute,
      width: imageWidthAttribute,
      height: { default: null, parseHTML: element => element.getAttribute('height') || element.style.height || null, renderHTML: attrs => {
        const ratio = imageAspectRatio(attrs.width, attrs.height)
        return { height: attrs.height || undefined, ...(ratio ? { style: `height: auto; aspect-ratio: ${ratio}` } : {}) }
      } }
    }
  },
  addNodeView: () => ReactNodeViewRenderer(ResizableMediaView, mediaViewOptions)
})

export function ResizableMediaView({ node, updateAttributes }) {
  const mediaRef = useRef(null)
  const resizeRef = useRef(null)
  const [active, setActive] = useState(false)
  const beginResize = (event, direction) => {
    event.preventDefault()
    event.stopPropagation()
    const media = mediaRef.current
    if (!media) return
    const rect = media.getBoundingClientRect()
    resizeRef.current = { direction, startX: event.clientX, startY: event.clientY, width: rect.width, height: rect.height, ratio: rect.width / Math.max(1, rect.height), free: event.altKey }
    setActive(true)
    const move = moveEvent => {
      const state = resizeRef.current
      if (!state) return
      updateAttributes(resizeMediaDimensions(state, moveEvent, node.type.name))
    }
    const finish = () => {
      resizeRef.current = null
      setActive(false)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish, { once: true })
  }
  const ratio = node.type.name === 'image' ? imageAspectRatio(node.attrs.width, node.attrs.height) : null
  const mediaStyle = { width: node.type.name === 'image' && !node.attrs.width ? 'auto' : '100%', height: ratio ? 'auto' : node.attrs.height ? mediaWidth(node.attrs.height) : 'auto', aspectRatio: ratio || undefined }
  const media = node.type.name === 'video'
    ? <video ref={mediaRef} src={node.attrs.src} controls preload="metadata" style={mediaStyle} data-video-src={node.attrs.src} data-drag-handle draggable />
    : <img ref={mediaRef} src={node.attrs.src} alt={node.attrs.alt || ''} style={mediaStyle} data-drag-handle draggable />
  return <NodeViewWrapper className={`resizable-media ${active ? 'is-resizing' : ''}`} onPointerDown={() => setActive(true)}>
    {media}
    <span className="resize-handle resize-handle-nw" onPointerDown={event => beginResize(event, 'nw')} />
    <span className="resize-handle resize-handle-ne" onPointerDown={event => beginResize(event, 'ne')} />
    <span className="resize-handle resize-handle-sw" onPointerDown={event => beginResize(event, 'sw')} />
    <span className="resize-handle resize-handle-se" onPointerDown={event => beginResize(event, 'se')} />
  </NodeViewWrapper>
}

function useLocalState(key, initial) {
  const [value, setValue] = useState(() => {
    try { return JSON.parse(localStorage.getItem(key)) ?? initial } catch { return initial }
  })
  useEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value])
  return [value, setValue]
}

const VAULT_DB_NAME = 'uninotes-vault-storage'
const VAULT_DB_VERSION = 1
const VAULT_STORE = 'handles'

const isTauriRuntime = () => isTauri()

function errorMessage(error, fallback) {
  if (typeof error === 'string') return error
  if (error?.message) return error.message
  if (error?.cause) return errorMessage(error.cause, fallback)
  return fallback
}
let nativeApisPromise
async function nativeApis() {
  if (!nativeApisPromise) {
    nativeApisPromise = Promise.all([
      import('@tauri-apps/plugin-dialog'),
      import('@tauri-apps/plugin-fs'),
      import('@tauri-apps/api/path')
    ]).then(([dialog, fs, path]) => ({ ...fs, ...dialog, join: path.join }))
  }
  return nativeApisPromise
}

function nativeDirectory(path, name = path.split(/[\\/]/).pop() || path) {
  const directory = {
    kind: 'native-directory',
    path,
    name,
    async getFileHandle(fileName) {
      const { readTextFile, join } = await nativeApis()
      const filePath = await join(path, fileName)
      try { await readTextFile(filePath); return nativeFile(filePath, fileName, directory) } catch (error) {
        if (error?.message && !/not found|no such file|cannot find/i.test(error.message)) throw error
        throw Object.assign(new Error(`File not found: ${fileName}`), { name: 'NotFoundError' })
      }
    },
    async getDirectoryHandle(folderName, options = {}) {
      const { mkdir, join } = await nativeApis()
      const folderPath = await join(path, folderName)
      if (options.create) await mkdir(folderPath, { recursive: true })
      return nativeDirectory(folderPath, folderName)
    },
    async removeEntry(entryName, options = {}) {
      const { remove, join } = await nativeApis()
      await remove(await join(path, entryName), { recursive: Boolean(options.recursive) })
    }
  }
  return directory
}

function nativeFile(path, name, parentHandle) {
  return { kind: 'native-file', path, name, parentHandle }
}

function supportsFileSystemAccess() {
  return isTauriRuntime() || (typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function' && typeof indexedDB !== 'undefined')
}

function openVaultDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(VAULT_DB_NAME, VAULT_DB_VERSION)
    request.onupgradeneeded = () => request.result.createObjectStore(VAULT_STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('Unable to open vault storage.'))
  })
}

async function storeVaultHandle(handle) {
  if (isTauriRuntime()) {
    localStorage.setItem('uninotes-native-vault-path', handle.path)
    return
  }
  const db = await openVaultDatabase()
  await new Promise((resolve, reject) => {
    const request = db.transaction(VAULT_STORE, 'readwrite').objectStore(VAULT_STORE).put(handle, 'active')
    request.onsuccess = resolve
    request.onerror = () => reject(request.error || new Error('Unable to remember the vault folder.'))
  })
  db.close()
}

async function loadVaultHandle() {
  if (isTauriRuntime()) {
    const path = localStorage.getItem('uninotes-native-vault-path')
    return path ? nativeDirectory(path) : null
  }
  const db = await openVaultDatabase()
  const handle = await new Promise((resolve, reject) => {
    const request = db.transaction(VAULT_STORE).objectStore(VAULT_STORE).get('active')
    request.onsuccess = () => resolve(request.result || null)
    request.onerror = () => reject(request.error || new Error('Unable to restore the vault folder.'))
  })
  db.close()
  return handle
}

async function clearVaultHandle() {
  if (isTauriRuntime()) {
    localStorage.removeItem('uninotes-native-vault-path')
    return
  }
  const db = await openVaultDatabase()
  await new Promise((resolve, reject) => {
    const request = db.transaction(VAULT_STORE, 'readwrite').objectStore(VAULT_STORE).delete('active')
    request.onsuccess = resolve
    request.onerror = () => reject(request.error || new Error('Unable to forget the vault folder.'))
  })
  db.close()
}

async function ensureVaultPermission(handle, request = false) {
  if (!handle) return false
  const options = { mode: 'readwrite' }
  if (typeof handle.queryPermission === 'function' && await handle.queryPermission(options) === 'granted') return true
  if (request && typeof handle.requestPermission === 'function') return (await handle.requestPermission(options)) === 'granted'
  return false
}

function noteFileName(title) {
  const safe = String(title || 'Untitled note').trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').replace(/\.+$/, '') || 'Untitled note'
  return `${safe}.html`
}

function stripHtmlDocument(source) {
  const parser = new DOMParser()
  const doc = parser.parseFromString(source, 'text/html')
  const body = doc.body
  return {
    content: body?.innerHTML || source,
    title: doc.querySelector('title')?.textContent?.trim() || '',
    defaultAlign: body?.dataset.defaultAlign || body?.style.textAlign || 'left',
    defaultDirection: body?.dir || body?.style.direction || 'ltr'
  }
}

async function scanVault(directoryHandle, onFolder) {
  if (directoryHandle?.kind === 'native-directory') {
    const { readDir, readTextFile, join } = await nativeApis()
    const scannedNotes = []
    const folderNames = new Set()
    async function visit(handle, path = '') {
      const entries = await readDir(handle.path)
      for (const entry of entries) {
        const entryPath = await join(handle.path, entry.name)
        if (entry.isDirectory) {
          const nextPath = path ? `${path}/${entry.name}` : entry.name
          const child = nativeDirectory(entryPath, entry.name)
          folderNames.add(nextPath)
          onFolder?.(nextPath, child)
          await visit(child, nextPath)
          continue
        }
        if (!/\.(html?|md|txt)$/i.test(entry.name)) continue
        const source = await readTextFile(entryPath)
        const parsed = /\.(html?)$/i.test(entry.name) ? stripHtmlDocument(source) : { content: `<p>${source.replace(/[&<>]/g, value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[value]))}</p>`, title: '', defaultAlign: 'left', defaultDirection: 'ltr' }
        const fileHandle = nativeFile(entryPath, entry.name, handle)
        scannedNotes.push({
          id: `${path}/${entry.name}`,
          title: parsed.title || entry.name.replace(/\.(html?|md|txt)$/i, ''),
          fileName: entry.name,
          folder: path,
          parentHandle: handle,
          fileHandle,
          content: parsed.content,
          defaultAlign: parsed.defaultAlign,
          defaultDirection: parsed.defaultDirection,
          _diskSource: source,
          updated: 'Saved'
        })
      }
    }
    await visit(directoryHandle)
    return { notes: scannedNotes, folders: [...folderNames].sort() }
  }
  const scannedNotes = []
  const folderNames = new Set()
  async function visit(handle, path = '') {
    for await (const [name, entry] of handle.entries()) {
      if (entry.kind === 'directory') {
        const nextPath = path ? `${path}/${name}` : name
        folderNames.add(nextPath)
        onFolder?.(nextPath, entry)
        await visit(entry, nextPath)
        continue
      }
      if (!/\.(html?|md|txt)$/i.test(name)) continue
      const file = await entry.getFile()
      const source = await file.text()
      const parsed = /\.(html?)$/i.test(name) ? stripHtmlDocument(source) : { content: `<p>${source.replace(/[&<>]/g, value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[value]))}</p>`, title: '', defaultAlign: 'left', defaultDirection: 'ltr' }
      const title = parsed.title || name.replace(/\.(html?|md|txt)$/i, '')
      scannedNotes.push({
        id: `${path}/${name}`,
        title,
        fileName: name,
        folder: path,
        parentHandle: handle,
        fileHandle: entry,
        content: parsed.content,
        defaultAlign: parsed.defaultAlign,
        defaultDirection: parsed.defaultDirection,
        _diskSource: source,
        updated: 'Saved'
      })
    }
  }
  await visit(directoryHandle)
  return { notes: scannedNotes, folders: [...folderNames].sort() }
}

async function writeNoteFile(note, patch = {}) {
  const next = { ...note, ...patch }
  if (!next.parentHandle || !next.fileName) throw new Error('This note is not attached to a local file.')
  const title = next.title || 'Untitled note'
  const align = next.defaultAlign || 'left'
  const direction = next.defaultDirection || 'ltr'
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title.replace(/[&<>"]/g, value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[value]))}</title></head><body data-default-align="${align}" dir="${direction}" style="text-align:${align};direction:${direction}">${next.content || '<p></p>'}</body></html>`
  if (next.parentHandle.kind === 'native-directory') {
    const { join, writeTextFile } = await nativeApis()
    const path = next.fileHandle?.path || await join(next.parentHandle.path, next.fileName)
    await writeTextFile(path, html)
    return { ...next, fileHandle: nativeFile(path, next.fileName, next.parentHandle), _diskSource: html }
  }
  const fileHandle = next.fileHandle || await next.parentHandle.getFileHandle(next.fileName, { create: true })
  const writable = await fileHandle.createWritable()
  await writable.write(html)
  await writable.close()
  return { ...next, fileHandle, _diskSource: html }
}

async function readNoteSource(note) {
  if (note.fileHandle?.kind === 'native-file') return (await nativeApis()).readTextFile(note.fileHandle.path)
  return (await note.fileHandle.getFile()).text()
}

async function renameNoteFile(note, nextTitle) {
  const nextFileName = noteFileName(nextTitle)
  if (nextFileName === note.fileName) return note
  if (note.parentHandle?.kind === 'native-directory') {
    const { join, readTextFile, remove } = await nativeApis()
    const nextPath = await join(note.parentHandle.path, nextFileName)
    try { await readTextFile(nextPath); throw new Error(`A note named “${nextTitle}” already exists.`) } catch (error) {
      if (error?.message?.includes('already exists')) throw error
    }
    const renamed = await writeNoteFile({ ...note, title: nextTitle, fileName: nextFileName, fileHandle: nativeFile(nextPath, nextFileName, note.parentHandle) })
    await remove(note.fileHandle.path)
    return { ...renamed, id: `${note.folder}/${nextFileName}` }
  }
  try {
    await note.parentHandle.getFileHandle(nextFileName)
    throw new Error(`A note named “${nextTitle}” already exists.`)
  } catch (error) {
    if (error?.name !== 'NotFoundError' && !error?.message?.includes('already exists')) throw error
  }
  const nextFileHandle = await note.parentHandle.getFileHandle(nextFileName, { create: true })
  const renamed = await writeNoteFile({ ...note, title: nextTitle, fileName: nextFileName, fileHandle: nextFileHandle })
  await note.parentHandle.removeEntry(note.fileName)
  return { ...renamed, id: `${note.folder}/${nextFileName}` }
}

function MathNodeView({ node, getPos }) {
  const fieldRef = useRef(null)
  useEffect(() => {
    if (fieldRef.current && fieldRef.current.value !== node.attrs.latex) fieldRef.current.value = node.attrs.latex
  }, [node.attrs.latex])
  const openEditor = event => {
    event.preventDefault()
    event.stopPropagation()
    const position = typeof getPos === 'function' ? getPos() : null
    if (typeof position === 'number') window.dispatchEvent(new CustomEvent('uninotes:open-math', { detail: { position } }))
  }
  return <NodeViewWrapper className={`math-node ${node.attrs.display ? 'math-block' : 'math-inline'}${node.attrs.latex ? '' : ' math-empty'}`} data-math-position={typeof getPos === 'function' ? getPos() : ''} onPointerDownCapture={openEditor} onClickCapture={openEditor}>
    <math-field ref={fieldRef} read-only="true" virtual-keyboard-mode="manual" smart-mode="true" />
  </NodeViewWrapper>
}

function EquationDock({ equation, onChange, onApply, onClose }) {
  const fieldRef = useRef(null)
  useEffect(() => {
    const field = fieldRef.current
    if (!field) return
    field.value = equation.latex
    field.focus()
    const handleInput = () => onChange(field.value)
    field.addEventListener('input', handleInput)
    return () => field.removeEventListener('input', handleInput)
  }, [equation.latex, onChange])
  const toggleKeyboard = () => fieldRef.current?.executeCommand?.('toggleVirtualKeyboard')
  return <div className="equation-dock" role="dialog" aria-label="Equation editor">
    <div className="equation-dock-heading">
      <div><strong>{equation.isNew ? 'Insert equation' : 'Edit equation'}</strong></div>
      <button className="equation-close" onClick={onClose} aria-label="Cancel equation editing"><X size={17} /></button>
    </div>
    <div className="equation-dock-body">
      <math-field ref={fieldRef} virtual-keyboard-mode="manual" smart-mode="true" aria-label="Equation LaTeX editor" />
      <button className="equation-keyboard" onClick={toggleKeyboard} title="Toggle virtual keyboard" aria-label="Toggle virtual keyboard"><Keyboard size={17} /></button>
      <button className="equation-apply" onClick={onApply}>{equation.isNew ? 'Insert equation' : 'Apply changes'}<Check size={15} /></button>
    </div>
  </div>
}

const MathNode = Node.create({
  name: 'math',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({ latex: { default: 'x^2 + y^2 = z^2' }, display: { default: false } }),
  parseHTML: () => [
    { tag: 'span[data-math-inline]', getAttrs: node => ({ latex: node.getAttribute('data-math-inline'), display: false }) },
    { tag: 'div[data-math-block]', getAttrs: node => ({ latex: node.getAttribute('data-math-block'), display: true }) }
  ],
  renderHTML: ({ node, HTMLAttributes }) => node.attrs.display
    ? ['div', mergeAttributes(HTMLAttributes, { 'data-math-block': node.attrs.latex })]
    : ['span', mergeAttributes(HTMLAttributes, { 'data-math-inline': node.attrs.latex })],
  addNodeView: () => ReactNodeViewRenderer(MathNodeView),
  addInputRules: () => [
    new InputRule({ find: /(?:^|\s)\$\$([\s\S]+?)\$\$$/, handler: ({ state, range, match }) => {
      const prefix = match[0].startsWith(' ') ? ' ' : ''
      const node = state.schema.nodes.math.create({ latex: match[1], display: true })
      state.tr.replaceWith(range.from, range.to, prefix ? [state.schema.text(prefix), node] : node)
    }}),
    new InputRule({ find: /(?:^|\s)\$([^$\n]+?)\$$/, handler: ({ state, range, match }) => {
      const prefix = match[0].startsWith(' ') ? ' ' : ''
      const node = state.schema.nodes.math.create({ latex: match[1], display: false })
      state.tr.replaceWith(range.from, range.to, prefix ? [state.schema.text(prefix), node] : node)
    }})
  ]
})

function IconButton({ label, children, active, onClick, style }) {
  return <button className={`icon-button ${active ? 'active' : ''}`} title={label} aria-label={label} onClick={onClick} style={style}>{children}</button>
}

function ColorPicker({ label, value, onChange, compact = false }) {
  const inputRef = useRef(null)
  const rootRef = useRef(null)
  const popRef = useRef(null)
  const [anchor, setAnchor] = useState(null)
  const open = !!anchor
  const setOpen = next => {
    if (!next) return setAnchor(null)
    const rect = rootRef.current?.getBoundingClientRect()
    if (rect) setAnchor({ top: rect.bottom + 6, left: Math.max(8, Math.min(rect.left, window.innerWidth - 300)) })
  }
  useEffect(() => {
    if (!compact || !open) return
    const dismiss = event => {
      if (event.key === 'Escape' || (event.type === 'pointerdown' && !rootRef.current?.contains(event.target) && !popRef.current?.contains(event.target))) setAnchor(null)
    }
    window.addEventListener('keydown', dismiss)
    window.addEventListener('pointerdown', dismiss)
    return () => { window.removeEventListener('keydown', dismiss); window.removeEventListener('pointerdown', dismiss) }
  }, [compact, open])
  const controls = <div className="color-swatches">
    {colorPresets.map(color => <button key={color} type="button" className={`color-preset ${(value || '').toLowerCase() === color ? 'selected' : ''}`} style={{ backgroundColor: color }} aria-label={`${label} ${color}`} onClick={() => { onChange(color); if (compact) setOpen(false) }} />)}
    <button type="button" className="color-custom" onClick={() => inputRef.current?.click()}>Custom</button>
    <input ref={inputRef} className="color-custom-input" type="color" value={value} onChange={event => { onChange(event.target.value); if (compact) setOpen(false) }} aria-label={`Custom ${label}`} />
  </div>
  if (compact) return <div ref={rootRef} className="color-picker color-picker-compact" aria-label={label}>
    <button type="button" className="color-toggle"     onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`${label} palette`}><Palette size={14} style={{ color: value }} /><span className="color-toggle-dot" style={{ backgroundColor: value }} /></button>
        {open && createPortal(<div ref={popRef} className="color-popover" style={{ position: 'fixed', top: anchor.top, left: anchor.left, right: 'auto', zIndex: 2000 }}>{controls}</div>, rootRef.current?.closest('.app-shell, .app-root') || document.body)}
  </div>
  return <div className="color-picker" aria-label={label}>
    <span className="color-picker-label">{label}</span>
    {controls}
  </div>
}

function HighlightButton({ editor, color, onColorChange }) {
  const rootRef = useRef(null)
  const popRef = useRef(null)
  const inputRef = useRef(null)
  const [anchor, setAnchor] = useState(null)
  const openPicker = () => {
    const rect = rootRef.current?.getBoundingClientRect()
    if (!rect) return
    setAnchor({ top: rect.bottom + 6, left: Math.max(8, Math.min(rect.left, window.innerWidth - 300)) })
  }
  useEffect(() => {
    if (!anchor) return
    const dismiss = event => {
      if (event.key === 'Escape' || (event.type === 'pointerdown' && !rootRef.current?.contains(event.target) && !popRef.current?.contains(event.target))) setAnchor(null)
    }
    window.addEventListener('keydown', dismiss)
    window.addEventListener('pointerdown', dismiss)
    return () => { window.removeEventListener('keydown', dismiss); window.removeEventListener('pointerdown', dismiss) }
  }, [anchor])
  const choose = next => {
    onColorChange(next)
    editor.chain().focus().setHighlight({ color: next }).run()
    setAnchor(null)
  }
  const host = rootRef.current?.closest('.app-shell, .app-root') || document.body
  return <div ref={rootRef} className="color-picker color-picker-compact highlight-control" onContextMenu={event => { event.preventDefault(); event.stopPropagation(); openPicker() }}>
    <button type="button" className={`icon-button ${editor.isActive('highlight') ? 'active' : ''}`} title="Highlight (right-click for colors)" aria-label="Highlight"
      onClick={() => editor.chain().focus().toggleHighlight({ color }).run()}>
      <Highlighter size={15} style={{ color }} />
    </button>
    <button type="button" className="highlight-colors" title="Highlight colors" aria-label="Highlight colors" aria-haspopup="true" aria-expanded={!!anchor} onClick={() => anchor ? setAnchor(null) : openPicker()}><span className="color-toggle-dot" style={{ backgroundColor: color }} /></button>
    {anchor && createPortal(<div ref={popRef} className="color-popover" style={{ position: 'fixed', top: anchor.top, left: anchor.left, right: 'auto', zIndex: 2000 }}><div className="color-swatches">
      {colorPresets.map(preset => <button key={preset} type="button" className={`color-preset ${color.toLowerCase() === preset ? 'selected' : ''}`} style={{ backgroundColor: preset }} aria-label={`Highlight ${preset}`} onClick={() => choose(preset)} />)}
      <button type="button" className="color-custom" onClick={() => inputRef.current?.click()}>Custom</button>
      <input ref={inputRef} className="color-custom-input" type="color" value={color} onChange={event => choose(event.target.value)} aria-label="Custom highlight color" />
    </div></div>, host)}
  </div>
}

function SelectionMenu({ editor, settings, setSettings }) {
  const [visible, setVisible] = useState(false)
  const [position, setPosition] = useState({ top: 0, left: 0 })
  useEffect(() => {
    const update = () => {
      const { from, to } = editor.state.selection
      if (from === to) return setVisible(false)
      const start = editor.view.coordsAtPos(from)
      const end = editor.view.coordsAtPos(to)
      setPosition({ top: Math.max(10, start.top - 48), left: Math.max(130, Math.min(window.innerWidth - 130, (start.left + end.right) / 2)) })
      setVisible(true)
    }
    editor.on('selectionUpdate', update)
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => { editor.off('selectionUpdate', update); window.removeEventListener('scroll', update, true); window.removeEventListener('resize', update) }
  }, [editor])
  if (!visible) return null
  return createPortal(<div className="selection-menu" style={{ top: position.top, left: position.left }}>
    <IconButton label="Bold" active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()}><b>B</b></IconButton>
    <IconButton label="Italic" active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()}><i>I</i></IconButton>
    <IconButton label="Underline" active={editor.isActive('underline')} onClick={() => editor.chain().focus().toggleUnderline().run()}><u>U</u></IconButton>
    <ColorPicker compact label="Text color" value={lastTextColor(settings)} onChange={color => { setSettings(current => ({ ...current, textColor: color })); editor.chain().focus().setColor(color).run() }} />
    <HighlightButton editor={editor} color={settings.highlightColor || defaultSettings.highlightColor} onColorChange={highlightColor => setSettings(current => ({ ...current, highlightColor }))} />
    <LineSpacingSelect editor={editor} scope="selection" />
  </div>, editor.view.dom.closest('.app-root') || document.body)
}

export function LineSpacingSelect({ editor, scope }) {
  const heading = editor.getAttributes('heading').level
  const lineHeight = scope === 'document' ? documentLineSpacing(editor.state.doc) : editor.getAttributes(heading ? 'heading' : editor.isActive('codeBlock') ? 'codeBlock' : 'paragraph').lineHeight || ''
  const label = scope === 'document' ? 'Document line spacing' : 'Selection line spacing'
  const values = ['0.75', '1', '1.1', '1.15', '1.2', '1.25', '1.3', '1.4', '1.5', '1.6', '1.75', '2', '2.25', '2.5', '3']
  return <span className="line-spacing-control" title={label}>
    <AlignVerticalSpaceAround size={16} aria-hidden="true" />
    <select aria-label={label} title={label} value={lineHeight} onChange={event => editor.chain().focus().setLineSpacing(event.target.value || null, scope).run()}>
      {lineHeight === 'mixed' && <option value="mixed" disabled>Mixed</option>}<option value="">Default</option>{values.map(value => <option key={value} value={value}>{value}</option>)}{lineHeight && lineHeight !== 'mixed' && !values.includes(lineHeight) && <option value={lineHeight}>{lineHeight}</option>}
    </select>
  </span>
}

function lastTextColor(settings) {
  return settings.textColor || (settings.dark === false ? '#202936' : '#d8dce6')
}

function useAnimatedClose(onCloseNow, delay = 190) {
  const [closing, setClosing] = useState(false)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])
  const close = useCallback(() => {
    if (timer.current) return
    setClosing(true)
    timer.current = setTimeout(onCloseNow, delay)
  }, [onCloseNow, delay])
  return [closing, close]
}

function ContextMenu({ menu: menuProp, onClose }) {
  const [shown, setShown] = useState(menuProp)
  const closing = !menuProp && !!shown
  useEffect(() => {
    if (menuProp) { setShown(menuProp); return }
    const timer = setTimeout(() => setShown(null), 150)
    return () => clearTimeout(timer)
  }, [menuProp])
  const menu = shown
  const firstItem = useRef(null)
  useEffect(() => {
    const dismiss = event => {
      if (event.key === 'Escape' || event.type === 'pointerdown') onClose()
    }
    window.addEventListener('keydown', dismiss)
    window.addEventListener('pointerdown', dismiss)
    return () => { window.removeEventListener('keydown', dismiss); window.removeEventListener('pointerdown', dismiss) }
  }, [onClose])
  useEffect(() => { firstItem.current?.focus() }, [menu])
  if (!menu) return null
  return createPortal(<div className={`context-menu${closing ? ' closing' : ''}`} style={{ left: menu.x, top: menu.y, maxHeight: `calc(100vh - ${Math.max(0, menu.y)}px - 8px)` }} onPointerDown={event => event.stopPropagation()}>
    <div className="context-menu-title">{menu.title}</div>
    {menu.items.map((item, index) => <button ref={index === 0 ? firstItem : null} key={item.label} disabled={item.disabled} onClick={() => { item.action(); onClose() }}><item.icon size={15} /><span>{item.label}</span><kbd>{item.shortcut || ''}</kbd></button>)}
  </div>, document.querySelector('.app-root') || document.body)
}

function htmlTextContent(html) {
  const doc = new DOMParser().parseFromString(html || '', 'text/html')
  return doc.body?.textContent || ''
}

function countTextMatches(text, query) {
  if (!query) return 0
  return text.toLocaleLowerCase().split(query.toLocaleLowerCase()).length - 1
}

function replaceHtmlText(html, query, replacement) {
  if (!query) return { html, count: 0 }
  const doc = new DOMParser().parseFromString(html || '', 'text/html')
  const matcher = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
  let count = 0
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  let node
  while ((node = walker.nextNode())) {
    const value = node.nodeValue || ''
    const matches = value.match(matcher)
    if (!matches) continue
    count += matches.length
    node.nodeValue = value.replace(matcher, replacement)
  }
  return { html: doc.body?.innerHTML || html, count }
}

export function SearchMatchResult({ note, match, onSelectMatch }) {
  return <button onClick={() => onSelectMatch(note.id, match)}><span dir="auto">{match.before}<mark className="search-match">{match.text}</mark>{match.after}</span></button>
}

export function SearchMatchList({ results, scope, onSelectMatch }) {
  if (scope !== 'vault') return results.map(({ note, match }) => <SearchMatchResult key={`${note.id}:${match.from}`} note={note} match={match} onSelectMatch={onSelectMatch} />)
  const groups = new Map()
  results.forEach(({ note, match }) => {
    if (!groups.has(note.id)) groups.set(note.id, { note, matches: [] })
    groups.get(note.id).matches.push(match)
  })
  return [...groups.values()].map(({ note, matches }) => <section key={note.id} className="search-result-group" aria-label={note.fileName || note.title}>
    <div className="search-result-group-title" dir="auto">{note.fileName || note.title}</div>
    {matches.map(match => <SearchMatchResult key={match.from} note={note} match={match} onSelectMatch={onSelectMatch} />)}
  </section>)
}

function SearchPanel({ notes, selectedId, activeEditor, initialScope, replaceMode, onClose: onCloseNow, onSelectMatch, onSelectNote, onReplace }) {
  const [closing, onClose] = useAnimatedClose(onCloseNow)
  const [query, setQuery] = useState('')
  const [replacement, setReplacement] = useState('')
  const scope = initialScope === 'vault' ? 'vault' : 'note'
  const selectedNote = notes.find(note => note.id === selectedId) || notes[0]
  const candidates = scope === 'vault' ? notes : selectedNote ? [selectedNote] : []
  const results = replaceMode
    ? candidates.map(note => ({ note, count: countTextMatches(htmlTextContent(note.content), query) })).filter(result => result.count > 0)
    : candidates.flatMap(note => {
      if (!query || !activeEditor || activeEditor.editor.isDestroyed) return []
      const current = note.id === activeEditor.noteId
      const doc = current && !activeEditor.raw
        ? activeEditor.editor.state.doc
        : ProseMirrorDOMParser.fromSchema(activeEditor.editor.schema).parse(new DOMParser().parseFromString(current ? activeEditor.rawHtml : note.content || '', 'text/html').body)
      return findDocumentMatches(doc, query).map(match => ({ note, match }))
    })
  const total = replaceMode ? results.reduce((sum, result) => sum + result.count, 0) : results.length
  const noteCount = replaceMode ? results.length : new Set(results.map(result => result.note.id)).size
  useEffect(() => {
    const close = event => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose])
  return <div className={`search-overlay${closing ? ' closing' : ''}`} onPointerDown={event => event.target === event.currentTarget && onClose()}>
    <section className="search-panel" role="dialog" aria-modal="true" aria-labelledby="search-title" onPointerDown={event => event.stopPropagation()}>
      <header><div><b id="search-title">{replaceMode ? 'Replace text' : 'Find text'}</b><small>{scope === 'vault' ? 'Across all notes in this vault' : 'Within the current note'}</small></div><button onClick={onClose} aria-label="Close search"><X size={18} /></button></header>
      <label>Search<input autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="Enter text to find" /></label>
      {replaceMode && <label>Replace with<input value={replacement} onChange={event => setReplacement(event.target.value)} placeholder="Replacement text" /></label>}
      <div className="search-summary">{query ? `${total} match${total === 1 ? '' : 'es'} in ${noteCount} note${noteCount === 1 ? '' : 's'}` : 'Type a query to search.'}</div>
      <div className="search-results">{replaceMode
        ? results.map(({ note, count }) => <button key={note.id} onClick={() => onSelectNote(note.id)}><span>{scope === 'vault' ? note.fileName || note.title : note.title}</span><em>{count}</em></button>)
        : <SearchMatchList results={results} scope={scope} onSelectMatch={onSelectMatch} />}{query && !results.length && <p>No matches found.</p>}</div>
      {replaceMode && <button className="search-replace" disabled={!query || !total} onClick={() => onReplace({ query, replacement, scope })}>Replace all</button>}
    </section>
  </div>
}

function Toolbar({ editor, settings, setSettings, onRawHtml, onInsertMath, onInsertMedia, onMediaAlign }) {
  if (!editor) return null
  const heading = editor.getAttributes('heading').level
  const textColor = lastTextColor(settings)
  const highlightColor = settings.highlightColor || defaultSettings.highlightColor
  const fontSize = editor.getAttributes('textStyle').fontSize || 'normal'
  return <div className="toolbar">
    <select aria-label="Block style" value={heading ? `h${heading}` : 'p'} onChange={e => {
      const v = e.target.value
      v === 'p' ? editor.chain().focus().setParagraph().run() : editor.chain().focus().toggleHeading({ level: Number(v.slice(1)) }).run()
    }}>
      <option value="p">Paragraph</option>{[1, 2, 3, 4, 5, 6].map(level => <option key={level} value={`h${level}`}>Heading {level}</option>)}
    </select>
    <select aria-label="Text size" value={fontSize} onChange={e => {
      e.target.value === 'normal' ? editor.chain().focus().unsetFontSize().run() : editor.chain().focus().setFontSize(e.target.value).run()
    }}><option value="normal">Size</option>{['12px', '14px', '16px', '18px', '20px', '24px', '32px', '48px'].map(size => <option key={size} value={size}>{size.replace('px', '')}</option>)}{fontSize !== 'normal' && !['12px', '14px', '16px', '18px', '20px', '24px', '32px', '48px'].includes(fontSize) && <option value={fontSize}>{fontSize}</option>}</select>
    <LineSpacingSelect editor={editor} scope="document" />
    <span className="toolbar-separator" />
    <IconButton label="Bold" active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()}><b>B</b></IconButton>
    <IconButton label="Italic" active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()}><i>I</i></IconButton>
    <IconButton label="Underline" active={editor.isActive('underline')} onClick={() => editor.chain().focus().toggleUnderline().run()}><u>U</u></IconButton>
    <IconButton label="Strike" active={editor.isActive('strike')} onClick={() => editor.chain().focus().toggleStrike().run()}>S̶</IconButton>
    <ColorPicker compact label="Text color" value={textColor} onChange={color => { setSettings(current => ({ ...current, textColor: color })); editor.chain().focus().setColor(color).run() }} />
    <HighlightButton editor={editor} color={highlightColor} onColorChange={color => setSettings(current => ({ ...current, highlightColor: color }))} />
    <span className="toolbar-separator" />
    <IconButton label="Bullet list" active={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()}>•☷</IconButton>
    <IconButton label="Numbered list" active={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()}>1.</IconButton>
    <IconButton label="Inline equation (Ctrl+=)" onClick={() => onInsertMath(false)}>∑</IconButton>
    <IconButton label="Block equation (Ctrl+Shift+=)" onClick={() => onInsertMath(true)}>∫</IconButton>
    <IconButton label="Code block" active={editor.isActive('codeBlock')} onClick={() => editor.chain().focus().toggleCodeBlock().run()}><Code2 size={15} /></IconButton>
    <IconButton label="Block quote" active={editor.isActive('blockquote')} onClick={() => editor.chain().focus().toggleBlockquote().run()}><Quote size={15} /></IconButton>
    <IconButton label="Insert table" onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><Table2 size={15} /></IconButton>
    <IconButton label="Insert image" onClick={() => onInsertMedia('image')}><ImageIcon size={15} /></IconButton>
    <IconButton label="Insert video" onClick={() => onInsertMedia('video')}><Video size={15} /></IconButton>
    <IconButton label="Align media left" onClick={() => onMediaAlign('left')}><AlignLeft size={15} /></IconButton>
    <IconButton label="Align media center" onClick={() => onMediaAlign('center')}><AlignCenter size={15} /></IconButton>
    <IconButton label="Align media right" onClick={() => onMediaAlign('right')}><AlignRight size={15} /></IconButton>
    <IconButton label="Clear formatting" onClick={() => editor.chain().focus().clearNodes().unsetAllMarks().run()}><Eraser size={15} /></IconButton>
    <span className="toolbar-spacer" /><button className="raw-toggle" onClick={onRawHtml}>HTML</button>
  </div>
}

function NoteEditor({ note, settings, setSettings, onDraft, onEquationEditing, onSave, onMetaChange, onEditorReady, searchTarget, onSearchTargetHandled }) {
  const [raw, setRaw] = useState(false)
  const [rawHtml, setRawHtml] = useState(note.content)
  const [equation, setEquation] = useState(null)
  const [contextMenu, setContextMenu] = useState(null)
  const [tocOpen, setTocOpen] = useState(() => localStorage.getItem('uninotes-toc-open') !== '0')
  const [tocSide, setTocSide] = useState(() => localStorage.getItem('uninotes-toc-side') === 'left' ? 'left' : 'right')
  const saveTimer = useRef()
  const equationRef = useRef(null)
  const equationEditingRef = useRef(onEquationEditing)
  equationEditingRef.current = onEquationEditing
  useEffect(() => () => equationEditingRef.current(false), [])
  useEffect(() => { equationRef.current = equation }, [equation])
  const openEquation = (position, node, isNew = false) => {
    setEquation({ position, latex: node.attrs.latex, originalLatex: node.attrs.latex, display: node.attrs.display, isNew })
  }
  const removeIfEmpty = current => {
    if (!current || !editor || current.latex.trim()) return false
    const node = editor.state.doc.nodeAt(current.position)
    if (node?.type.name !== 'math') return false
    editor.view.dispatch(editor.state.tr.delete(current.position, current.position + node.nodeSize))
    return true
  }
  const closeEquation = () => {
    removeIfEmpty(equation)
    setEquation(null)
    onEquationEditing(false)
  }
  const applyEquation = () => {
    if (!equation || !editor) return
    if (removeIfEmpty(equation)) { setEquation(null); onEquationEditing(false); return }
    editor.commands.command(({ tr }) => {
      const node = tr.doc.nodeAt(equation.position)
      if (!node || node.type.name !== 'math') return false
      tr.setNodeMarkup(equation.position, undefined, { ...node.attrs, latex: equation.latex })
      return true
    })
    setEquation(null)
    onEquationEditing(false)
  }
  const insertMath = display => {
    if (!editor) return
    const position = editor.state.selection.from
    const node = editor.state.schema.nodes.math.create({ latex: '', display })
    editor.view.dispatch(editor.state.tr.replaceSelectionWith(node))
    openEquation(position, node, true)
  }
  const insertMedia = type => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = type === 'image' ? 'image/*' : 'video/*'
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file || !editor) return
      const reader = new FileReader()
      reader.onload = () => {
        const src = String(reader.result)
        if (type === 'image') editor.chain().focus().setImage({ src, alt: file.name }).run()
        else editor.chain().focus().insertContent({ type: 'video', attrs: { src } }).run()
      }
      reader.readAsDataURL(file)
    }
    input.click()
  }
  const editor = useEditor({
    extensions: [StarterKit.configure({ heading: { levels: [1, 2, 3, 4, 5, 6] } }), TocFlash, MathNode, VideoNode, MediaImage.configure({ allowBase64: true }), Table.configure({ resizable: true }), TableRow, TableHeader, TableCell, TextAlign.configure({ types: ['heading', 'paragraph', 'tableCell', 'tableHeader'] }), LineSpacing, Underline, TextStyle, FontSize, Color, ContrastHighlight.configure({ multicolor: true }), Link.configure({ openOnClick: false }), Placeholder.configure({ placeholder: '' })],
    shouldRerenderOnTransaction: true,
    content: note.content,
    editorProps: {
      attributes: { class: 'editor-content', spellcheck: 'true' },
      transformPastedHTML: normalizePastedImages,
      handlePaste(view, event) {
        const file = [...(event.clipboardData?.files || [])].find(item => item.type.startsWith('image/'))
        if (!file) return false
        const html = event.clipboardData.getData('text/html')
        if (html && new DOMParser().parseFromString(html, 'text/html').body.textContent.trim()) return false
        const { doc, selection } = view.state
        const reader = new FileReader()
        reader.onload = () => {
          if (view.isDestroyed || view.state.doc !== doc) {
            window.alert('The note changed before the image could be pasted. Please try again.')
            return
          }
          const image = view.state.schema.nodes.image.create({ src: String(reader.result) })
          view.dispatch(view.state.tr.setSelection(selection).replaceSelectionWith(image).scrollIntoView())
        }
        reader.onerror = () => window.alert(`Could not read the pasted image: ${errorMessage(reader.error, 'Clipboard read failed.')}`)
        reader.readAsDataURL(file)
        return true
      },
      handleClick(view, event) {
        const target = event.target instanceof Element ? event.target.closest('.math-node') : null
        if (!target) return false
        try {
          const position = view.posAtDOM(target, 0)
          const node = view.state.doc.nodeAt(position)
          if (node?.type.name === 'math') {
            openEquation(position, node)
            return true
          }
        } catch {}
        return false
      },
      handleKeyDown(view, event) {
        if (event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey) {
          event.preventDefault()
          const inList = editor?.isActive('listItem')
          if (inList) return event.shiftKey ? editor.commands.liftListItem('listItem') : editor.commands.sinkListItem('listItem')
          if (event.shiftKey) {
            const { from } = view.state.selection
            if (from > 0 && view.state.doc.textBetween(from - 1, from) === '\t') view.dispatch(view.state.tr.delete(from - 1, from))
          } else view.dispatch(view.state.tr.insertText('\t'))
          return true
        }
        if (!(event.altKey || event.ctrlKey || event.metaKey) || (event.key !== '=' && event.key !== '+')) return false
        event.preventDefault()
        const position = view.state.selection.from
        const node = view.state.schema.nodes.math.create({ latex: '', display: event.shiftKey })
        view.dispatch(view.state.tr.replaceSelectionWith(node))
        openEquation(position, node, true)
        return true
      }
    },
    onUpdate({ editor: e }) {
      clearTimeout(saveTimer.current)
      onDraft(e.getHTML())
      saveTimer.current = setTimeout(() => onSave(e.getHTML()), 700)
      if (!equationRef.current) {
        const selection = e.state.selection
        const node = selection.node || selection.$from.nodeBefore
        if (node?.type.name === 'math') openEquation(selection.node ? selection.from : selection.from - node.nodeSize, node)
      }
    }
  })
  useEffect(() => {
    if (!editor) return
    onEditorReady?.({ noteId: note.id, editor, raw, rawHtml })
    return () => onEditorReady?.(current => current?.editor === editor ? null : current)
  }, [editor, note.id, onEditorReady, raw, rawHtml])
  useEffect(() => {
    if (!editor || !searchTarget || searchTarget.noteId !== note.id) return
    if (raw) { setRaw(false); return }
    const frame = requestAnimationFrame(() => {
      if (!revealSearchMatch(editor, searchTarget.match)) {
        window.alert('The search result changed. Please search again.')
      }
      onSearchTargetHandled(searchTarget)
    })
    return () => cancelAnimationFrame(frame)
  }, [editor, note.id, onSearchTargetHandled, raw, searchTarget])
  useEffect(() => () => clearTimeout(saveTimer.current), [])
  useEffect(() => { if (editor && editor.getHTML() !== note.content) editor.commands.setContent(note.content, { emitUpdate: false }) }, [editor, note.id])
  useEffect(() => {
    if (!editor) return
    const element = editor.view.dom
    element.style.textAlign = note.defaultAlign || 'left'
    element.style.direction = note.defaultDirection || 'ltr'
  }, [editor, note.id, note.defaultAlign, note.defaultDirection])
  useEffect(() => {
    if (!editor) return
    const handleOpen = event => {
      const position = event.detail?.position
      const node = typeof position === 'number' ? editor.state.doc.nodeAt(position) : null
      if (node?.type.name === 'math') openEquation(position, node)
    }
    window.addEventListener('uninotes:open-math', handleOpen)
    return () => window.removeEventListener('uninotes:open-math', handleOpen)
  }, [editor])
  useEffect(() => {
    if (!equation) return
    const handleEscape = event => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeEquation()
      }
    }
    window.addEventListener('keydown', handleEscape)
    const handleOutside = event => {
      if (!event.target.closest?.('.equation-dock')) closeEquation()
    }
    window.addEventListener('pointerdown', handleOutside)
    return () => { window.removeEventListener('keydown', handleEscape); window.removeEventListener('pointerdown', handleOutside) }
  }, [equation])
  useEffect(() => {
    if (!raw && editor && rawHtml !== editor.getHTML()) editor.commands.setContent(rawHtml)
  }, [raw, editor])
  useEffect(() => {
    const handler = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (editor) onSave(raw ? rawHtml : editor.getHTML()) } }
    window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler)
  }, [editor, onSave, raw, rawHtml])
  const focusTarget = target => {
    if (!editor || !target) return
    try {
      const mediaNode = target.matches('img,video') ? target.closest('.media-node') : null
      const position = editor.view.posAtDOM(mediaNode || target, 0)
      if (target.matches('td,th')) editor.commands.setCellSelection({ anchorCell: position, headCell: position })
      else if (target.matches('img,video')) editor.commands.setNodeSelection(position)
      else editor.commands.setTextSelection(Math.max(1, position))
    } catch {}
  }
  const clipboardAction = action => action().catch(error => window.alert(`Clipboard error: ${errorMessage(error, 'Clipboard operation failed.')}`))
  const setMediaAttribute = (type, attrs) => editor?.chain().focus().updateAttributes(type, attrs).run()
  const setMediaAlign = align => {
    if (!editor) return
    if (editor.isActive('image')) setMediaAttribute('image', { align })
    else if (editor.isActive('video')) setMediaAttribute('video', { align })
  }
  const getContextMenu = event => {
    const target = event.target instanceof Element ? event.target : null
    const selected = editor?.state.selection
    let hasSelection = Boolean(selected && !selected.empty)
    if (target && editor && !target.closest('.math-node')) {
      const media = target.closest('img,video')
      if (media) focusTarget(media)
      else {
        const position = editor.view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
        if (position != null && (!hasSelection || position < selected.from || position > selected.to)) editor.commands.setTextSelection(position)
      }
      hasSelection = !editor.state.selection.empty
    }
    const base = { x: Math.max(8, Math.min(event.clientX, window.innerWidth - 250)), y: Math.max(8, Math.min(event.clientY, window.innerHeight - 360)) }
    if (target?.closest('.math-node')) {
      const nodeElement = target.closest('.math-node')
      return { ...base, title: 'Equation', items: [
        { label: 'Edit equation', icon: Link2, action: () => { const position = Number(nodeElement.dataset.mathPosition); const node = editor.state.doc.nodeAt(position); if (node) openEquation(position, node) } },
        { label: 'Delete equation', icon: Trash2, action: () => editor.chain().focus().deleteSelection().run() }
      ] }
    }
    if (target?.closest('[data-graph-embed]')) return { ...base, title: 'Graph', items: [
      { label: 'Edit graph', icon: Table2, action: () => window.alert('Graph editing is local-only; replace this embed with a new local asset.') },
      { label: 'Delete graph', icon: Trash2, action: () => editor.chain().focus().deleteSelection().run() }
    ] }
    if (target?.closest('table') && !target.closest('img,video')) return { ...base, title: 'Table', items: [
      { label: 'Select this cell', icon: Table2, action: () => focusTarget(target.closest('td,th')) },
      { label: 'Add row below', icon: Plus, action: () => editor.chain().focus().addRowAfter().run() },
      { label: 'Add column right', icon: Plus, action: () => editor.chain().focus().addColumnAfter().run() },
      { label: 'Delete selected row', icon: Minus, action: () => editor.chain().focus().deleteRow().run() },
      { label: 'Delete selected column', icon: Minus, action: () => editor.chain().focus().deleteColumn().run() },
      { label: 'Align left', icon: AlignLeft, action: () => editor.chain().focus().setTextAlign('left').run() },
      { label: 'Align center', icon: AlignCenter, action: () => editor.chain().focus().setTextAlign('center').run() },
      { label: 'Delete table', icon: Trash2, action: () => editor.chain().focus().deleteTable().run() }
    ] }
    if (target?.tagName === 'IMG') return { ...base, title: 'Image', items: [
      { label: 'Copy image', icon: Copy, action: () => clipboardAction(() => copyMedia(editor)) },
      { label: 'Cut image', icon: Scissors, action: () => clipboardAction(() => copyMedia(editor, true)) },
      { label: 'Replace image', icon: Upload, action: () => insertMedia('image') },
      { label: 'Align left', icon: AlignLeft, action: () => setMediaAttribute('image', { align: 'left' }) },
      { label: 'Align center', icon: AlignCenter, action: () => setMediaAttribute('image', { align: 'center' }) },
      { label: 'Align right', icon: AlignRight, action: () => setMediaAttribute('image', { align: 'right' }) },
      { label: 'Original size', icon: ImageIcon, action: () => setMediaAttribute('image', { width: null, height: null }) },
      { label: 'Width 50%', icon: ImageIcon, action: () => setMediaAttribute('image', { width: '50%', height: null }) },
      { label: 'Width 100%', icon: ImageIcon, action: () => setMediaAttribute('image', { width: '100%', height: null }) },
      { label: 'Delete image', icon: Trash2, action: () => editor.chain().focus().deleteSelection().run() }
    ] }
    if (target?.tagName === 'VIDEO') return { ...base, title: 'Video', items: [
      { label: 'Copy video', icon: Copy, action: () => clipboardAction(() => copyMedia(editor)) },
      { label: 'Cut video', icon: Scissors, action: () => clipboardAction(() => copyMedia(editor, true)) },
      { label: 'Replace video', icon: Upload, action: () => insertMedia('video') },
      { label: 'Align left', icon: AlignLeft, action: () => setMediaAttribute('video', { align: 'left' }) },
      { label: 'Align center', icon: AlignCenter, action: () => setMediaAttribute('video', { align: 'center' }) },
      { label: 'Align right', icon: AlignRight, action: () => setMediaAttribute('video', { align: 'right' }) },
      { label: 'Width 50%', icon: Video, action: () => setMediaAttribute('video', { width: '50%', height: null }) },
      { label: 'Width 100%', icon: Video, action: () => setMediaAttribute('video', { width: '100%', height: null }) },
      { label: 'Delete video', icon: Trash2, action: () => editor.chain().focus().deleteSelection().run() }
    ] }
    if (target?.closest('a')) return { ...base, title: 'Link', items: [
      { label: 'Edit link', icon: Link2, action: () => { const href = window.prompt('Link URL', editor.getAttributes('link').href || ''); if (href) editor.chain().focus().setLink({ href }).run() } },
      { label: 'Open link', icon: Upload, action: () => window.open(editor.getAttributes('link').href, '_blank', 'noopener,noreferrer') },
      { label: 'Remove link', icon: Trash2, action: () => editor.chain().focus().unsetLink().run() }
    ] }
    if (target?.closest('pre')) return { ...base, title: 'Code block', items: [
      { label: 'Copy code', icon: Copy, action: () => navigator.clipboard?.writeText(target.closest('pre').innerText) },
      { label: 'Delete code block', icon: Trash2, action: () => editor.chain().focus().toggleCodeBlock().run() }
    ] }
    if (target?.closest('ul,ol')) return { ...base, title: 'List', items: [
      { label: 'Toggle bullets', icon: Minus, action: () => editor.chain().focus().toggleBulletList().run() },
      { label: 'Toggle numbering', icon: Plus, action: () => editor.chain().focus().toggleOrderedList().run() },
      { label: 'Clear list formatting', icon: Eraser, action: () => editor.chain().focus().liftListItem('listItem').run() }
    ] }
    if (/^H[1-6]$/.test(target?.tagName || '')) return { ...base, title: 'Heading', items: [
      ...[1, 2, 3, 4, 5, 6].map(level => ({ label: `Heading ${level}`, icon: Code2, action: () => editor.chain().focus().toggleHeading({ level }).run() })),
      { label: 'Paragraph', icon: Minus, action: () => editor.chain().focus().setParagraph().run() },
      { label: 'Clear formatting', icon: Eraser, action: () => editor.chain().focus().clearNodes().unsetAllMarks().run() }
    ] }
    return { ...base, title: hasSelection ? 'Text selection' : 'Editor', items: [
      { label: 'Bold', icon: Code2, action: () => editor.chain().focus().toggleBold().run(), disabled: !hasSelection },
      { label: 'Italic', icon: Quote, action: () => editor.chain().focus().toggleItalic().run(), disabled: !hasSelection },
      { label: 'Clear formatting', icon: Eraser, action: () => editor.chain().focus().clearNodes().unsetAllMarks().run(), disabled: !hasSelection },
      { label: 'Insert image', icon: ImageIcon, action: () => insertMedia('image') },
      { label: 'Insert video', icon: Video, action: () => insertMedia('video') },
      { label: 'Insert graph', icon: Table2, action: () => editor.chain().focus().insertContent({ type: 'paragraph', content: [{ type: 'text', text: '[Graph placeholder — use a local image or embed]' }] }).run() }
    ] }
  }
  return <main className="editor-pane">
    <div className="editor-topbar"><div className="breadcrumbs"><span>{note.folder}</span><ChevronRight size={14} /><b>{note.title}</b></div></div>
    <section className="file-title-section">
      <label className="file-name-field">File name<input value={note.title} onChange={event => onMetaChange?.({ title: event.target.value })} onBlur={() => onMetaChange?.({ title: note.title, rename: true })} /></label>
      <MetaSwitch label="Alignment" options={[['left', 'Left'], ['right', 'Right']]} value={note.defaultAlign === 'right' ? 'right' : 'left'} onChange={v => onMetaChange?.({ defaultAlign: v })} />
      <MetaSwitch label="Direction" options={[['ltr', 'LTR'], ['rtl', 'RTL']]} value={note.defaultDirection === 'rtl' ? 'rtl' : 'ltr'} onChange={v => onMetaChange?.({ defaultDirection: v })} />
    </section>
    <Toolbar editor={editor} settings={settings} setSettings={setSettings} onInsertMath={insertMath} onInsertMedia={insertMedia} onMediaAlign={setMediaAlign} onRawHtml={() => { setRawHtml(editor?.getHTML() || rawHtml); setRaw(!raw) }} />
    <div className="document-area">
      <div className={`document-layout side-${tocSide}${!editor || raw ? ' toc-absent' : tocOpen ? '' : ' toc-collapsed'}`}>
        <div className="editor-surface" onContextMenu={event => {
          if (raw || !editor) return
          event.preventDefault()
          const menu = getContextMenu(event)
          if (!['Equation', 'Graph'].includes(menu.title)) menu.items.push({ label: 'Paste', icon: ClipboardPaste, action: () => clipboardAction(() => pasteClipboard(editor)) })
          setContextMenu(menu)
        }}>
          {raw ? <textarea className="raw-editor" value={rawHtml} onChange={e => { setRawHtml(e.target.value); onDraft(e.target.value); onSave(e.target.value) }} /> : <><EditorContent editor={editor} />{editor && <SelectionMenu editor={editor} settings={settings} setSettings={setSettings} />}</>}
        </div>
        {editor && !raw && <TocPanel editor={editor} direction={note.defaultDirection || 'ltr'} open={tocOpen} setOpen={setTocOpen} side={tocSide} setSide={setTocSide} />}
      </div>
    </div>
    <ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} />
    {equation && <EquationDock equation={equation} onChange={latex => { onEquationEditing(true); setEquation(current => current ? { ...current, latex } : current) }} onApply={applyEquation} onClose={closeEquation} />}
  </main>
}

function MetaSwitch({ label, options, value, onChange }) {
  const next = options.find(o => o[0] !== value)[0]
  return <div className="meta-switch"><span>{label}</span><button type="button" role="switch" aria-checked={value === options[1][0]} onClick={() => onChange(next)}>{options.map(o => <i key={o[0]} className={o[0] === value ? 'on' : ''}>{o[1]}</i>)}</button></div>
}

export function TocPanel({ editor, direction, open, setOpen, side, setSide }) {
  const [top, setTop] = useState(() => Number(localStorage.getItem('uninotes-toc-top')) || 100)
  const [holding, setHolding] = useState(false)
  const [activeHeading, setActiveHeading] = useState(null)
  const panelRef = useRef(null)
  const dragged = useRef(false)
  const startDrag = event => {
    if (event.button !== 0 || event.target.closest('.toc-head button')) return
    const startY = event.clientY, startTop = top
    let next = startTop, active = false
    const move = e => {
      if (!active) { if (Math.abs(e.clientY - startY) > 6) cleanup(); return }
      next = Math.max(50, Math.min(window.innerHeight - 80, startTop + e.clientY - startY))
      setTop(next)
    }
    const timer = setTimeout(() => { active = true; dragged.current = true; setHolding(true) }, 100)
    function cleanup() {
      clearTimeout(timer)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
    function up() {
      cleanup()
      if (active) {
        localStorage.setItem('uninotes-toc-top', String(next))
        setHolding(false)
        setTimeout(() => { dragged.current = false }, 0)
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  const flip = () => setSide(value => { const next = value === 'left' ? 'right' : 'left'; localStorage.setItem('uninotes-toc-side', next); return next })
  const doc = editor.state.doc
  const headings = useMemo(() => {
    const list = []
    const counters = []
    doc.descendants((node, pos) => {
      if (node.type.name === 'heading') {
        if (!node.textContent.trim()) return false
        const level = node.attrs.level
        while (counters.length && counters[counters.length - 1].level > level) counters.pop()
        if (counters.length && counters[counters.length - 1].level === level) counters[counters.length - 1].count++
        else counters.push({ level, count: 1 })
        list.push({ pos, level, text: node.textContent, number: counters.map(item => item.count).join('.') + '.' })
        return false
      }
      return node.isBlock && !['bulletList', 'orderedList', 'listItem', 'blockquote', 'doc'].includes(node.type.name) ? false : undefined
    })
    return list
  }, [doc])
  useEffect(() => {
    const workspace = editor.view.dom.closest('.workspace-body')
    if (!workspace) return
    return trackHeading(editor, workspace, headings, setActiveHeading)
  }, [editor, headings])
  useEffect(() => {
    const panel = panelRef.current
    const button = panel?.querySelector('[aria-current="location"]')
    if (!button) return
    const bounds = panel.getBoundingClientRect()
    const item = button.getBoundingClientRect()
    if (item.top < bounds.top) panel.scrollTop -= bounds.top - item.top
    else if (item.bottom > bounds.bottom) panel.scrollTop += item.bottom - bounds.bottom
  }, [activeHeading, open])
  const toggle = () => setOpen(value => { localStorage.setItem('uninotes-toc-open', value ? '0' : '1'); return !value })
  const jump = pos => {
    setActiveHeading(pos)
    const dom = editor.view.nodeDOM(pos)
    if (dom instanceof Element) dom.scrollIntoView({ behavior: 'smooth', block: 'start' })
    const id = Date.now()
    editor.view.dispatch(editor.state.tr.setMeta(tocFlashKey, { pos, id }))
    setTimeout(() => { if (tocFlashKey.getState(editor.state)?.id === id) editor.view.dispatch(editor.state.tr.setMeta(tocFlashKey, null)) }, 3000)
    editor.chain().setTextSelection(pos + 1).run()
  }
  if (!open) return <div className="toc-dock collapsed"><button className={`toc-toggle side-${side}`} onClick={toggle} aria-label="Show table of contents" title="Show table of contents" style={{ top }}><ListTree size={16} /></button></div>
  return <div className="toc-dock"><nav ref={panelRef} className={`toc-panel side-${side}${holding ? ' dragging' : ''}`} aria-label="Table of contents" dir={direction} style={{ top }} onClickCapture={e => { if (dragged.current) { e.preventDefault(); e.stopPropagation() } }}>
    <div className="toc-head" title="Press and hold, then drag up or down to move" onPointerDown={startDrag}><strong>Contents</strong><span><button onClick={flip} aria-label={side === 'left' ? 'Move contents to right' : 'Move contents to left'} title={side === 'left' ? 'Move to right' : 'Move to left'}><ArrowLeftRight size={14} /></button><button onClick={toggle} aria-label="Hide table of contents"><X size={14} /></button></span></div>
    {headings.length === 0 ? <p className="toc-empty">Add headings to build a table of contents.</p> : <ul>{headings.map(h => <li key={h.pos} className={`lvl-${h.level}`} style={{ paddingInlineStart: (h.level - 1) * 12 }}><button onClick={() => jump(h.pos)} title={h.text} aria-current={h.pos === activeHeading ? 'location' : undefined}><span className="toc-num">{h.number.slice(0, -1).split('.').pop() + '.'}</span>{h.text}</button></li>)}</ul>}
  </nav></div>
}

function folderTreeFromPaths(paths) {
  const root = { children: new Map() }
  for (const path of paths) {
    let node = root
    let currentPath = ''
    for (const name of path.split('/')) {
      currentPath = currentPath ? `${currentPath}/${name}` : name
      if (!node.children.has(name)) node.children.set(name, { name, path: currentPath, children: new Map() })
      node = node.children.get(name)
    }
  }
  const sort = node => {
    node.children = new Map([...node.children.values()].sort((a, b) => a.name.localeCompare(b.name)).map(child => [child.name, child]))
    node.children.forEach(sort)
    return node
  }
  return sort(root)
}

function FolderTree({ node, notes, selectedId, folderFilter, expandedFolders, onToggleFolder, onSelectFolder, onSelectNote, onContextMenu }) {
  return [...node.children.values()].map(folder => {
    const expanded = expandedFolders.has(folder.path)
    const folderNotes = notes.filter(note => note.folder === folder.path)
    return <div className="tree-folder" key={folder.path}>
      <div className={`tree-folder-row ${folderFilter === folder.path ? 'active' : ''}`}>
        <button type="button" className="tree-expander" aria-label={`${expanded ? 'Collapse' : 'Expand'} ${folder.name}`} onClick={() => onToggleFolder(folder.path)}>
          {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </button>
        <button data-folder-name={folder.path} onContextMenu={onContextMenu} className="tree-item" onClick={() => { onSelectFolder(folder.path); onToggleFolder(folder.path) }}>
          <Folder size={16} /><span>{folder.name}</span><em>{folderNotes.length + [...folder.children.values()].reduce((count, child) => count + notes.filter(note => note.folder === child.path || note.folder.startsWith(`${child.path}/`)).length, 0)}</em>
        </button>
      </div>
      {expanded && <div className="tree-folder-children">
        {folderNotes.map(note => <button data-note-id={note.id} onContextMenu={onContextMenu} key={note.id} className={`tree-note ${selectedId === note.id ? 'selected' : ''}`} onClick={() => onSelectNote(note.id)}><File size={14} /><span>{note.title}</span></button>)}
        <FolderTree node={folder} notes={notes} selectedId={selectedId} folderFilter={folderFilter} expandedFolders={expandedFolders} onToggleFolder={onToggleFolder} onSelectFolder={onSelectFolder} onSelectNote={onSelectNote} onContextMenu={onContextMenu} />
      </div>}
    </div>
  })
}

function buildExportHtml(note, settings, theme) {
  const dark = theme === 'dark'
  const headingColors = Object.fromEntries(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map(level => [level, settings.headingColors?.[level] || settings.headingColor || defaultSettings.headingColors[level]]))
  const vars = [`--accent:${settings.accent}`, `--bold:${settings.boldColor}`, `--heading:${headingColors.h1}`, ...Object.entries(headingColors).map(([level, color]) => `--heading-${level}:${color}`)].join(';')
  const align = note.defaultAlign || 'left'
  const direction = note.defaultDirection || 'ltr'
  const doc = new DOMParser().parseFromString(normalizeHighlights(note.content), 'text/html')
  doc.querySelectorAll('img[width],video[width]').forEach(node => {
    node.style.width = mediaWidth(node.getAttribute('width'))
    const ratio = node.tagName === 'IMG' && imageAspectRatio(node.getAttribute('width'), node.getAttribute('height'))
    if (ratio) {
      node.style.height = 'auto'
      node.style.aspectRatio = ratio
    }
  })
  doc.querySelectorAll('[data-math-inline],[data-math-block]').forEach(node => {
    node.textContent = node.getAttribute('data-math-inline') ?? node.getAttribute('data-math-block') ?? ''
  })
  const extra = `html{background:${dark ? '#0e1016' : '#fff'}}body{overflow:auto;background:${dark ? '#0e1016' : '#fff'}}.workspace-body{overflow:visible;min-height:100vh}.editor-pane{margin:0 auto;width:100%;max-width:none}.editor-content strong,.theme-light .editor-content strong{color:var(--bold)}[data-math-inline]{display:inline-block;direction:ltr;font-family:'Cambria Math',Georgia,serif;font-style:italic}[data-math-block]{display:block;text-align:center;margin:1.5rem 0;direction:ltr;font-family:'Cambria Math',Georgia,serif;font-style:italic}html,body,*{-webkit-print-color-adjust:exact;print-color-adjust:exact}@page{margin:0}@media print{html,body{margin:0;height:auto;overflow:visible}.workspace-body{min-height:0;height:auto}.editor-pane{width:100%;margin:0}}`
  const css = `${appCss}\n${extra}`
  return `<!doctype html><html lang="en" class="${dark ? 'dark' : ''}"><head><meta charset="utf-8"><title>${escapeHtml(note.title)}</title><style>${css}</style></head><body class="${dark ? 'theme-dark' : 'theme-light'} density-${settings.density || 'comfortable'}" data-default-align="${align}" dir="${direction}" style="${vars}"><div class="workspace-body"><div class="editor-pane"><div class="editor-content" style="text-align:${align};direction:${direction}">${doc.body.innerHTML}</div></div></div></body></html>`
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]))
}

function ExportDialog({ note, settings, onClose: onCloseNow }) {
  const [closing, onClose] = useAnimatedClose(onCloseNow)
  const [format, setFormat] = useState('pdf')
  const [theme, setTheme] = useState('light')
  const [status, setStatus] = useState('')
  const [openAfter, setOpenAfter] = useState(true)
  const [savedPath, setSavedPath] = useState('')
  const frameRef = useRef(null)
  const effectiveTheme = format === 'pdf' ? 'light' : theme
  const html = useMemo(() => buildExportHtml(note, settings, effectiveTheme), [note, settings, effectiveTheme])
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  const fileName = `${note.title || 'note'}`.replace(/[\\/:*?"<>|]/g, '_')
  const openOutput = async path => {
    try {
      if (path) {
        const { openPath } = await import('@tauri-apps/plugin-opener')
        await openPath(path)
      } else {
        const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
        window.open(url, '_blank')
        setTimeout(() => URL.revokeObjectURL(url), 60000)
      }
    } catch (error) { setStatus(`Could not open the file: ${error?.message || error}`) }
  }
  const saveHtml = async () => {
    try {
      if (window.__TAURI_INTERNALS__) {
        const { save, writeTextFile } = await nativeApis()
        const path = await save({ defaultPath: `${fileName}.html`, filters: [{ name: 'HTML', extensions: ['html'] }] })
        if (!path) return
        await writeTextFile(path, html)
        setSavedPath(path)
        setStatus('Saved.')
        if (openAfter) await openOutput(path)
      } else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
        a.download = `${fileName}.html`
        a.click()
        URL.revokeObjectURL(a.href)
        setStatus('Downloaded.')
        if (openAfter) await openOutput('')
      }
    } catch (error) { setStatus(`Export failed: ${error?.message || error}`) }
  }
  const savePdf = () => {
    const frame = frameRef.current?.contentWindow
    if (!frame) return
    const doc = frame.document
    // One continuous page sized to the content, with zero margins so the browser omits headers/footers.
    const pane = doc.querySelector('.editor-pane')
    const width = 980
    doc.body.style.width = `${width}px`
    const height = Math.ceil(pane.getBoundingClientRect().height) + 2
    doc.getElementById('pdf-page-size')?.remove()
    const style = doc.createElement('style')
    style.id = 'pdf-page-size'
    style.textContent = `@page{size:${width}px ${height}px;margin:0}@media print{html,body{width:${width}px;height:${height}px;overflow:hidden;background:#fff!important}.workspace-body{min-height:0!important;height:auto!important}}`
    doc.head.appendChild(style)
    // Chromium takes page size/margins from the top-level document, so mirror the rule there for the print.
    const parentStyle = document.createElement('style')
    parentStyle.textContent = `@page{size:${width}px ${height}px;margin:0}`
    document.head.appendChild(parentStyle)
    frame.addEventListener('afterprint', () => { parentStyle.remove(); doc.body.style.width = '' }, { once: true })
    frame.focus()
    frame.print()
    setStatus('In the print dialog choose "Save as PDF" and turn off "Headers and footers" if shown.')
  }
  return <div className={`export-backdrop${closing ? ' closing' : ''}`} onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="export-dialog" role="dialog" aria-modal="true" aria-label="Export note">
      <header><b>Export “{note.title}”</b><IconButton label="Close" onClick={onClose}><X size={16} /></IconButton></header>
      <div className="export-options">
        <div className="export-segment" role="group" aria-label="Format">
          <button className={format === 'pdf' ? 'active' : ''} onClick={() => setFormat('pdf')}>PDF</button>
          <button className={format === 'html' ? 'active' : ''} onClick={() => setFormat('html')}>HTML</button>
        </div>
        {format === 'html' && <div className="export-segment" role="group" aria-label="HTML theme">
          <button className={theme === 'light' ? 'active' : ''} onClick={() => setTheme('light')}><Sun size={13} />Light</button>
          <button className={theme === 'dark' ? 'active' : ''} onClick={() => setTheme('dark')}><Moon size={13} />Dark</button>
        </div>}
      </div>
      <iframe ref={frameRef} className="export-preview" title="Export preview" srcDoc={html} sandbox="allow-same-origin allow-modals" />
      <footer>
        <span className="export-status">{status}</span>
        {format === 'html' && <label className="export-open-after"><input type="checkbox" checked={openAfter} onChange={event => setOpenAfter(event.target.checked)} />Open file after export</label>}
        {format === 'html' && savedPath && <button className="empty-action" onClick={() => openOutput(savedPath)}><FolderOpen size={14} />Open file</button>}
        <button className="empty-action" onClick={onClose}>Cancel</button>
        {format === 'pdf'
          ? <button className="empty-action" onClick={savePdf}><Printer size={14} />Save as PDF</button>
          : <button className="empty-action" onClick={saveHtml}><Download size={14} />Save HTML</button>}
      </footer>
    </div>
  </div>
}

function MarkdownConversionDialog({ onClose }) {
  const [source, setSource] = useState(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef(null)
  useEffect(() => {
    const close = event => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose])
  const chooseNative = async () => {
    setStatus('')
    try {
      const { open, readTextFile } = await nativeApis()
      const path = await open({ multiple: false, filters: [{ name: 'Markdown', extensions: ['md'] }] })
      if (!path) return
      setSource(null)
      markdownOutputName(path)
      setSource({ name: path.split(/[\\/]/).pop(), path, content: await readTextFile(path) })
    } catch (error) { setStatus(`Could not open Markdown file: ${errorMessage(error, 'File read failed.')}`) }
  }
  const chooseBrowser = async event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setStatus('')
    setSource(null)
    try {
      markdownOutputName(file.name)
      setSource({ name: file.name, content: await file.text() })
    } catch (error) { setStatus(`Could not open Markdown file: ${errorMessage(error, 'File read failed.')}`) }
  }
  const save = async () => {
    if (!source) return
    setBusy(true)
    setStatus('')
    try {
      const name = markdownOutputName(source.name)
      if (isTauriRuntime()) {
        const { save: saveFile, writeTextFile } = await nativeApis()
        const path = await saveFile({ defaultPath: name, filters: [{ name: 'HTML', extensions: ['html', 'htm'] }] })
        if (!path) return
        requireHtmlPath(path)
        await writeTextFile(path, markdownToHtml(source.content, source.name, undefined, { sourcePath: source.path, outputPath: path }))
        setStatus('HTML file saved.')
      } else if (window.showSaveFilePicker) {
        const html = markdownToHtml(source.content, source.name)
        const handle = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: 'HTML', accept: { 'text/html': ['.html', '.htm'] } }] })
        requireHtmlPath(handle.name)
        const writable = await handle.createWritable()
        await writable.write(html)
        await writable.close()
        setStatus('HTML file saved.')
      } else {
        const html = markdownToHtml(source.content, source.name)
        const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }))
        const link = document.createElement('a')
        link.href = url
        link.download = name
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 60000)
        setStatus('HTML file downloaded.')
      }
    } catch (error) {
      if (error?.name !== 'AbortError') setStatus(`Conversion failed: ${errorMessage(error, 'Could not save HTML.')}`)
    } finally { setBusy(false) }
  }
  return <div className="export-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="export-dialog markdown-conversion" role="dialog" aria-modal="true" aria-labelledby="markdown-conversion-title">
      <header><b id="markdown-conversion-title">Convert Markdown to HTML</b><IconButton label="Close" onClick={onClose}><X size={16} /></IconButton></header>
      <div className="markdown-conversion-body">
        <p>Choose a Markdown file, then save the converted HTML separately. Unsafe embedded HTML is removed.</p>
        <input ref={inputRef} type="file" accept=".md,text/markdown" hidden onChange={chooseBrowser} />
        <button className="empty-action" disabled={busy} onClick={() => isTauriRuntime() ? chooseNative() : inputRef.current?.click()}><FolderOpen size={14} />Choose Markdown file</button>
        <span>{source?.name || 'No file selected'}</span>
      </div>
      <footer><span className="export-status" role="status">{status}</span><button className="empty-action" onClick={onClose}>Close</button><button className="empty-action" disabled={!source || busy} onClick={save}><Download size={14} />Save HTML</button></footer>
    </section>
  </div>
}

function TabBar({ tabs, activeId, pinned, onSelect, onClose, onTogglePin, canClose, onReorder, onContextMenu }) {
  const moved = useRef(false)
  const [overId, setOverId] = useState(null)
  const [dragging, setDragging] = useState(null)
  const startDrag = (event, id) => {
    if (event.button !== 0 || event.target.closest('button')) return
    const startX = event.clientX
    let active = false
    let over = null
    const move = e => {
      if (!active && Math.abs(e.clientX - startX) < 6) return
      if (!active) { active = true; setDragging(id) }
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-tab-id]')?.dataset.tabId
      over = target && target !== id ? target : null
      setOverId(over)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (active) { moved.current = true; setTimeout(() => { moved.current = false }, 0); if (over) onReorder(id, over) }
      setDragging(null)
      setOverId(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  return <div className="tab-bar" role="tablist">
    {tabs.map(note => {
      const isPinned = pinned.includes(note.id)
      return <div key={note.id} role="tab" aria-selected={note.id === activeId} className={`tab ${dragging === note.id ? 'dragging' : ''} ${note.id === activeId ? 'active' : ''} ${isPinned ? 'pinned' : ''} ${overId === note.id ? 'drop-target' : ''}`} title={note.title} data-tab-id={note.id} onPointerDown={event => startDrag(event, note.id)} onContextMenu={event => onContextMenu(event, note)} onClick={() => { if (moved.current) { moved.current = false; return } onSelect(note.id) }} onAuxClick={event => { if (event.button === 1) { event.preventDefault(); onClose(note.id) } }}>
        <button type="button" className="tab-pin" aria-label={isPinned ? 'Unpin tab' : 'Pin tab'} title={isPinned ? 'Unpin' : 'Pin'} onClick={event => { event.stopPropagation(); onTogglePin(note.id) }}><Pin size={12} /></button>
        <span className="tab-title">{note.title || 'Untitled'}</span>
        {canClose && <button type="button" className="tab-close" aria-label="Close tab" onClick={event => { event.stopPropagation(); onClose(note.id) }}><X size={12} /></button>}
      </div>
    })}
  </div>
}
function VaultSidebar({ vault, notes, folders, resetExpansionKey, selectedId, onSelect, onNewNote, onNewFolder, onOpenVault, onNewVault, onConvertMarkdown, folderFilter, setFolderFilter, collapsed, onToggle, onRenameFile, onRenameFolder, onDeleteFile, onDeleteFolder, onDeleteVault, onReveal, onExport, settings, setSettings, onOpenSettings }) {
  const [contextMenu, setContextMenu] = useState(null)
  const [expandedFolders, setExpandedFolders] = useState(() => new Set())
  const folderTree = useMemo(() => folderTreeFromPaths(folders), [folders])
  useEffect(() => {
    setExpandedFolders(new Set())
  }, [resetExpansionKey])
  const toggleFolder = path => setExpandedFolders(current => {
    const next = new Set(current)
    if (next.has(path)) next.delete(path)
    else next.add(path)
    return next
  })
  const createFolder = target => {
    if (target) setExpandedFolders(current => {
      const next = new Set(current)
      const parts = target.split('/')
      parts.forEach((_, index) => next.add(parts.slice(0, index + 1).join('/')))
      return next
    })
    onNewFolder(target)
  }
  const openMenu = event => {
    event.preventDefault()
    const target = event.target instanceof Element ? event.target.closest('[data-note-id],[data-folder-name]') : null
    const noteId = target?.dataset.noteId
    const folderName = target?.dataset.folderName
    if (noteId) {
      setContextMenu({ x: Math.min(event.clientX, window.innerWidth - 230), y: Math.min(event.clientY, window.innerHeight - 170), title: 'Note', items: [
        { label: 'Export', icon: Upload, action: () => onExport(noteId) },
        { label: 'Rename note', icon: File, action: () => onRenameFile(noteId) },
        { label: 'Delete note', icon: Trash2, action: () => onDeleteFile(noteId) },
        { label: 'Reveal in file explorer', icon: FolderOpen, action: () => onReveal({ type: 'note', id: noteId }) }
      ] })
      return
    }
    if (folderName) {
      setContextMenu({ x: Math.min(event.clientX, window.innerWidth - 230), y: Math.min(event.clientY, window.innerHeight - 170), title: 'Folder', items: [
        { label: 'Create note', icon: FilePlus2, action: () => onNewNote(folderName) },
        { label: 'Create sub-folder', icon: FolderPlus, action: () => createFolder(folderName) },
        { label: 'Rename folder', icon: Folder, action: () => onRenameFolder(folderName) },
        { label: 'Delete folder', icon: Trash2, action: () => onDeleteFolder(folderName) },
        { label: 'Reveal in file explorer', icon: FolderOpen, action: () => onReveal({ type: 'folder', id: folderName }) }
      ] })
      return
    }
    const items = [
      { label: 'Open vault', icon: Folder, action: onOpenVault },
      { label: 'New note', icon: FilePlus2, action: onNewNote },
      { label: 'New folder', icon: FolderPlus, action: () => createFolder(folderName || '') },
      { label: 'Convert Markdown to HTML', icon: File, action: onConvertMarkdown },
    ]
    if (vault && !noteId && !folderName) items.splice(3, 0, { label: 'Close vault', icon: X, action: onDeleteVault }, { label: 'Reveal vault in file explorer', icon: FolderOpen, action: () => onReveal({ type: 'vault' }) })
    setContextMenu({ x: Math.min(event.clientX, window.innerWidth - 230), y: Math.min(event.clientY, window.innerHeight - 170), title: 'Explorer', items })
  }
  if (collapsed) return <><aside className="sidebar collapsed" onContextMenu={openMenu}><button className="expand-button" onClick={onToggle} aria-label="Expand sidebar"><PanelLeftOpen size={18} /></button><div className="collapsed-brand"><img src={zumnariesLogo} alt="Zuminaries logo" /></div><div className="sidebar-tools collapsed-tools"><IconButton label={settings.dark ? 'Switch to light theme' : 'Switch to dark theme'} onClick={() => setSettings({ ...settings, dark: !settings.dark })}>{settings.dark ? <Sun size={16} /> : <Moon size={16} />}</IconButton><IconButton label="Settings" onClick={onOpenSettings}><Settings size={16} /></IconButton></div></aside><ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} /></>
  return <><aside className="sidebar" onContextMenu={openMenu}>
    <div className="brand"><div className="brand-mark"><img src={zumnariesLogo} alt="Zuminaries logo" /></div><div><strong>Mr.Summaries Notes</strong></div><button className="ghost-icon" onClick={onToggle}><PanelLeftClose size={17} /></button></div>
    
    {!vault ? <><div className="vault-header"><div><b>{vault?.name || 'No vault opened'}</b></div><IconButton label="Vault menu" onClick={openMenu}><MoreHorizontal size={17} /></IconButton></div><div className="no-vault-actions"><p>No vault is open.</p><button onClick={onOpenVault}><Folder size={15} />Open vault</button><button onClick={onNewVault}><Plus size={15} />Create vault</button></div></> : <>
    <label className="search"><Search size={16} /><input placeholder="Search notes..." /></label><div className="vault-header"><div><b>{vault?.name || 'No vault opened'}</b></div><IconButton label="Vault menu" onClick={openMenu}><MoreHorizontal size={17} /></IconButton></div>
    <div className="tree">
      {notes.filter(note => !note.folder).map(note => <button data-note-id={note.id} onContextMenu={openMenu} key={note.id} className={`tree-note tree-root-note ${selectedId === note.id ? 'selected' : ''}`} onClick={() => onSelect(note.id)}><File size={14} /><span>{note.title}</span></button>)}
      <FolderTree node={folderTree} notes={notes} selectedId={selectedId} folderFilter={folderFilter} expandedFolders={expandedFolders} onToggleFolder={toggleFolder} onSelectFolder={setFolderFilter} onSelectNote={onSelect} onContextMenu={openMenu} />
    </div></>}
    <div className="sidebar-bottom"><div className="sidebar-tools"><IconButton label="Settings" onClick={onOpenSettings}><Settings size={16} /></IconButton><IconButton label={settings.dark ? 'Switch to light theme' : 'Switch to dark theme'} onClick={() => setSettings({ ...settings, dark: !settings.dark })}>{settings.dark ? <Sun size={16} /> : <Moon size={16} />}</IconButton></div></div>
  </aside><ContextMenu menu={contextMenu} onClose={() => setContextMenu(null)} /></>
}

function SettingsPanel({ settings, setSettings, onClose: onCloseNow }) {
  const [closing, onClose] = useAnimatedClose(onCloseNow)
  useEffect(() => {
    const close = event => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [onClose])
  return <div className={`settings-overlay${closing ? ' closing' : ''}`} onPointerDown={event => event.target === event.currentTarget && onClose()}><section className="settings-panel" onPointerDown={event => event.stopPropagation()}><header><b>Workspace settings</b><button onClick={onClose}><X size={18} /></button></header>
    <ColorPicker label="Accent color" value={settings.accent} onChange={accent => setSettings({ ...settings, accent })} />
    {['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map(level => <ColorPicker key={level} label={`Heading ${level.slice(1)}`} value={settings.headingColors?.[level] || settings.headingColor} onChange={color => setSettings({ ...settings, headingColors: { ...(settings.headingColors || {}), [level]: color }, headingColor: level === 'h1' ? color : settings.headingColor })} />)}
    <ColorPicker label="Bold / text color" value={settings.boldColor} onChange={boldColor => setSettings({ ...settings, boldColor })} />
    <label>Interface density<select value={settings.density} onChange={e => setSettings({ ...settings, density: e.target.value })}><option value="comfortable">Comfortable</option><option value="compact">Compact</option></select></label>
    <label>Default text alignment<select value={settings.defaultAlign || 'left'} onChange={e => setSettings({ ...settings, defaultAlign: e.target.value })}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label>
    <label>Default text direction<select value={settings.defaultDirection || 'ltr'} onChange={e => setSettings({ ...settings, defaultDirection: e.target.value })}><option value="auto">Auto</option><option value="ltr">LTR</option><option value="rtl">RTL</option></select></label>
  </section></div>
}

function FirstUsePanel({ settings, setSettings, onOpenVault, onCreateVault }) {
  return <div className="first-use-overlay"><section className="first-use-panel" role="dialog" aria-modal="true" aria-labelledby="first-use-title">
    <h1 id="first-use-title">Choose an accent</h1>
    <p>Select a color for controls and focus states.</p>
    <div className="first-use-swatches">{colorPresets.map(color => <button key={color} className="first-use-swatch" style={{ backgroundColor: color }} aria-label={`Use ${color} accent`} onClick={() => setSettings({ ...settings, accent: color, accentChosen: true })} />)}</div>
    <button className="first-use-custom" onClick={() => setSettings({ ...settings, accentChosen: true })}>Use default</button>
    <div className="first-use-vault-actions"><button onClick={onOpenVault}>Open vault</button><button onClick={onCreateVault}>Create vault</button></div>
  </section></div>
}

function TitleBar() {
  const [maximized, setMaximized] = useState(false)
  const winRef = useRef(null)
  useEffect(() => {
    let unlisten
    import('@tauri-apps/api/window').then(({ getCurrentWindow }) => {
      const win = getCurrentWindow()
      winRef.current = win
      const sync = () => win.isMaximized().then(setMaximized)
      sync()
      win.onResized(sync).then(fn => { unlisten = fn })
    })
    return () => unlisten?.()
  }, [])
  const act = name => () => winRef.current?.[name]()
  return <div className="titlebar" data-tauri-drag-region>
    <div className="titlebar-brand" data-tauri-drag-region><img src={zumnariesLogo} alt="" draggable="false" /><span data-tauri-drag-region>Mr.Summaries Notes</span></div>
    <div className="titlebar-controls">
      <button aria-label="Minimize" onClick={act('minimize')}><svg width="10" height="10" viewBox="0 0 10 10"><path d="M1 5h8" stroke="currentColor" strokeWidth="1" /></svg></button>
      <button aria-label={maximized ? 'Restore' : 'Maximize'} onClick={act('toggleMaximize')}>{maximized
        ? <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor"><rect x="1.5" y="3" width="5.5" height="5.5" rx="1" /><path d="M3.5 3V2a1 1 0 0 1 1-1H8a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1H7" /></svg>
        : <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor"><rect x="1" y="1" width="8" height="8" rx="1.5" /></svg>}</button>
      <button className="close" aria-label="Close" onClick={act('close')}><svg width="10" height="10" viewBox="0 0 10 10"><path d="M1 1l8 8M9 1L1 9" stroke="currentColor" strokeWidth="1" /></svg></button>
    </div>
  </div>
}

export default function App() {
  useEffect(() => {
    if (!isTauri()) return
    let unlisten
    import('@tauri-apps/api/window').then(({ getCurrentWindow }) => {
      const win = getCurrentWindow()
      win.onCloseRequested(async event => {
        event.preventDefault()
        if (notesRef.current.some(note => note._dirty || note._editing || note._conflict) &&
          !window.confirm('There are unsaved edits. Close and discard them?')) return
        document.documentElement.classList.add('app-closing')
        await new Promise(resolve => setTimeout(resolve, 260))
        await win.destroy()
      }).then(fn => { unlisten = fn })
    })
    return () => unlisten?.()
  }, [])
  const [vault, setVault] = useLocalState('uninotes-vault', null)
  const [notes, setNotesState] = useState([])
  const notesRef = useRef(notes)
  const setNotes = update => {
    const next = typeof update === 'function' ? update(notesRef.current) : update
    notesRef.current = next
    setNotesState(next)
  }
  const [folders, setFolders] = useState([])
  const [vaultLoadVersion, setVaultLoadVersion] = useState(0)
  const [settings, setSettings] = useLocalState('uninotes-settings', defaultSettings)
  const [selectedId, setSelectedId] = useState('')
  const [folderFilter, setFolderFilter] = useState(null)
  const [showSettings, setShowSettings] = useState(false)
  const [searchPanel, setSearchPanel] = useState(null)
  const [activeEditor, setActiveEditor] = useState(null)
  const [searchTarget, setSearchTarget] = useState(null)
  const handleSearchTarget = useCallback(target => setSearchTarget(current => current === target ? null : current), [])
  const [collapsed, setCollapsed] = useState(false)
  const [vaultBusy, setVaultBusy] = useState(true)
  const [vaultError, setVaultError] = useState('')
  const [convertingMarkdown, setConvertingMarkdown] = useState(false)
  const folderHandles = useRef(new Map())
  const vaultHandleRef = useRef(null)
  const runVault = useRef(createSerialQueue()).current
  const draftTimers = useRef(new Map())
  useEffect(() => {
    const warn = event => {
      if (!notesRef.current.some(note => note._dirty || note._editing || note._conflict)) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])
  const selected = vault ? notes.find(n => n.id === selectedId) || notes[0] : null
  const bodyRef = useRef(null)
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0 }, [selected?.id])
  const [openTabs, setOpenTabs] = useState([])
  const [pinnedIds, setPinnedIds] = useLocalState('uninotes-pinned-notes', [])
  useEffect(() => {
    if (!selected) return
    setOpenTabs(tabs => tabs.includes(selected.id) ? tabs : [...tabs, selected.id])
  }, [selected?.id])
  useEffect(() => {
    if (!vault || !notes.length) return
    const ids = new Set(notes.map(n => n.id))
    setOpenTabs(tabs => tabs.every(id => ids.has(id)) ? tabs : tabs.filter(id => ids.has(id)))
    setPinnedIds(pins => Array.isArray(pins) && pins.every(id => ids.has(id)) ? pins : (Array.isArray(pins) ? pins : []).filter(id => ids.has(id)))
  }, [notes, vault])
  const tabIds = useMemo(() => {
    const ids = new Set(notes.map(n => n.id))
    const pins = (Array.isArray(pinnedIds) ? pinnedIds : []).filter(id => ids.has(id))
    return [...pins, ...openTabs.filter(id => ids.has(id) && !pins.includes(id))]
  }, [notes, openTabs, pinnedIds])
  const togglePin = id => setPinnedIds(pins => {
    const list = Array.isArray(pins) ? pins : []
    return list.includes(id) ? list.filter(p => p !== id) : [...list, id]
  })
  const [tabMenu, setTabMenu] = useState(null)
  useEffect(() => {
    const block = event => { if (!event.target.closest?.('input,textarea')) event.preventDefault() }
    window.addEventListener('contextmenu', block)
    return () => window.removeEventListener('contextmenu', block)
  }, [])
  const reorderTabs = (dragId, targetId) => {
    if (!dragId || dragId === targetId) return
    const pins = Array.isArray(pinnedIds) ? pinnedIds : []
    const move = list => {
      const next = list.filter(id => id !== dragId)
      const at = next.indexOf(targetId)
      if (at < 0) return list
      next.splice(list.indexOf(dragId) < list.indexOf(targetId) ? at + 1 : at, 0, dragId)
      return next
    }
    if (pins.includes(dragId) && pins.includes(targetId)) setPinnedIds(move(pins))
    else if (!pins.includes(dragId) && !pins.includes(targetId)) setOpenTabs(tabs => move(tabs))
  }
  const openTabMenu = (event, note) => {
    event.preventDefault()
    event.stopPropagation()
    const pinned = (Array.isArray(pinnedIds) ? pinnedIds : []).includes(note.id)
    setTabMenu({
      x: Math.min(event.clientX, window.innerWidth - 240), y: Math.min(event.clientY, window.innerHeight - 260), title: note.title || 'Untitled',
      items: [
        { label: pinned ? 'Unpin' : 'Pin', icon: Pin, action: () => togglePin(note.id) },
        { label: 'Rename', icon: File, action: () => renameFile(note.id) },
        { label: 'Export', icon: Download, action: () => setExportOpen(note.id) },
        { label: 'Reveal in file manager', icon: FolderOpen, action: () => revealItem({ type: 'note', id: note.id }) },
        { label: 'Close', icon: X, disabled: tabIds.length <= 1, action: () => closeTab(note.id) },
        { label: 'Close others', icon: X, disabled: tabIds.length <= 1, action: () => { setOpenTabs([note.id]); setPinnedIds(pins => (Array.isArray(pins) ? pins : []).filter(id => id === note.id)); setSelectedId(note.id) } }
      ]
    })
  }
  const closeTab = id => {
    if (tabIds.length <= 1) return
    const index = tabIds.indexOf(id)
    setOpenTabs(tabs => tabs.filter(t => t !== id))
    setPinnedIds(pins => (Array.isArray(pins) ? pins : []).filter(p => p !== id))
    if (selected?.id === id) setSelectedId(tabIds[index + 1] || tabIds[index - 1])
  }
  const refreshVault = async handle => {
    const previous = vaultHandleRef.current
    const handles = new Map()
    const scanned = await scanVault(handle, (path, entry) => handles.set(path, entry))
    if (previous && previous !== handle && notesRef.current.some(note => note._dirty || note._editing || note._conflict)) {
      throw new Error('Resolve or save your pending edits before opening another vault.')
    }
    vaultHandleRef.current = handle
    folderHandles.current = handles
    setVaultLoadVersion(version => version + 1)
    setNotes(scanned.notes)
    setFolders(scanned.folders)
    setSelectedId(scanned.notes[0]?.id || '')
    setFolderFilter(null)
    setVault({ id: handle.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: handle.name })
  }
  useEffect(() => {
    let active = true
    ;(async () => {
      localStorage.removeItem('uninotes-notes')
      localStorage.removeItem('uninotes-folders')
      if (!supportsFileSystemAccess()) {
        if (active) { setVaultBusy(false); setVaultError('Local vault folders require a Chromium-based browser with File System Access support.') }
        return
      }
      try {
        const handle = await loadVaultHandle()
        if (handle && (isTauriRuntime() || await ensureVaultPermission(handle))) {
          await refreshVault(handle)
        } else if (handle) {
          setVault(null)
          await clearVaultHandle()
        }
      } catch (error) {
        if (active) setVaultError(error.message || 'Unable to restore the local vault.')
      } finally {
        if (active) setVaultBusy(false)
      }
    })()
    return () => { active = false }
  }, [])
  const scanCurrentVault = async handle => {
    const handles = new Map()
    const result = await scanVault(handle, (path, entry) => handles.set(path, entry))
    if (handle !== vaultHandleRef.current) return
    folderHandles.current = handles
    setFolders(result.folders)
    setNotes(all => reconcileVaultNotes(all, result.notes))
  }
  const saveInsideQueue = (id, handle) => saveTrackedNote({
    id,
    isCurrent: () => handle === vaultHandleRef.current,
    getNotes: () => notesRef.current,
    setNotes,
    read: readNoteSource,
    write: writeNoteFile,
    refresh: () => scanCurrentVault(handle)
  })
  const queueSave = id => {
    const handle = vaultHandleRef.current
    runVault(() => saveInsideQueue(id, handle)).then(saved => {
      const current = notesRef.current.find(note => note.id === id)
      if (saved && handle === vaultHandleRef.current && current?._dirty && !current._conflict && !draftTimers.current.has(id)) queueSave(id)
    }).catch(error => {
      setVaultError(`Could not save the note: ${errorMessage(error, 'File save failed.')}`)
    })
  }
  const stageNote = (id, patch) => {
    if (!id) return
    setNotes(all => all.map(note => note.id === id ? { ...note, ...patch, _dirty: true, _version: (note._version || 0) + 1, updated: 'Saving' } : note))
    clearTimeout(draftTimers.current.get(id))
    draftTimers.current.set(id, setTimeout(() => { draftTimers.current.delete(id); queueSave(id) }, 700))
  }
  const updateNote = html => {
    if (!selected) return
    const current = notesRef.current.find(note => note.id === selected.id)
    if (!current) return
    if (current.content !== html) stageNote(current.id, { content: html })
    clearTimeout(draftTimers.current.get(current.id))
    draftTimers.current.delete(current.id)
    queueSave(current.id)
  }
  const updateNoteMeta = patch => {
    if (!selected) return
    const { rename, ...changes } = patch
    if (rename) {
      renameFile(selected.id, changes.title, true)
      return
    }
    stageNote(selected.id, changes)
  }
  const reloadConflict = id => {
    const handle = vaultHandleRef.current
    const version = notesRef.current.find(note => note.id === id)?._version
    runVault(async () => {
      if (handle !== vaultHandleRef.current) return
      const handles = new Map()
      const result = await scanVault(handle, (path, entry) => handles.set(path, entry))
      if (handle !== vaultHandleRef.current) return
      const current = notesRef.current.find(note => note.id === id)
      if (!current?._conflict) return
      if (current._version !== version) throw new Error('The draft changed while reloading. Review it and try again.')
      const fresh = result.notes.find(note => note.id === id)
      clearTimeout(draftTimers.current.get(id))
      draftTimers.current.delete(id)
      folderHandles.current = handles
      setFolders(result.folders)
      setNotes(all => fresh
        ? all.map(note => note.id === id ? { ...fresh, _reloadVersion: (note._reloadVersion || 0) + 1 } : note)
        : all.filter(note => note.id !== id))
      if (!fresh) setSelectedId(currentId => currentId === id ? '' : currentId)
    }).catch(error => setVaultError(`Could not reload the note: ${errorMessage(error, 'Reload failed.')}`))
  }
  useEffect(() => {
    const handle = vaultHandleRef.current
    if (!vault || !handle) return
    let active = true
    let timer
    let interval
    let unwatch
    const schedule = () => {
      if (!active) return
      clearTimeout(timer)
      timer = setTimeout(() => {
        runVault(async () => {
          if (active && handle === vaultHandleRef.current) await scanCurrentVault(handle)
        }).catch(error => {
          if (active) setVaultError(`Could not refresh the vault: ${errorMessage(error, 'File scan failed.')}`)
        })
      }, 300)
    }
    if (handle.kind === 'native-directory') {
      interval = setInterval(schedule, 5000)
      nativeApis().then(({ watch }) => watch(handle.path, schedule, { recursive: true, delayMs: 300 })).then(stop => {
        if (active) unwatch = stop
        else stop()
      }).catch(error => {
        if (!active) return
        setVaultError(`Could not watch the vault; checking periodically instead: ${errorMessage(error, 'Watcher unavailable.')}`)
      })
    } else {
      interval = setInterval(schedule, 2500)
    }
    schedule()
    return () => {
      active = false
      clearTimeout(timer)
      clearInterval(interval)
      unwatch?.()
    }
  }, [vault, vaultLoadVersion])
  const chooseVault = async () => {
    if (!supportsFileSystemAccess()) {
      setVaultError('Local vault folders require a Chromium-based browser with File System Access support.')
      return
    }
    try {
      const selected = isTauriRuntime()
        ? await (await nativeApis()).open({ directory: true, multiple: false, recursive: true })
        : await window.showDirectoryPicker({ mode: 'readwrite' })
      const selectedPath = Array.isArray(selected) ? selected[0] : selected
      if (!selectedPath) return
      const selectedHandle = isTauriRuntime() ? nativeDirectory(selectedPath) : selected
      if (!isTauriRuntime() && !await ensureVaultPermission(selectedHandle, true)) throw new Error('Write permission was not granted for this folder.')
      await runVault(async () => {
        await refreshVault(selectedHandle)
        await storeVaultHandle(selectedHandle)
      })
      setSettings(current => ({ ...current, accentChosen: true }))
      setVaultError('')
    } catch (error) {
      if (error?.name !== 'AbortError') setVaultError(errorMessage(error, 'Unable to open the selected folder.'))
    }
  }
  const createVault = async () => {
    if (!supportsFileSystemAccess()) {
      setVaultError('Local vault folders require a Chromium-based browser with File System Access support.')
      return
    }
    try {
      const selected = isTauriRuntime()
        ? await (await nativeApis()).open({ directory: true, multiple: false, recursive: true })
        : await window.showDirectoryPicker({ mode: 'readwrite' })
      const selectedPath = Array.isArray(selected) ? selected[0] : selected
      if (!selectedPath) return
      const handle = isTauriRuntime() ? nativeDirectory(selectedPath) : selected
      if (!isTauriRuntime() && !await ensureVaultPermission(handle, true)) throw new Error('Write permission was not granted for this folder.')
      await runVault(async () => {
        await refreshVault(handle)
        await storeVaultHandle(handle)
      })
      setSettings(current => ({ ...current, accentChosen: true }))
      setVaultError('')
    } catch (error) {
      if (error?.name !== 'AbortError') setVaultError(errorMessage(error, 'Unable to select the local vault folder.'))
    }
  }
  const newNote = async (targetFolder = folderFilter) => {
    try {
      await runVault(async () => {
        if (!vault || !vaultHandleRef.current) return
        const folder = targetFolder || ''
        const parentHandle = folder ? folderHandles.current.get(folder) : vaultHandleRef.current
        if (!parentHandle) return setVaultError('The selected folder is no longer available.')
        const title = 'Untitled note'
        let fileName = noteFileName(title)
        let suffix = 2
        while (true) {
          try { await parentHandle.getFileHandle(fileName); fileName = `${noteFileName(title).replace(/\.html$/, '')} ${suffix++}.html` } catch { break }
        }
        const note = { id: `${folder}/${fileName}`, title, fileName, folder, parentHandle, content: '<p></p>', defaultAlign: settings.defaultAlign || 'left', defaultDirection: settings.defaultDirection || 'ltr', updated: 'Saving' }
        const saved = await writeNoteFile(note)
        setNotes(all => [...all, { ...saved, updated: 'Saved' }])
        setSelectedId(saved.id)
      })
    } catch (error) {
      setVaultError(`Could not create the note: ${error.message}`)
    }
  }
  const renameFile = async (id, requestedTitle, automatic = false) => {
    const file = notesRef.current.find(note => note.id === id)
    if (!file) return
    const title = automatic ? requestedTitle : window.prompt('Note name', file.title)
    if (!title?.trim() || noteFileName(title.trim()) === file.fileName) return
    const handle = vaultHandleRef.current
    try {
      await runVault(async () => {
        let current = notesRef.current.find(note => note.id === id)
        if (!current || handle !== vaultHandleRef.current) return
        if (automatic && current.title !== title.trim()) return
        if (current._conflict || current._editing) throw new Error('Resolve the external change or finish editing the equation first.')
        if (current._dirty && !await saveInsideQueue(id, handle)) return
        current = notesRef.current.find(note => note.id === id)
        if (!current || current._dirty || current._conflict) throw new Error('Wait for your edits to finish saving, then rename again.')
        if (automatic && current.title !== title.trim()) return
        if (await readNoteSource(current) !== current._diskSource) {
          await scanCurrentVault(handle)
          throw new Error('The file changed outside the app. Resolve the change before renaming.')
        }
        const version = current._version
        const renamed = await renameNoteFile(current, title.trim())
        if (handle !== vaultHandleRef.current) return
        let dirty = false
        setNotes(all => all.map(note => {
          if (note.id !== id) return note
          dirty = note._version !== version
          return { ...note, ...renamed, ...(dirty ? { content: note.content, title: note.title, defaultAlign: note.defaultAlign, defaultDirection: note.defaultDirection, _version: note._version } : {}), _dirty: dirty, updated: dirty ? 'Saving' : 'Saved' }
        }))
        setSelectedId(currentId => currentId === id ? renamed.id : currentId)
        setOpenTabs(tabs => tabs.map(tab => tab === id ? renamed.id : tab))
        setPinnedIds(pins => Array.isArray(pins) ? pins.map(pin => pin === id ? renamed.id : pin) : pins)
        clearTimeout(draftTimers.current.get(id))
        draftTimers.current.delete(id)
        if (dirty) queueSave(renamed.id)
      })
    } catch (error) {
      setVaultError(`Could not rename “${file.title}”: ${errorMessage(error, 'Rename failed.')}`)
    }
  }
  const renameFolder = async folder => {
    const currentName = folder.split('/').pop()
    const nextName = window.prompt('Folder name', currentName)
    if (!nextName?.trim() || nextName.trim() === currentName) return
    try {
      await runVault(async () => {
        if (notesRef.current.some(note => note._editing && (note.folder === folder || note.folder.startsWith(`${folder}/`)))) {
          throw new Error('Finish editing the equation before renaming its folder.')
        }
        const parentPath = folder.split('/').slice(0, -1).join('/')
        const parent = parentPath ? folderHandles.current.get(parentPath) : vaultHandleRef.current
        const handle = folderHandles.current.get(folder)
        if (!parent || !handle) throw new Error('The selected folder is no longer available.')
        if (handle.kind === 'native-directory') {
          const { join, rename } = await nativeApis()
          await rename(handle.path, await join(parent.path, nextName.trim()))
        } else if (typeof handle.move === 'function') {
          await handle.move(nextName.trim())
        } else {
          throw new Error('Renaming folders is not supported by this browser.')
        }
        const nextFolder = parentPath ? `${parentPath}/${nextName.trim()}` : nextName.trim()
        const nextFilter = folderFilter === folder || folderFilter?.startsWith(`${folder}/`)
          ? `${nextFolder}${folderFilter.slice(folder.length)}`
          : folderFilter
        const handles = new Map()
        const scanned = await scanVault(vaultHandleRef.current, (path, entry) => handles.set(path, entry))
        folderHandles.current = handles
        const byId = new Map(scanned.notes.map(note => [note.id, note]))
        const movedId = id => id.startsWith(`${folder}/`) ? `${nextFolder}${id.slice(folder.length)}` : id
        setNotes(all => reconcileVaultNotes(all.map(note => {
          const id = movedId(note.id)
          if (id === note.id) return note
          const fresh = byId.get(id)
          return { ...note, id, folder: `${nextFolder}${note.folder.slice(folder.length)}`, parentHandle: fresh?.parentHandle || note.parentHandle, fileHandle: fresh?.fileHandle || note.fileHandle }
        }), scanned.notes))
        setFolders(scanned.folders)
        setFolderFilter(nextFilter)
        setSelectedId(current => movedId(current))
        setOpenTabs(tabs => tabs.map(movedId))
        setPinnedIds(pins => Array.isArray(pins) ? pins.map(movedId) : pins)
        for (const [id, timer] of draftTimers.current) {
          const nextId = movedId(id)
          if (nextId !== id) {
            clearTimeout(timer)
            draftTimers.current.delete(id)
            queueSave(nextId)
          }
        }
      })
    } catch (error) {
      setVaultError(`Could not rename folder: ${error.message}`)
    }
  }
  const newFolder = async (targetFolder = folderFilter) => {
    if (!vault || !vaultHandleRef.current) return
    const folder = window.prompt('Folder name')
    if (!folder?.trim()) return
    try {
      await runVault(async () => {
        const parent = targetFolder ? folderHandles.current.get(targetFolder) : vaultHandleRef.current
        if (!parent) throw new Error('The selected folder is no longer available.')
        const handle = await parent.getDirectoryHandle(folder.trim(), { create: true })
        const path = targetFolder ? `${targetFolder}/${folder.trim()}` : folder.trim()
        folderHandles.current.set(path, handle)
        setFolders(all => all.includes(path) ? all : [...all, path].sort())
        setFolderFilter(path)
      })
    } catch (error) { setVaultError(`Could not create folder: ${error.message}`) }
  }
  const deleteFile = async id => {
    const file = notes.find(note => note.id === id)
    if (!file || !window.confirm(`Delete “${file.title}”?`)) return
    try {
      await runVault(async () => {
        await file.parentHandle.removeEntry(file.fileName)
        setNotes(all => all.filter(note => note.id !== id))
        setSelectedId(current => current === id ? notesRef.current[0]?.id || '' : current)
      })
    } catch (error) { setVaultError(`Could not delete “${file.title}”: ${error.message}`) }
  }
  const deleteFolder = async folder => {
    if (!window.confirm(`Delete folder “${folder}” and its notes?`)) return
    try {
      await runVault(async () => {
        const parentPath = folder.split('/').slice(0, -1).join('/')
        const parent = parentPath ? folderHandles.current.get(parentPath) : vaultHandleRef.current
        await parent.removeEntry(folder.split('/').pop(), { recursive: true })
        setFolders(all => all.filter(name => name !== folder && !name.startsWith(`${folder}/`)))
        setNotes(all => all.filter(note => note.folder !== folder && !note.folder.startsWith(`${folder}/`)))
        setFolderFilter(null); setSelectedId(current => notesRef.current.some(note => note.id === current) ? current : notesRef.current[0]?.id || '')
      })
    } catch (error) { setVaultError(`Could not delete folder: ${error.message}`) }
  }
  const deleteVault = async () => {
    if (!window.confirm('Close this vault and forget its local folder? Files on disk will not be deleted.')) return
    if (notesRef.current.some(note => note._dirty || note._editing || note._conflict)) {
      setVaultError('Resolve or save your pending edits before closing the vault.')
      return
    }
    await runVault(async () => {
      if (notesRef.current.some(note => note._dirty || note._editing || note._conflict)) throw new Error('Pending edits must be saved before closing the vault.')
      await clearVaultHandle()
      vaultHandleRef.current = null
      setNotes([]); setFolders([]); setVault(null); setSelectedId(''); setFolderFilter(null)
    }).catch(error => setVaultError(`Could not close the vault: ${errorMessage(error, 'Close failed.')}`))
  }
  const replaceNotes = async ({ query, replacement, scope }) => {
    const ids = scope === 'vault' ? notesRef.current.map(note => note.id) : selected ? [selected.id] : []
    const handle = vaultHandleRef.current
    try {
      const count = await runVault(async () => {
        let total = 0
        for (const id of ids) {
          if (handle !== vaultHandleRef.current) break
          let note = notesRef.current.find(item => item.id === id)
          if (!note) continue
          if (note._conflict || note._editing) throw new Error('Resolve external changes and finish editing equations before replacing text.')
          if (note._dirty && !await saveInsideQueue(id, handle)) throw new Error('Resolve the external change before replacing text.')
          note = notesRef.current.find(item => item.id === id)
          if (!note || note._dirty || note._conflict) throw new Error('Wait for pending edits to finish saving before replacing text.')
          if (await readNoteSource(note) !== note._diskSource) {
            await scanCurrentVault(handle)
            throw new Error('A file changed outside the app. Review it before replacing text.')
          }
          const result = replaceHtmlText(note.content, query, replacement)
          if (!result.count) continue
          if (notesRef.current.find(item => item.id === id)?._version !== note._version) throw new Error('The note changed during replacement. Try again.')
          const saved = await writeNoteFile({ ...note, content: result.html })
          let changedDuringWrite = false
          setNotes(all => all.map(item => {
            if (item.id !== id) return item
            changedDuringWrite = item._version !== note._version
            return changedDuringWrite
              ? { ...item, _diskSource: saved._diskSource, fileHandle: saved.fileHandle, _dirty: true }
              : { ...saved, _dirty: false, updated: 'Saved', _reloadVersion: (item._reloadVersion || 0) + 1 }
          }))
          if (changedDuringWrite) {
            queueSave(id)
            throw new Error('The note was edited during replacement. Its latest draft was preserved.')
          }
          total += result.count
        }
        return total
      })
      setSearchPanel(current => current ? { ...current, replaced: count } : current)
    } catch (error) {
      setVaultError(`Could not replace text: ${error.message}`)
    }
  }
  useEffect(() => {
    const handleShortcut = event => {
      const shortcut = searchShortcut(event)
      if (!shortcut) return
      event.preventDefault()
      setSearchPanel(shortcut)
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [])
  useEffect(() => { if (!vault) vaultHandleRef.current = null }, [vault])
  const revealItem = async target => {
    let path = null
    if (target.type === 'note') path = notes.find(note => note.id === target.id)?.fileHandle?.path
    else if (target.type === 'folder') path = folderHandles.current.get(target.id)?.path
    else path = vaultHandleRef.current?.path || vault?.path
    if (!path) {
      setVaultError('Revealing in the file explorer needs the Mr.Summaries Notes desktop app with a vault opened from disk.')
      return
    }
    try {
      const { revealItemInDir } = await import('@tauri-apps/plugin-opener')
      await revealItemInDir(path)
    } catch (error) {
      setVaultError(`Could not open the location (${path}): ${error?.message || error}`)
    }
  }
  const [exportOpen, setExportOpen] = useState(null)
  useEffect(() => {
    const headingColors = settings.headingColors || { h1: settings.headingColor, h2: settings.headingColor, h3: settings.headingColor, h4: settings.headingColor, h5: settings.headingColor, h6: settings.headingColor }
    document.documentElement.style.setProperty('--accent', settings.accent)
    document.documentElement.style.setProperty('--heading', headingColors.h1)
    Object.entries(headingColors).forEach(([level, color]) => document.documentElement.style.setProperty(`--heading-${level}`, color))
    document.documentElement.style.setProperty('--bold', settings.boldColor)
    document.documentElement.classList.toggle('dark', settings.dark)
  }, [settings])
  useEffect(() => {
    if (!Object.prototype.hasOwnProperty.call(settings, 'accentChosen')) setSettings(current => ({ ...current, accentChosen: true }))
  }, [])
  const noteCountLabel = useMemo(() => `${notes.length} notes`, [notes.length])
  const conflict = notes.find(note => note._conflict)
  if (vaultBusy) return <div className="app-shell theme-dark"><div className="empty-state"><h1>Checking local vault</h1></div></div>
  return <div className={`app-root ${settings.dark ? 'theme-dark' : 'theme-light'}`}>
  <div className={`app-shell density-${settings.density} ${settings.dark ? 'theme-dark' : 'theme-light'}`}>
    {exportOpen && notes.find(n => n.id === exportOpen) && <ExportDialog note={notes.find(n => n.id === exportOpen)} settings={settings} onClose={() => setExportOpen(null)} />}
    <VaultSidebar vault={vault} notes={notes} folders={folders} resetExpansionKey={vaultLoadVersion} selectedId={selectedId} onSelect={setSelectedId} onNewNote={newNote} onNewFolder={newFolder} onOpenVault={chooseVault} onNewVault={createVault} onConvertMarkdown={() => setConvertingMarkdown(true)} folderFilter={folderFilter} setFolderFilter={setFolderFilter} collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} onRenameFile={renameFile} onRenameFolder={renameFolder} onDeleteFile={deleteFile} onDeleteFolder={deleteFolder} onDeleteVault={deleteVault} onReveal={revealItem} onExport={setExportOpen} settings={settings} setSettings={setSettings} onOpenSettings={() => setShowSettings(true)} />
    <div className="workspace"><header className="topbar"><div className="mobile-title"><Menu size={18} /><b>{selected?.title || 'No note selected'}</b></div><div className="topbar-actions" /></header>{vaultError && vault && <div className="vault-error" role="alert">{vaultError}</div>}
      {conflict && <div className="vault-error" role="alert">“{conflict.title}” changed or was removed outside the app. Your unsaved edits are preserved. {conflict.id !== selected?.id && <button className="empty-action" onClick={() => setSelectedId(conflict.id)}>View note</button>} <button className="empty-action" onClick={() => reloadConflict(conflict.id)}>Discard edits and reload</button></div>}
      {vault && tabIds.length > 0 && <TabBar tabs={tabIds.map(id => notes.find(n => n.id === id))} activeId={selected?.id} pinned={Array.isArray(pinnedIds) ? pinnedIds : []} onSelect={setSelectedId} onClose={closeTab} onTogglePin={togglePin} canClose={tabIds.length > 1} onReorder={reorderTabs} onContextMenu={openTabMenu} />}<ContextMenu menu={tabMenu} onClose={() => setTabMenu(null)} />
      <div className="workspace-body" ref={bodyRef}>{selected ? <NoteEditor key={`${selected.id}:${selected._reloadVersion || 0}`} note={selected} settings={settings} setSettings={setSettings} onDraft={html => stageNote(selected.id, { content: html })} onEquationEditing={editing => setNotes(all => all.map(note => note.id === selected.id ? { ...note, _editing: editing, _version: editing ? (note._version || 0) + 1 : note._version } : note))} onSave={updateNote} onMetaChange={updateNoteMeta} onEditorReady={setActiveEditor} searchTarget={searchTarget} onSearchTargetHandled={handleSearchTarget} /> : <div className="empty-state">{vault ? <><h1>{vault.name}</h1><div><button className="empty-action" onClick={newNote}><FilePlus2 size={15} />Create note</button><button className="empty-action" onClick={newFolder}><FolderPlus size={15} />Create folder</button></div></> : <><h1>No vault opened</h1><div><button className="empty-action" onClick={chooseVault}><Folder size={15} />Open vault</button><button className="empty-action" onClick={createVault}><Plus size={15} />Create vault</button></div>{vaultError && <p role="alert">{vaultError}</p>}</>}</div>}</div></div>
    {showSettings && <SettingsPanel settings={settings} setSettings={setSettings} onClose={() => setShowSettings(false)} />}
    {convertingMarkdown && <MarkdownConversionDialog onClose={() => setConvertingMarkdown(false)} />}
    {searchPanel && <SearchPanel notes={notes} selectedId={selectedId} activeEditor={activeEditor} initialScope={searchPanel.initialScope} replaceMode={searchPanel.replaceMode} onClose={() => setSearchPanel(null)} onSelectMatch={(id, match) => {
      if (id !== selected?.id && activeEditor?.noteId === selected?.id && !activeEditor.raw && !activeEditor.editor.isDestroyed) {
        const html = activeEditor.editor.getHTML()
        if (html !== selected.content) updateNote(html)
      }
      setSelectedId(id)
      setSearchTarget({ noteId: id, match })
      setSearchPanel(null)
    }} onSelectNote={id => { setSelectedId(id); setSearchPanel(current => current ? { ...current, initialScope: 'note' } : current) }} onReplace={replaceNotes} />}
    {settings.accentChosen === false && <FirstUsePanel settings={settings} setSettings={setSettings} onOpenVault={chooseVault} onCreateVault={createVault} />}
  </div>
      </div>
}
