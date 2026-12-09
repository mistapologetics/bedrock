// Сховище нотаток ("сейф"): справжня папка на диску (File System Access API)
// або сховище браузера (IndexedDB), якщо папку відкрити не можна.
import { createStore, del, entries, get, set } from 'idb-keyval'

export type Entry = { path: string; name: string; kind: 'file' | 'dir'; children?: Entry[] }

export interface Vault {
  name: string
  kind: 'fs' | 'idb'
  tree(): Promise<Entry[]>
  read(path: string): Promise<string>
  write(path: string, data: string): Promise<void>
  /** Двійкові файли (фото, вкладення). */
  readBlob(path: string): Promise<Blob>
  writeBlob(path: string, data: Blob): Promise<void>
  mkdir(path: string): Promise<void>
  remove(path: string): Promise<void>
  move(from: string, to: string): Promise<void>
  exists(path: string): Promise<boolean>
  /** Вміст однієї папки (разом зі службовими прихованими): імена й чи це папка. Немає папки — порожньо. */
  list(path: string): Promise<{ name: string; dir: boolean }[]>
  /** Усе, що є в сейфі, разом зі службовими папками (.bedrock: налаштування, кошик, історія) — для перенесення. */
  listAll(): Promise<{ path: string; dir: boolean }[]>
}

/** Що не переносимо між сховищами: чужі службові папки й залежності. */
export const skipOnMove = (path: string) => path.split('/').some((s) => s === '.git' || s === '.obsidian' || s === '.trash' || s === 'node_modules' || s === '__MACOSX')

const collator = new Intl.Collator('uk', { numeric: true, sensitivity: 'base' })
export function sortEntries(list: Entry[]) {
  list.sort((a, b) => (a.kind === b.kind ? collator.compare(a.name, b.name) : a.kind === 'dir' ? -1 : 1))
  for (const e of list) if (e.children) sortEntries(e.children)
  return list
}

const split = (p: string) => p.split('/').filter(Boolean)
export const baseName = (p: string) => split(p).pop() ?? ''
export const dirName = (p: string) => split(p).slice(0, -1).join('/')
export const join = (...parts: string[]) => parts.filter(Boolean).join('/')
export const isHidden = (name: string) => name.startsWith('.') || name === 'node_modules'

// ---------- Справжня папка на диску ----------

type DirHandle = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle>
  queryPermission(o: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState>
}

export class FsVault implements Vault {
  kind = 'fs' as const
  constructor(public root: DirHandle) {}
  get name() {
    return this.root.name
  }

  private async dir(path: string, create = false): Promise<DirHandle> {
    let h = this.root
    for (const part of split(path)) h = (await h.getDirectoryHandle(part, { create })) as DirHandle
    return h
  }

  async tree() {
    const walk = async (h: DirHandle, prefix: string): Promise<Entry[]> => {
      const out: Entry[] = []
      for await (const child of h.values()) {
        if (isHidden(child.name)) continue
        const path = join(prefix, child.name)
        if (child.kind === 'directory') out.push({ path, name: child.name, kind: 'dir', children: await walk(child as DirHandle, path) })
        else out.push({ path, name: child.name, kind: 'file' })
      }
      return out
    }
    return sortEntries(await walk(this.root, ''))
  }

  async listAll() {
    const out: { path: string; dir: boolean }[] = []
    const walk = async (h: DirHandle, prefix: string) => {
      for await (const child of h.values()) {
        const path = join(prefix, child.name)
        if (skipOnMove(path)) continue
        if (child.kind === 'directory') (out.push({ path, dir: true }), await walk(child as DirHandle, path))
        else out.push({ path, dir: false })
      }
    }
    await walk(this.root, '')
    return out
  }

  async read(path: string) {
    const d = await this.dir(dirName(path))
    const f = await d.getFileHandle(baseName(path))
    return (await f.getFile()).text()
  }

  async readBlob(path: string): Promise<Blob> {
    const d = await this.dir(dirName(path))
    return (await d.getFileHandle(baseName(path))).getFile()
  }

