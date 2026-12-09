// Каталог вкладень пристрою: що саме лежить лише тут (шлях, розмір, відбиток) і крихітний ескіз кожної картинки.
// Каталог їде звичайною синхронізацією сейфу (файли .bedrock/att/<пристрій>/…; у зашифрованому сейфі — зашифровані так само),
// тож інші пристрої показують ескіз із позначкою «хмарка» замість зламаного посилання, навіть коли цей пристрій вимкнено.
// Самі вкладення в хмару не йдуть — їх за потреби забирають напряму з пристрою (fetcher.ts).
import { createStore, get, set } from 'idb-keyval'
import { BINARY, ATT_DIR, isAtt } from './sync'
import { hashBlob } from './transfer'
import type { Entry, Vault } from './vault'
import { getSelf, deviceName } from './peerKeys'

export type CatItem = { p: string; s: number; h: string; t?: string }
export type Catalog = { v: 1; dev: string; name: string; at: number; items: CatItem[] }
export type RemoteItem = CatItem & { dev: string; devName: string }

const idxStore = createStore('bedrock-att', 'idx')
type IdxRec = { s: number; m: number; h: string; t?: string }
type Idx = Record<string, IdxRec>

const isImage = (p: string) => /.(png|jpe?g|webp|gif)$/i.test(p)
const THUMB = 200 // найбільша сторона ескіза, px
const MAX_THUMBS = 15_000
const SAVE_EVERY = 150
const yieldUi = () => new Promise<void>((ok) => setTimeout(ok, 0))

export const attDir = (dev: string) => `${ATT_DIR}/${dev}`
const walk = (list: Entry[], out: string[] = []) => {
  for (const e of list) e.kind === 'dir' ? walk(e.children ?? [], out) : out.push(e.path)
  return out
}

/** Ескіз картинки: WebP (або JPEG, якщо браузер не вміє WebP) до ~200 px, зазвичай 2–5 КБ. */
async function makeThumb(blob: Blob): Promise<Blob | null> {
  try {
    let bmp: ImageBitmap
    try {
      bmp = await createImageBitmap(blob, { resizeWidth: THUMB, resizeQuality: 'medium' })
    } catch {
      bmp = await createImageBitmap(blob)
    }
    const k = Math.min(1, THUMB / Math.max(bmp.width, bmp.height))
    const w = Math.max(1, Math.round(bmp.width * k))
    const h = Math.max(1, Math.round(bmp.height * k))
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = c.getContext('2d')!
    g.drawImage(bmp, 0, 0, w, h)
    bmp.close()
    const enc = (type: string, q: number) => new Promise<Blob | null>((ok) => c.toBlob(ok, type, q))
    let out = await enc('image/webp', 0.5)
    if (!out || out.type !== 'image/webp') out = await enc('image/jpeg', 0.55)
    return out
  } catch {
    return null
  }
}

export type BuildState = { running: boolean; done: number; total: number }
let build: { stop: boolean; state: BuildState } | null = null
const buildListeners = new Set<(s: BuildState) => void>()
export const onBuild = (f: (s: BuildState) => void) => (buildListeners.add(f), () => void buildListeners.delete(f))
export const buildState = (): BuildState => build?.state ?? { running: false, done: 0, total: 0 }
const emitBuild = () => buildListeners.forEach((f) => f(buildState()))
export const stopCatalog = () => {
  if (build) build.stop = true
}

/**
 * Оновити каталог цього пристрою: вкладення, яких немає в хмарі (synced). Рахуємо відбитки й ескізи потроху, у фоні,
 * не блокуючи інтерфейс; уже пораховане (за розміром і датою зміни) повторно не чіпаємо. Часткові результати
 * записуємо під час роботи, тож каталог починає синхронізуватись, не чекаючи кінця.
 */
