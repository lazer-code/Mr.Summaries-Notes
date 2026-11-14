export function createSerialQueue() {
  let tail = Promise.resolve()
  return task => {
    const result = tail.then(task)
    tail = result.catch(() => {})
    return result
  }
}

export function reconcileVaultNotes(current, scanned) {
  const existing = new Map(current.map(note => [note.id, note]))
  const disk = new Map(scanned.map(note => [note.id, note]))
  const result = []
  for (const old of current) {
    const fresh = disk.get(old.id)
    if (old._dirty || old._editing || old._conflict) {
      result.push(!fresh || fresh._diskSource !== old._diskSource
        ? { ...old, _conflict: { disk: fresh || null } }
        : { ...old, _conflict: null })
    } else if (fresh) {
      result.push(fresh._diskSource === old._diskSource
        ? old
        : { ...fresh, _reloadVersion: (old._reloadVersion || 0) + 1 })
    }
  }
  for (const fresh of scanned) {
    if (!existing.has(fresh.id)) result.push(fresh)
  }
  return result
}

export async function saveTrackedNote({ id, isCurrent, getNotes, setNotes, read, write, refresh }) {
  let note = getNotes().find(item => item.id === id)
  if (!note || !note._dirty || note._conflict || !isCurrent()) return false
  let source
  try { source = await read(note) } catch (error) {
    await refresh()
    if (!getNotes().find(item => item.id === id)?._conflict) throw error
    return false
  }
  if (source !== note._diskSource) {
    await refresh()
    return false
  }
  note = getNotes().find(item => item.id === id)
  if (!note || note._conflict || !isCurrent()) return false
  const version = note._version
  const saved = await write(note)
  if (!isCurrent()) return false
  setNotes(all => all.map(item => {
    if (item.id !== id) return item
    const clean = item._version === version
    return { ...item, fileHandle: saved.fileHandle, _diskSource: saved._diskSource, _dirty: !clean, updated: clean ? 'Saved' : 'Saving' }
  }))
  return true
}