  async writeBlob(path: string, data: Blob) {
    const d = await this.dir(dirName(path), true)
    const f = await d.getFileHandle(baseName(path), { create: true })
    const w = await f.createWritable()
    await w.write(data)
    await w.close()
  }

  async write(path: string, data: string) {
    const d = await this.dir(dirName(path), true)
    const f = await d.getFileHandle(baseName(path), { create: true })
    const w = await f.createWritable()
    await w.write(data)
    await w.close()
  }

  async mkdir(path: string) {
    await this.dir(path, true)
  }

  async remove(path: string) {
    const d = await this.dir(dirName(path))
    await d.removeEntry(baseName(path), { recursive: true })
  }

  async list(path: string) {
    const out: { name: string; dir: boolean }[] = []
    try {
      for await (const c of (await this.dir(path)).values()) out.push({ name: c.name, dir: c.kind === 'directory' })
    } catch {
      /* немає папки */
    }
    return out
  }

  async exists(path: string) {
    try {
      const d = await this.dir(dirName(path))
      const name = baseName(path)
      for await (const c of (d as DirHandle).values()) if (c.name === name) return true
    } catch {
      /* немає батьківської папки */
    }
    return false
  }

  async move(from: string, to: string) {
    const copy = async (src: string, dst: string) => {
      const parent = await this.dir(dirName(src))
      let isDir = false
      try {
        await parent.getDirectoryHandle(baseName(src))
        isDir = true
      } catch {
        /* це файл */
      }
      if (!isDir) return this.writeBlob(dst, await this.readBlob(src))
      await this.mkdir(dst)
      for await (const c of (await this.dir(src)).values()) await copy(join(src, c.name), join(dst, c.name))
    }
    await copy(from, to)
    await this.remove(from)
  }
}

// ---------- Сховище браузера ----------

type Rec = { kind: 'file' | 'dir'; data?: string; blob?: Blob }

export const DEFAULT_IDB = 'Бедрок (у браузері)'

/** Сейф у сховищі браузера. Перший — «Бедрок (у браузері)», інші (напр. для спільного сейфу) мають свій id. */
export class IdbVault implements Vault {
  kind = 'idb' as const
  private store
  constructor(
    public name = DEFAULT_IDB,
    public id = '',
  ) {
    this.store = createStore(id ? `bedrock-vault-${id}` : 'bedrock-vault', 'files')
  }

  async tree() {
    const all = (await entries<string, Rec>(this.store)) as [string, Rec][]
    const root: Entry[] = []
    const dirs = new Map<string, Entry>()
    const ensureDir = (path: string): Entry[] => {
      if (!path) return root
      let d = dirs.get(path)
      if (!d) {
        d = { path, name: baseName(path), kind: 'dir', children: [] }
        dirs.set(path, d)
        ensureDir(dirName(path)).push(d)
      }
      return d.children!
    }
    for (const [path, rec] of all) {
      if (path.split('/').some(isHidden)) continue
      if (rec.kind === 'dir') ensureDir(path)
      else ensureDir(dirName(path)).push({ path, name: baseName(path), kind: 'file' })
    }
    return sortEntries(root)
  }

  async read(path: string) {
    const rec = await get<Rec>(path, this.store)
    if (!rec || rec.kind !== 'file') throw new Error('Файл не знайдено: ' + path)
    return rec.blob ? rec.blob.text() : (rec.data ?? '')
  }

  async listAll() {
    const all = (await entries<string, Rec>(this.store)) as [string, Rec][]
    return all.filter(([path]) => !skipOnMove(path)).map(([path, rec]) => ({ path, dir: rec.kind === 'dir' }))
  }

  async readBlob(path: string) {
    const rec = await get<Rec>(path, this.store)
    if (!rec || rec.kind !== 'file') throw new Error('Файл не знайдено: ' + path)
    return rec.blob ?? new Blob([rec.data ?? ''])
  }

