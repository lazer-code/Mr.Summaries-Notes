export function mediaWidth(width) {
  const value = String(width || '100%')
  return /^\d+(?:\.\d+)?$/.test(value) ? `${value}px` : value
}

export const mediaAlignmentAttribute = {
  default: 'center',
  parseHTML: element => element.getAttribute('data-align') || 'left',
  renderHTML: attrs => ({ 'data-align': attrs.align, class: `media-align-${attrs.align}` })
}

export const imageWidthAttribute = {
  default: null,
  parseHTML: element => element.getAttribute('width') || element.style.width || null,
  renderHTML: attrs => attrs.width ? { width: attrs.width, style: `width: ${mediaWidth(attrs.width)}` } : {}
}

export function imageAspectRatio(width, height) {
  const dimension = value => /^\d+(?:\.\d+)?(?:px)?$/.test(String(value || '')) ? parseFloat(value) : 0
  const w = dimension(width)
  const h = dimension(height)
  return w > 0 && h > 0 ? `${w} / ${h}` : null
}

export function mediaViewWidth(node) {
  return node.type.name === 'image' && !node.attrs.width ? 'fit-content' : mediaWidth(node.attrs.width)
}

export function resizeMediaDimensions(state, event, type) {
  const horizontal = state.direction.includes('e') ? event.clientX - state.startX : state.startX - event.clientX
  const vertical = state.direction.includes('s') ? event.clientY - state.startY : state.startY - event.clientY
  const minimum = type === 'image' ? 8 : 64
  const width = Math.max(minimum, Math.min(1400, state.width + horizontal))
  const height = state.free ? Math.max(minimum, Math.min(1000, state.height + vertical)) : width / state.ratio
  return { width: `${Math.round(width)}px`, height: `${Math.round(height)}px` }
}

export function resetForeignImageSize(image) {
  if (image.hasAttribute('data-align') && [...image.classList].some(name => /^media-align-(left|center|right)$/.test(name))) return
  image.removeAttribute('width')
  image.removeAttribute('height')
  for (const property of ['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height', 'aspect-ratio']) image.style.removeProperty(property)
}

export function normalizePastedImages(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('img').forEach(resetForeignImageSize)
  doc.querySelectorAll('img, video[data-video-src]').forEach(media => {
    if (!media.getAttribute('data-align')) media.setAttribute('data-align', 'center')
  })
  return doc.body.innerHTML
}
