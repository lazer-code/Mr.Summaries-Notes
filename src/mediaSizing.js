export function mediaWidth(width) {
  const value = String(width || '100%')
  return /^\d+(?:\.\d+)?$/.test(value) ? `${value}px` : value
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