export async function buildCatalog(v: Vault, vaultId: number, tree: Entry[], synced: Record<string, string>, onWrote?: () => void): Promise<void> {
  if (build && !build.stop) return
  const me = { stop: false, state: { running: true, done: 0, total: 0 } }
  build = me
  const self = await getSelf()
  const dir = attDir(self.id)
  const key = String(vaultId)
  try {
    const files = walk(tree).filter((p) => BINARY.test(p) && !isAtt(p) && !(p in synced))
    const idx = (await get<Idx>(key, idxStore)) ?? {}
    me.state.total = files.length
    emitBuild()
    const out: CatItem[] = []
    const keep = new Set<string>()
    let wroteJson = ''
    let sinceSave = 0
    let thumbs = 0
    let dirty = false

    const write = async (final: boolean) => {
      const cat: Catalog = { v: 1, dev: self.id, name: deviceName(), at: Date.now(), items: out.slice() }
      const body = JSON.stringify({ ...cat, at: 0 })
      if (body === wroteJson) return
      wroteJson = body
      await v.mkdir(dir).catch(() => {})
      await v.write(`${dir}/catalog.json`, JSON.stringify(cat))
      await set(key, idx, idxStore)
      dirty = false
      if (final || out.length) onWrote?.()
    }

    for (const p of files) {
      if (me.stop) break
      const blob = await v.readBlob(p).catch(() => null)
      if (!blob) continue
      const m = (blob as File).lastModified ?? 0
      let rec = idx[p]
      const thumbOk = async (t?: string) => !t || (await v.exists(`${dir}/${t}`))
      if (!rec || rec.s !== blob.size || rec.m !== m || !(await thumbOk(rec.t))) {
        const h = rec && rec.s === blob.size && rec.m === m ? rec.h : await hashBlob(blob)
        let t: string | undefined
        if (isImage(p) && thumbs < MAX_THUMBS) {
          const name0 = h.slice(0, 16)
          const th = await makeThumb(blob)
          if (th) {
            t = name0 + (th.type === 'image/webp' ? '.webp' : '.jpg')
            await v.writeBlob(`${dir}/${t}`, th)
          }
        }
        rec = idx[p] = { s: blob.size, m, h, t }
        dirty = true
        await yieldUi()
      }
      if (rec.t) (keep.add(rec.t), thumbs++)
      out.push({ p, s: rec.s, h: rec.h, ...(rec.t ? { t: rec.t } : {}) })
      me.state.done++
      if (++sinceSave >= SAVE_EVERY) {
        sinceSave = 0
        emitBuild()
        if (dirty) await write(false)
      }
    }
    if (!me.stop) {
      const live = new Set(files)
      for (const p of Object.keys(idx)) if (!live.has(p)) delete idx[p]
      // каталог не лишається «порожнім навіки»: якщо вкладень не лишилось, а файл був — перезаписуємо порожнім
      if (out.length || (await v.exists(`${dir}/catalog.json`))) await write(true)
      // ескізи, на які каталог уже не посилається, прибираємо (синхронізація видалить їх і в хмарі)
      for (const f of await v.list(dir)) if (!f.dir && f.name !== 'catalog.json' && !keep.has(f.name)) await v.remove(`${dir}/${f.name}`).catch(() => {})
      await set(key, idx, idxStore)
    }
  } finally {
    me.state.running = false
    emitBuild()
    if (build === me) build = null
  }
}

/** Відбиток файлу, який просять: із кешу каталогу, а якщо кешу немає — рахуємо. */
export async function hashFor(vaultId: number, path: string, blob: Blob) {
  const idx = (await get<Idx>(String(vaultId), idxStore)) ?? {}
  const rec = idx[path]
  if (rec && rec.s === blob.size && rec.m === ((blob as File).lastModified ?? 0)) return rec.h
  return hashBlob(blob)
}

// ---------- Каталоги інших пристроїв ----------

let remote = new Map<string, RemoteItem[]>() // шлях → де є
let remoteDevs: { dev: string; name: string; at: number; count: number }[] = []
const remoteListeners = new Set<() => void>()
export const onRemote = (f: () => void) => (remoteListeners.add(f), () => void remoteListeners.delete(f))

