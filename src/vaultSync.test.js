import test from 'node:test'
import assert from 'node:assert/strict'
import { createSerialQueue, reconcileVaultNotes, saveTrackedNote } from './vaultSync.js'

const note = (id, source, extra = {}) => ({ id, _diskSource: source, content: source, ...extra })

test('refresh reloads clean changes but preserves a dirty draft and reports the disk version', () => {
  const clean = note('a', 'old')
  const dirty = note('b', 'old', { _dirty: true, content: 'draft' })
  const [updated, conflict] = reconcileVaultNotes([clean, dirty], [note('a', 'new'), note('b', 'external')])
  assert.equal(updated.content, 'new')
  assert.equal(updated._reloadVersion, 1)
  assert.equal(conflict.content, 'draft')
  assert.equal(conflict._conflict.disk.content, 'external')
})

test('refresh preserves deleted dirty files and updates creates and clean deletions', () => {
  const result = reconcileVaultNotes([note('a', 'old'), note('b', 'old', { _dirty: true, content: 'draft' })], [note('c', 'new')])
  assert.deepEqual(result.map(item => item.id), ['b', 'c'])
  assert.equal(result[0].content, 'draft')
  assert.equal(result[0]._conflict.disk, null)
})

test('a pending equation edit blocks automatic reload even before its content is applied', () => {
  const [result] = reconcileVaultNotes([note('a', 'base', { _editing: true })], [note('a', 'external')])
  assert.equal(result.content, 'base')
  assert.equal(result._conflict.disk.content, 'external')
})

test('external rename keeps a dirty old note and shows the new file', () => {
  const result = reconcileVaultNotes([note('old', 'base', { _dirty: true, content: 'draft' })], [note('new', 'base')])
  assert.deepEqual(result.map(item => item.id), ['old', 'new'])
  assert.equal(result[0].content, 'draft')
  assert.equal(result[0]._conflict.disk, null)
})

test('identical snapshots, including app writes, do not reload or conflict', () => {
  const saved = note('a', 'written', { _reloadVersion: 2 })
  const draft = note('b', 'written', { _dirty: true, content: 'next edit' })
  const [unchanged, stillDirty] = reconcileVaultNotes([saved, draft], [note('a', 'written'), note('b', 'written')])
  assert.equal(unchanged, saved)
  assert.equal(stillDirty.content, 'next edit')
  assert.equal(stillDirty._conflict, null)
})

test('serial queue waits for writes before scanning and continues after errors', async () => {
  const run = createSerialQueue()
  const events = []
  let release
  const pending = new Promise(resolve => { release = resolve })
  const first = run(async () => { events.push('write start'); await pending; events.push('write end') })
  const second = run(() => events.push('scan'))
  await Promise.resolve()
  assert.deepEqual(events, ['write start'])
  release()
  await Promise.all([first, second])
  assert.deepEqual(events, ['write start', 'write end', 'scan'])
  await assert.rejects(run(() => { throw new Error('failed') }), /failed/)
  assert.equal(await run(() => 'recovered'), 'recovered')
})

test('save detects an external change before writing and keeps the local draft', async () => {
  let notes = [note('a', 'base', { _dirty: true, _version: 1, content: 'draft' })]
  let writes = 0
  const saved = await saveTrackedNote({
    id: 'a', isCurrent: () => true, getNotes: () => notes,
    setNotes: update => { notes = update(notes) },
    read: async () => 'external',
    write: async () => { writes++; return {} },
    refresh: async () => { notes = reconcileVaultNotes(notes, [note('a', 'external')]) }
  })
  assert.equal(saved, false)
  assert.equal(writes, 0)
  assert.equal(notes[0].content, 'draft')
  assert.equal(notes[0]._conflict.disk.content, 'external')
})

test('an edit during a save remains dirty and is not replaced by the completed write', async () => {
  let notes = [note('a', 'base', { _dirty: true, _version: 1, content: 'first' })]
  let release
  const writing = new Promise(resolve => { release = resolve })
  let started
  const writeStarted = new Promise(resolve => { started = resolve })
  const save = saveTrackedNote({
    id: 'a', isCurrent: () => true, getNotes: () => notes,
    setNotes: update => { notes = update(notes) },
    read: async () => 'base',
    write: async value => { started(); await writing; return { _diskSource: value.content } },
    refresh: async () => {}
  })
  await writeStarted
  notes = [{ ...notes[0], content: 'second', _version: 2 }]
  release()
  await save
  assert.equal(notes[0].content, 'second')
  assert.equal(notes[0]._diskSource, 'first')
  assert.equal(notes[0]._dirty, true)
  assert.equal(reconcileVaultNotes(notes, [note('a', 'first')])[0]._conflict, null)
})

test('a watcher scan queued during an app write sees the completed write and preserves newer edits', async () => {
  const run = createSerialQueue()
  let notes = [note('a', 'base', { _dirty: true, _version: 1, content: 'first' })]
  let disk = 'base'
  let release
  let started
  const pending = new Promise(resolve => { release = resolve })
  const began = new Promise(resolve => { started = resolve })
  const saving = run(() => saveTrackedNote({
    id: 'a', isCurrent: () => true, getNotes: () => notes,
    setNotes: update => { notes = update(notes) },
    read: async () => disk,
    write: async value => { started(); await pending; disk = value.content; return { _diskSource: disk } },
    refresh: async () => { notes = reconcileVaultNotes(notes, [note('a', disk)]) }
  }))
  await began
  notes = [{ ...notes[0], content: 'second', _version: 2 }]
  const scan = run(() => { notes = reconcileVaultNotes(notes, [note('a', disk)]) })
  release()
  await Promise.all([saving, scan])
  assert.equal(notes[0].content, 'second')
  assert.equal(notes[0]._diskSource, 'first')
  assert.equal(notes[0]._dirty, true)
  assert.equal(notes[0]._conflict, null)
})

test('deletion during a pending save preserves the draft instead of recreating the file', async () => {
  let notes = [note('a', 'base', { _dirty: true, _version: 1, content: 'draft' })]
  let writes = 0
  await saveTrackedNote({
    id: 'a', isCurrent: () => true, getNotes: () => notes,
    setNotes: update => { notes = update(notes) },
    read: async () => { throw new Error('not found') },
    write: async () => { writes++; return {} },
    refresh: async () => { notes = reconcileVaultNotes(notes, []) }
  })
  assert.equal(writes, 0)
  assert.equal(notes[0].content, 'draft')
  assert.equal(notes[0]._conflict.disk, null)
})