  async writeBlob(path: string, blob: Blob) {
    await set(path, { kind: 'file', blob } satisfies Rec, this.store)
  }

  async write(path: string, data: string) {
    await set(path, { kind: 'file', data } satisfies Rec, this.store)
  }

  async mkdir(path: string) {
    await set(path, { kind: 'dir' } satisfies Rec, this.store)
  }

  private async under(path: string) {
    const keys = ((await entries<string, Rec>(this.store)) as [string, Rec][]).map(([k]) => k)
    return keys.filter((k) => k === path || k.startsWith(path + '/'))
  }

  async remove(path: string) {
    for (const k of await this.under(path)) await del(k, this.store)
  }

  async exists(path: string) {
    return (await get(path, this.store)) !== undefined
  }

  async list(path: string) {
    const prefix = path ? path + '/' : ''
    const seen = new Map<string, boolean>()
    for (const [k, r] of (await entries<string, Rec>(this.store)) as [string, Rec][]) {
      if (!k.startsWith(prefix) || k === path) continue
      const rest = k.slice(prefix.length)
      const i = rest.indexOf('/')
      const name = i < 0 ? rest : rest.slice(0, i)
      seen.set(name, (seen.get(name) ?? false) || i >= 0 || r.kind === 'dir')
    }
    return [...seen].map(([name, dir]) => ({ name, dir }))
  }

  async move(from: string, to: string) {
    for (const k of await this.under(from)) {
      const rec = await get<Rec>(k, this.store)
      await set(to + k.slice(from.length), rec, this.store)
      await del(k, this.store)
    }
  }
}

// ---------- Запам'ятати останній сейф ----------

const meta = createStore('bedrock-meta', 'meta')
export type LastVault = { kind: 'fs'; handle: DirHandle } | { kind: 'idb'; id?: string; name?: string }
export const rememberVault = (v: Vault) =>
  set('last', v.kind === 'fs' ? { kind: 'fs', handle: (v as FsVault).root } : { kind: 'idb', id: (v as IdbVault).id, name: v.name }, meta)
export const forgetVault = () => del('last', meta)
export async function lastVault(): Promise<LastVault | undefined> {
  return get('last', meta)
}
export const openIdb = (l: { id?: string; name?: string }) => new IdbVault(l.name || DEFAULT_IDB, l.id || '')

// Додаткові сейфи в браузері (на телефоні папку не відкрити — а сейфів може бути кілька, напр. спільний)
export type IdbInfo = { id: string; name: string }
export const listIdbVaults = async () => (await get<IdbInfo[]>('idb-vaults', meta)) ?? []
export async function newIdbVault(name: string) {
  const list = await listIdbVaults()
  const taken = new Set([DEFAULT_IDB, ...list.map((x) => x.name)])
  const base = name.trim() || 'Новий сейф'
  let unique = base
  for (let i = 2; taken.has(unique); i++) unique = `${base} ${i}`
  const info = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: unique }
  await set('idb-vaults', [...list, info], meta)
  return new IdbVault(info.name, info.id)
}

export const canOpenFolders = () => 'showDirectoryPicker' in window

export async function pickFolder(): Promise<FsVault> {
  const handle = await (window as unknown as { showDirectoryPicker(o: object): Promise<DirHandle> }).showDirectoryPicker({ mode: 'readwrite', id: 'bedrock' })
  return new FsVault(handle)
}

export async function reopenFolder(handle: DirHandle): Promise<FsVault | null> {
  let perm = await handle.queryPermission({ mode: 'readwrite' })
  if (perm !== 'granted') perm = await handle.requestPermission({ mode: 'readwrite' })
  return perm === 'granted' ? new FsVault(handle) : null
}

// Знайти вільну назву: «Нова нотатка.md», «Нова нотатка 2.md»…
export async function freeName(v: Vault, dir: string, stem: string, ext: string) {
  for (let i = 1; ; i++) {
    const path = join(dir, (i === 1 ? stem : `${stem} ${i}`) + ext)
    if (!(await v.exists(path))) return path
  }
}