/** Прочитати каталоги всіх інших пристроїв (вони приїхали синхронізацією). */
export async function loadRemote(v: Vault): Promise<void> {
  const self = await getSelf()
  const next = new Map<string, RemoteItem[]>()
  const devs: typeof remoteDevs = []
  for (const d of await v.list(ATT_DIR)) {
    if (!d.dir || d.name === self.id) continue
    let cat: Catalog
    try {
      cat = JSON.parse(await v.read(`${ATT_DIR}/${d.name}/catalog.json`))
    } catch {
      continue
    }
    if (cat?.v !== 1 || !Array.isArray(cat.items)) continue
    devs.push({ dev: d.name, name: String(cat.name ?? 'Пристрій'), at: Number(cat.at) || 0, count: cat.items.length })
    for (const it of cat.items) {
      if (typeof it?.p !== 'string' || typeof it.h !== 'string' || typeof it.s !== 'number') continue
      const list = next.get(it.p) ?? []
      list.push({ ...it, dev: d.name, devName: String(cat.name ?? 'Пристрій') })
      next.set(it.p, list)
    }
  }
  remote = next
  remoteDevs = devs
  remoteListeners.forEach((f) => f())
}
export const remoteFor = (path: string) => remote.get(path)
export const remoteAll = () => remote
export const remoteDevices = () => remoteDevs
export const forgetRemote = () => ((remote = new Map()), (remoteDevs = []))

// ---------- Ескіз із позначкою «хмарка» ----------

const ph = new Map<string, { url: string; path: string }>() // ключ → blob-адреса заглушки
export const placeholderPath = (url: string) => [...ph.values()].find((x) => x.url === url)?.path
export function forgetPlaceholders() {
  for (const x of ph.values()) URL.revokeObjectURL(x.url)
  ph.clear()
}
/** Оригінал прийшов: підміняємо заглушку на справжню картинку просто в DOM — без перезапуску редактора. */
export function swapPlaceholder(path: string, real: string | null) {
  for (const [k, x] of ph) {
    if (x.path !== path) continue
    if (real) document.querySelectorAll<HTMLImageElement>('img').forEach((i) => i.src === x.url && (i.src = real))
    URL.revokeObjectURL(x.url)
    ph.delete(k)
  }
}

async function thumbBitmap(v: Vault, it: RemoteItem): Promise<ImageBitmap | null> {
  if (!it.t) return null
  try {
    return await createImageBitmap(await v.readBlob(`${attDir(it.dev)}/${it.t}`))
  } catch {
    return null
  }
}

/**
 * Картинка-заглушка для вкладення, якого на цьому пристрої ще немає: ескіз (збільшений удвічі) і смужка
 * «☁ оригінал на іншому пристрої». Працює скрізь, де показується звичайна картинка.
 */
export async function placeholderUrl(v: Vault, path: string, it: RemoteItem): Promise<string> {
  const key = `${path}\u0000${it.h}`
  const hit = ph.get(key)
  if (hit) return hit.url
  const bmp = await thumbBitmap(v, it)
  const W = bmp ? Math.max(220, bmp.width * 2) : 320
  const H = bmp ? Math.max(120, bmp.height * 2) : 180
  const c = document.createElement('canvas')
  c.width = W
  c.height = H + 34
  const g = c.getContext('2d')!
  g.fillStyle = '#e8e4dc'
  g.fillRect(0, 0, W, c.height)
  if (bmp) {
    g.imageSmoothingQuality = 'high'
    g.drawImage(bmp, 0, 0, W, H)
    bmp.close()
  } else {
    g.fillStyle = '#9a9488'
    g.font = '600 15px system-ui, sans-serif'
    g.textAlign = 'center'
    g.fillText(path.split('/').pop() ?? path, W / 2, H / 2, W - 24)
  }
  // смужка з хмаркою
  g.fillStyle = 'rgba(30,30,34,.82)'
  g.fillRect(0, H, W, 34)
  g.fillStyle = '#fff'
  g.beginPath()
  g.arc(20, H + 18, 6, Math.PI * 0.5, Math.PI * 1.5)
  g.arc(27, H + 13, 6.5, Math.PI, Math.PI * 2)
  g.arc(35, H + 18, 6, Math.PI * 1.5, Math.PI * 0.5)
  g.closePath()
  g.fill()
  g.font = '600 14px system-ui, sans-serif'
  g.textAlign = 'left'
  g.textBaseline = 'middle'
  g.fillText('оригінал на іншому пристрої', 48, H + 18, W - 56)
  const blob = await new Promise<Blob>((ok) => c.toBlob((b) => ok(b!), 'image/webp', 0.85))
  const url = URL.createObjectURL(blob)
  ph.set(key, { url, path })
  return url
}
