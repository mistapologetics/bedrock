// Синхронізація сейфу через акаунт МІСТ (mistapologetics.com/api/bedrock/*).
//
// Як це працює:
//  - для кожного файлу пам'ятаємо відбиток (sha256) версії, яку востаннє бачили на сервері (synced);
//  - «забрати»: сервер віддає файли, змінені після мітки lastRev; якщо в нас файл не змінювався — просто
//    записуємо серверну версію; якщо змінювались обидві — наша стає «конфліктною копією» поруч;
//  - «віддати»: усі файли, чий відбиток відрізняється від synced, надсилаємо разом із base=synced;
//    сервер приймає зміну, лише якщо в нього досі та сама версія (інакше — конфлікт, див. вище).
// Так жодна зміна не губиться, навіть якщо пристрій довго був без інтернету.
import { clear, createStore, del, get, set, setMany } from 'idb-keyval'
import { baseName, dirName, freeName, type Entry, type Vault } from './vault'
import { mergeSettings, SETTINGS } from './data'
import type { Codec, VaultKeys } from './crypto'
import { merge3 } from './merge'

export const MIST_URL = ((import.meta.env.VITE_MIST_URL as string | undefined) || 'https://mistapologetics.com').replace(/\/+$/, '')
const TOKEN_KEY = 'bedrock.token'
export const SIGNED_OUT = 'bedrock-signed-out'

export type Account = { name: string; username: string | null; avatar: string | null; usage?: { bytes: number; limit: number } }
export type Role = 'owner' | 'edit' | 'read'
export type CloudVault = { id: number; name: string; files: number; updatedAt: string; role?: Role; members?: number; ownerName?: string; encrypted?: boolean; keys?: VaultKeys }
export type Member = { user: number; name: string; avatar: string | null; role: Role; me: boolean }
export type Link = { vaultId: number; vaultName: string; lastRev: number; synced: Record<string, string>; lastSync?: number; bin?: Record<string, { size: number; hash: string }>; role?: Role; encrypted?: boolean; /** не віддавати в хмару нові картинки й файли — вони лишаються на пристрої */ textOnly?: boolean }
export type Device = { id: number; device: string; lastUsed: string | null; createdAt: string; current: boolean }
type ServerFile = { path: string; content: string | null; hash: string | null; rev: number; deleted: boolean }
type PushResult = { path: string; ok: true; hash: string | null; rev: number } | { path: string; conflict: true; server: ServerFile | null } | { path: string; error: string }

export class SyncError extends Error {
  constructor(
    public kind: 'auth' | 'offline' | 'server',
    message: string,
    public status = 0,
  ) {
    super(message)
  }
}

// ---------- Вхід ----------

export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const loginUrl = () => `${MIST_URL}/bedrock`

/** Після підключення на сайті МІСТ ключ приходить у адресі: …/#connect=bdr_… — забираємо його й прибираємо з адреси. */
export function captureToken() {
  const m = /^#connect=(bdr_[A-Za-z0-9_-]+)$/.exec(location.hash)
  if (!m) return false
  localStorage.setItem(TOKEN_KEY, m[1])
  history.replaceState(null, '', location.pathname + location.search)
  return true
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; keepalive?: boolean } = {}): Promise<T> {
  const token = getToken()
  if (!token) throw new SyncError('auth', 'Увійдіть через МІСТ.')
  let res: Response
  try {
    res = await fetch(MIST_URL + path, {
      method: init.method ?? 'GET',
      headers: { authorization: `Bearer ${token}`, ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      keepalive: init.keepalive,
    })
  } catch {
    throw new SyncError('offline', 'Немає зв’язку з сервером.')
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY)
    window.dispatchEvent(new Event(SIGNED_OUT)) // ключ відкликали (напр., «Від’єднати» з іншого пристрою)
    throw new SyncError('auth', data.error || 'Потрібно увійти знову.')
  }
  if (!res.ok || !data.ok) throw new SyncError('server', data.error || `Помилка сервера (${res.status}).`, res.status)
  return data as T
}

export const fetchAccount = () => api<{ user: Account; usage?: Account['usage'] }>('/api/bedrock/me').then((r) => ({ ...r.user, usage: r.usage }))
export const listVaults = () => api<{ vaults: CloudVault[] }>('/api/bedrock/vaults').then((r) => r.vaults)
export const createVault = (name: string, keys?: VaultKeys) =>
  api<{ vault: CloudVault }>('/api/bedrock/vaults', { method: 'POST', body: keys ? { name, encrypted: true, keys } : { name } }).then((r) => r.vault)

// ---------- Спільні сейфи ----------
export const updateKeys = (id: number, keys: VaultKeys) => api(`/api/bedrock/vaults/${id}`, { method: 'PATCH', body: { keys } })
export const deleteVault = (id: number) => api(`/api/bedrock/vaults/${id}`, { method: 'DELETE' })
export const listMembers = (id: number) => api<{ role: Role; members: Member[]; invites: number }>(`/api/bedrock/vaults/${id}/members`)
export const setMemberRole = (id: number, user: number, role: Role) => api(`/api/bedrock/vaults/${id}/members`, { method: 'PATCH', body: { user, role } })
export const removeMember = (id: number, user: number) => api(`/api/bedrock/vaults/${id}/members?user=${user}`, { method: 'DELETE' })
export const createInvite = (id: number, role: 'edit' | 'read') => api<{ url: string; expiresAt: string }>(`/api/bedrock/vaults/${id}/invite`, { method: 'POST', body: { role } })
export const revokeInvites = (id: number) => api(`/api/bedrock/vaults/${id}/invite`, { method: 'DELETE' })
export const previewInvite = (code: string) => api<{ vault: { id: number; name: string }; owner: string; role: Role; mine: boolean }>(`/api/bedrock/invites?code=${encodeURIComponent(code)}`)
export const acceptInvite = (code: string) => api<{ vault: { id: number; name: string } }>('/api/bedrock/invites', { method: 'POST', body: { code } }).then((r) => r.vault)

const INVITE_KEY = 'bedrock.invite'
/** Посилання-запрошення: …/#invite=КОД — запам'ятовуємо (поки людина входить) і прибираємо з адреси. */
export function captureInvite() {
  const m = /^#invite=([A-Za-z0-9_-]{16,40})$/.exec(location.hash)
  if (m) {
    sessionStorage.setItem(INVITE_KEY, m[1])
    history.replaceState(null, '', location.pathname + location.search)
  }
  return sessionStorage.getItem(INVITE_KEY)
}
export const dropInvite = () => sessionStorage.removeItem(INVITE_KEY)
export const listDevices = () => api<{ devices: Device[] }>('/api/bedrock/devices').then((r) => r.devices)
export const revokeDevice = (id: number) => api(`/api/bedrock/devices?id=${id}`, { method: 'DELETE' })
export async function signOut() {
  await api('/api/bedrock/me', { method: 'DELETE' }).catch(() => {})
  localStorage.removeItem(TOKEN_KEY)
}

// ---------- Зв'язок локального сейфу з хмарним ----------

const links = createStore('bedrock-sync', 'links')
export const getLink = (local: string) => get<Link>(local, links)
export const saveLink = (local: string, link: Link) => set(local, link, links)
export const dropLink = (local: string) => del(local, links)
export const clearLinks = () => clear(links)

// ---------- Синхронізація ----------

// Що синхронізуємо: нотатки, малюнки, фото й PDF-вкладення, а також папки (у протоколі — шлях із «/» у кінці, щоб
// і порожні пласти з'являлися на інших пристроях) і налаштування сейфу. Правила назв ті самі, що на сервері: файл
// із недопустимою назвою просто пропускаємо, щоб він не зупиняв синхронізацію всього іншого.
const SYNCABLE = /\.(md|excalidraw|canvas|txt|png|jpe?g|webp|gif|pdf|webm|ogg|m4a|mp3)$/i
export const BINARY = /\.(png|jpe?g|webp|gif|pdf|webm|ogg|m4a|mp3)$/i
// Каталог вкладень пристрою для передачі між власними пристроями (catalog.ts): .bedrock/att/<пристрій>/catalog.json + ескізи.
export const ATT_DIR = '.bedrock/att'
const ATT_RE = /^\.bedrock\/att\/[a-f0-9]{16,32}\/(?:catalog\.json|[a-f0-9]{8,64}\.(?:webp|jpg))$/
export const isAtt = (p: string) => p.startsWith(ATT_DIR + '/')
async function listAtt(v: Vault) {
  const out: string[] = []
  for (const d of await v.list(ATT_DIR)) {
    if (!d.dir) continue
    for (const f of await v.list(`${ATT_DIR}/${d.name}`)) if (!f.dir && ATT_RE.test(`${ATT_DIR}/${d.name}/${f.name}`)) out.push(`${ATT_DIR}/${d.name}/${f.name}`)
  }
  return out
}
const okPath = (p: string, dir: boolean) =>
  p === SETTINGS ||
  ATT_RE.test(p) ||
  (p.length <= 400 &&
    !p.includes('\\') &&
    !/[\u0000-\u001f\u007f:*?"<>|]/.test(p) &&
    p.split('/').every((s) => s.trim() && s === s.trim() && !s.startsWith('.')) &&
    (dir || SYNCABLE.test(p)))
const flat = (list: Entry[]): string[] => list.flatMap((e) => (e.kind === 'dir' ? [e.path + '/', ...flat(e.children ?? [])] : [e.path]))
const isDirPath = (p: string) => p.endsWith('/')
const enc = new TextEncoder()
export async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(s))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// Двійкові файли їдуть на сервер текстом base64 (відбиток рахується від цього тексту).
export const toBase64 = (b: Blob) =>
  new Promise<string>((ok, bad) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''))
    r.onerror = () => bad(r.error)
    r.readAsDataURL(b)
  })
export const fromBase64 = (s: string) => new Blob([Uint8Array.from(atob(s), (c) => c.charCodeAt(0))])

async function conflictPath(v: Vault, path: string) {
  const ext = /\.[^.]+$/.exec(baseName(path))?.[0] ?? ''
  const stem = baseName(path).slice(0, baseName(path).length - ext.length)
  const d = new Date()
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}-${String(d.getMinutes()).padStart(2, '0')}`
  return freeName(v, dirName(path), `${stem} (конфлікт ${stamp})`, ext)
}

export type SyncReport = { pulled: string[]; pushed: number; conflicts: string[]; merged: string[]; tooBig: string[]; failed: string[] }
/** Сервер не приймає файл більший за 8 МБ (у зашифрованому вигляді, тобто ~6 МБ самого файлу) — і відхиляє через нього весь запит. */
const MAX_CLOUD_FILE = 8 * 1024 * 1024 - 1024
export type SyncHooks = {
  /** Файл зараз буде перезаписано версією з іншого пристрою — можна зберегти стару в історію. */
  beforeOverwrite?(path: string, old: string): Promise<void>
  /** Файл видалили на іншому пристрої — у себе кладемо в кошик, а не стираємо. */
  remove?(path: string): Promise<void>
  /** Зашифрований сейф: як перетворювати текст на шифр і назад. */
  codec?: Codec
  /** Проміжний стан зв'язку (після кожної частини) — зберегти, щоб обрив посеред великої синхронізації не скидав зроблене. */
  checkpoint?(link: Link): Promise<void>
}

// Невеликий запас назад у часі: зміна, записана іншим запитом на мить раніше, не проскочить повз нас.
const OVERLAP_MS = 120_000
/** Скільки вмісту просимо за один запит (сервер теж не віддає більше ~6 МБ). */
const PULL_BYTES = 6 * 1024 * 1024

type Local = { hash: string; content?: string; blob?: Blob; plain?: string; /** файл не читали (відбиток відомий) — прочитаємо, лише якщо знадобиться віддати */ lazy?: string }

// Остання спільна з сервером версія тексту нотатки — щоб зливати зміни з двох пристроїв, а не робити копію
const bases = createStore('bedrock-bases', 'text')
const TEXT = /\.(md|txt)$/i
const bkey = (vault: number, path: string) => `${vault}\u0000${path}`

export async function syncVault(v: Vault, link: Link, hooks: SyncHooks = {}): Promise<SyncReport> {
  const report: SyncReport = { pulled: [], pushed: 0, conflicts: [], merged: [], tooBig: [], failed: [] }
  const newBases = new Map<string, string>()
  const remember = (path: string, plain?: string) => {
    if (plain !== undefined && TEXT.test(path) && plain.length < 1_000_000) newBases.set(path, plain)
  }
  const baseOf = async (path: string) => newBases.get(path) ?? (await get<string>(bkey(link.vaultId, path), bases).catch(() => undefined))
  const bin = (link.bin ??= {})
  // «дріт» — те, що лежить на сервері: для зашифрованого сейфу це шифр, інакше — сам текст
  const E = hooks.codec ? hooks.codec.enc : async (x: string) => x
  const D = hooks.codec ? hooks.codec.dec : async (x: string) => x

  // Що зараз лежить у сейфі
  const local = new Map<string, Local>()
  const EMPTY = await sha256('')
  const paths = flat(await v.tree())
  if (await v.exists(SETTINGS)) paths.push(SETTINGS)
  paths.push(...(await listAtt(v)))
  for (const path of paths) {
    if (isDirPath(path)) {
      if (okPath(path.slice(0, -1), true)) local.set(path, { content: '', hash: EMPTY })
      continue
    }
    if (!okPath(path, false)) continue
    // ескізи каталогу незмінні (назва = відбиток) — відомий файл навіть не відкриваємо
    if (isAtt(path) && BINARY.test(path) && bin[path]) {
      local.set(path, { hash: bin[path].hash, lazy: path })
      continue
    }
    if (BINARY.test(path)) {
      // фото не перечитуємо щоразу: якщо розмір той самий — відбиток із пам'яті
      const blob = await v.readBlob(path).catch(() => null)
      if (!blob) continue
      // Нове вкладення, яке не підемо віддавати (завелике або людина вибрала «лише нотатки»), навіть не кодуємо в base64:
      // для гігабайтного імпорту це різниця між секундами й хвилинами та пам'яттю, що закінчується.
      if (!isAtt(path) && !(path in link.synced) && (link.textOnly || Math.ceil(blob.size / 3) * 4 > MAX_CLOUD_FILE)) {
        if (!link.textOnly && !report.tooBig.includes(path)) report.tooBig.push(path)
        continue
      }
      const known = bin[path]
      if (known && known.size === blob.size) local.set(path, { hash: known.hash, blob })
      else {
        const content = await E(await toBase64(blob))
        const hash = await sha256(content)
        bin[path] = { size: blob.size, hash }
        local.set(path, { hash, content, blob })
      }
      continue
    }
    const plain = await v.read(path).catch(() => null)
    if (plain === null) continue
    const content = await E(plain)
    local.set(path, { content, hash: await sha256(content), plain })
  }
  const contentOf = async (f: Local) => (f.content ??= f.blob ? await E(await toBase64(f.blob)) : f.lazy ? await E(await toBase64(await v.readBlob(f.lazy))) : '')
  const dirGone: string[] = [] // папки, видалені на іншому пристрої: прибираємо в кінці, якщо в них нічого не лишилось

  const writeLocal = async (path: string, content: string) => {
    const mine = local.get(path)
    if (mine && !BINARY.test(path) && path !== SETTINGS) await hooks.beforeOverwrite?.(path, await D(await contentOf(mine))).catch(() => {})
    const hash = await sha256(content)
    const plain = await D(content)
    if (BINARY.test(path)) {
      const blob = fromBase64(plain)
      await v.writeBlob(path, blob)
      bin[path] = { size: blob.size, hash }
    } else {
      if (path === SETTINGS) await v.mkdir(dirName(SETTINGS)).catch(() => {})
      await v.write(path, plain)
    }
    local.set(path, { content, hash, plain: BINARY.test(path) ? undefined : plain })
    remember(path, plain)
  }
  // Зберегти нашу версію як конфліктну копію (вона піде на сервер як новий файл)
  const keepAsConflict = async (path: string) => {
    const mine = local.get(path)
    if (!mine) return
    const copy = await conflictPath(v, path)
    await writeLocal(copy, await contentOf(mine))
    report.conflicts.push(copy)
  }
  // Змінено і тут, і там: налаштування зливаємо, а для решти лишаємо обидві версії
  const bothChanged = async (path: string, server: ServerFile) => {
    if (isAtt(path)) {
      // каталог пристрою веде лише сам пристрій-власник; якщо збіглося — приймаємо серверну версію (власник перебудує свою)
      await writeLocal(path, server.content ?? '')
      link.synced[path] = server.hash!
      return
    }
    if (path === SETTINGS) {
      await writeLocal(path, await E(mergeSettings(await D(await contentOf(local.get(path)!)), await D(server.content ?? ''))))
      link.synced[path] = server.hash!
      report.pulled.push(path)
      return
    }
    const theirs = await D(server.content ?? '')
    const base = TEXT.test(path) ? await baseOf(path) : undefined
    if (base !== undefined) {
      const merged = merge3(base, await D(await contentOf(local.get(path)!)), theirs)
      if (merged !== null) {
        // правили різні місця — зливаємо; злитий текст піде на сервер поверх його версії
        await writeLocal(path, await E(merged))
        remember(path, theirs)
        link.synced[path] = server.hash!
        report.pulled.push(path)
        report.merged.push(path)
        return
      }
    }
    await keepAsConflict(path)
    await writeLocal(path, server.content ?? '')
    link.synced[path] = server.hash!
    report.pulled.push(path)
  }
  const removeLocal = async (path: string) => {
    if (hooks.remove && path !== SETTINGS && !isAtt(path)) await hooks.remove(path)
    else await v.remove(path)
    local.delete(path)
    delete bin[path]
  }

  // Файл, який не вдалося записати, не можна «перескочити»: мітку lastRev тримаємо перед ним, щоб наступного разу взяти знову
  let failedRev = Infinity
  const safeLink = (): Link => ({ ...link, lastRev: Math.min(link.lastRev, failedRev - 1) })
  const checkpoint = async () => {
    if (!hooks.checkpoint) return
    if (newBases.size) await setMany([...newBases].map(([p, t]) => [bkey(link.vaultId, p), t]), bases).catch(() => {})
    await hooks.checkpoint(structuredClone(safeLink())).catch(() => {})
  }

  // 1. Забрати нове з сервера
  let since = Math.max(0, link.lastRev - OVERLAP_MS)
  for (;;) {
    // Спершу лише список змін (шлях, відбиток, мітка), а вміст — тільки того, чого в нас ще немає.
    // Інакше кожна синхронізація тягла б назад власні щойно відправлені файли (запас OVERLAP_MS — 2 хвилини).
    const res = await api<{ files: (ServerFile & { size?: number })[]; more: boolean; meta?: boolean }>(`/api/bedrock/sync?vault=${link.vaultId}&since=${since}&meta=1`)
    const full = new Map<string, ServerFile>()
    if (res.meta) {
      const queue = res.files.filter((f) => !f.deleted && !isDirPath(f.path) && f.hash !== link.synced[f.path] && local.get(f.path)?.hash !== f.hash)
      const size = new Map(queue.map((f) => [f.path, f.size ?? 0]))
      let rest = queue.map((f) => f.path)
      while (rest.length) {
        const batch: string[] = []
        let bytes = 0
        for (const path of rest) {
          if (batch.length && (batch.length >= 200 || bytes + size.get(path)! > PULL_BYTES)) break
          batch.push(path)
          bytes += size.get(path)!
        }
        const got = await api<{ files: ServerFile[] }>('/api/bedrock/sync/files', { method: 'POST', body: { vault: link.vaultId, paths: batch } })
        for (const f of got.files) full.set(f.path, f)
        // сервер віддає файли в порядку запиту й може зупинитися раніше (обмеження розміру); те, що до останнього
        // відданого так і не прийшло, на сервері вже не існує — не просимо його вдруге
        const lastIdx = Math.max(-1, ...got.files.map((f) => batch.indexOf(f.path)))
        rest = rest.slice(lastIdx >= 0 ? lastIdx + 1 : batch.length)
      }
    }
    const one = async (m: ServerFile) => {
      // мітку беремо зі списку змін: якщо файл тим часом змінився ще раз, нова версія прийде наступного разу
      const f: ServerFile = full.has(m.path) ? { ...full.get(m.path)!, rev: m.rev } : m
      link.lastRev = Math.max(link.lastRev, f.rev)
      const synced = link.synced[f.path]
      const mine = local.get(f.path)
      if (isDirPath(f.path)) {
        if (f.deleted) {
          if (mine && synced) dirGone.push(f.path)
          else delete link.synced[f.path]
        } else {
          // нова для нас папка — створюємо; а якщо ми її вже знали й тут видалили — не повертаємо (видалення піде на сервер)
          if (!mine && !synced) {
            await v.mkdir(f.path.slice(0, -1))
            local.set(f.path, { content: '', hash: EMPTY })
            report.pulled.push(f.path)
          }
          if (mine || !synced) link.synced[f.path] = f.hash!
        }
        return
      }
      if (f.deleted) {
        if (!mine) delete link.synced[f.path]
        else if (synced && mine.hash === synced) {
          // ми файл не міняли — прибираємо й у себе (у кошик)
          await removeLocal(f.path)
          delete link.synced[f.path]
          report.pulled.push(f.path)
        } else delete link.synced[f.path] // ми його змінили або створили — лишаємо, він піде на сервер як новий
        return
      }
      if (f.hash === synced) return
      if (mine?.hash === f.hash) {
        link.synced[f.path] = f.hash!
        remember(f.path, mine.plain)
        return
      }
      // вміст мав прийти окремим запитом; якщо його немає — не затираємо файл порожнім, а спробуємо наступного разу
      if (typeof f.content !== 'string') throw new Error('сервер не віддав вміст файлу')
      if (!mine || mine.hash === synced) {
        await writeLocal(f.path, f.content ?? '')
        link.synced[f.path] = f.hash!
        report.pulled.push(f.path)
        return
      }
      await bothChanged(f.path, f)
    }
    for (const f of res.files) {
      // один «поганий» файл не має зупиняти решту — запам'ятовуємо й рухаємось далі
      await one(f).catch((e: unknown) => {
        failedRev = Math.min(failedRev, f.rev)
        report.failed.push(`${f.path}: ${(e as Error).message}`)
      })
    }
    await checkpoint()
    if (!res.more || !res.files.length) break
    since = res.files[res.files.length - 1].rev
  }
  // спершу найглибші; папку прибираємо лише порожньою — нові файли в ній не загубляться
  for (const dir of dirGone.sort((a, b) => b.length - a.length)) {
    delete link.synced[dir]
    if ([...local.keys()].some((k) => k !== dir && k.startsWith(dir))) continue
    await v.remove(dir.slice(0, -1)).catch(() => {})
    local.delete(dir)
    report.pulled.push(dir)
  }

  // 2. Віддати свої зміни (другий прохід — для конфліктних копій, що з'явилися в першому).
  //    У спільному сейфі «лише читання» нічого не віддаємо.
  for (let pass = 0; pass < (link.role === 'read' ? 0 : 2); pass++) {
    const changes: { path: string; content: string | null; base: string | null }[] = []
    for (const [path, f] of local) {
      if (f.hash === link.synced[path]) continue
      // розмір base64 відомий наперед — великий файл не перекодовуємо щоразу лише для того, щоб дізнатися, що він завеликий
      if (f.blob && !f.content && Math.ceil(f.blob.size / 3) * 4 > MAX_CLOUD_FILE) {
        if (!report.tooBig.includes(path)) report.tooBig.push(path)
        continue
      }
      const content = await contentOf(f)
      // завеликий файл лишаємо лише на цьому пристрої, але решту синхронізуємо — інакше один великий PDF блокував би все
      if (content.length > MAX_CLOUD_FILE) {
        if (!report.tooBig.includes(path)) report.tooBig.push(path)
        continue
      }
      changes.push({ path, content, base: link.synced[path] ?? null })
    }
    for (const path of Object.keys(link.synced)) if (!local.has(path)) changes.push({ path, content: null, base: link.synced[path] })
    if (!changes.length) break

    // частинами: до ~4 МБ і 200 файлів за запит
    const batches: (typeof changes)[] = [[]]
    let size = 0
    for (const c of changes) {
      const n = c.content?.length ?? 0
      if (batches[batches.length - 1].length && (size + n > 4_000_000 || batches[batches.length - 1].length >= 200)) batches.push([]), (size = 0)
      batches[batches.length - 1].push(c)
      size += n
    }

    let newFiles = false
    for (const batch of batches) {
      const send = (changes: typeof batch) => api<{ results: PushResult[] }>('/api/bedrock/sync', { method: 'POST', body: { vault: link.vaultId, changes } })
      let res: { results: PushResult[] }
      try {
        res = await send(batch)
      } catch (e) {
        // сервер відхилив усю пачку через один файл (завеликий, недопустима назва…) — шлемо по одному, щоб решта дійшла
        if (!(e instanceof SyncError) || e.kind !== 'server' || batch.length < 2) throw e
        res = { results: [] }
        for (const c of batch) {
          try {
            res.results.push(...(await send([c])).results)
          } catch (e2) {
            if (!(e2 instanceof SyncError) || e2.kind !== 'server') throw e2
            report.failed.push(`${c.path}: ${e2.message}`)
          }
        }
      }
      for (const r of res.results) {
        if ('error' in r) {
          report.failed.push(`${r.path}: ${r.error}`)
          continue
        }
        if ('ok' in r) {
          if (r.hash) (link.synced[r.path] = r.hash), remember(r.path, local.get(r.path)?.plain)
          else delete link.synced[r.path]
          report.pushed++
          continue
        }
        const s = r.server
        const mine = local.get(r.path)
        if (isDirPath(r.path)) {
          // папку створили на обох пристроях або видалили там — просто погоджуємось із сервером
          if (s && !s.deleted) link.synced[r.path] = s.hash!
          else if (mine) (delete link.synced[r.path]), (newFiles = true)
          else delete link.synced[r.path]
          continue
        }
        if (!s || s.deleted) {
          // на сервері файлу вже немає: наша версія піде як новий файл наступним проходом
          delete link.synced[r.path]
          if (mine) newFiles = true
          continue
        }
        if (!mine) {
          // ми видалили, а хтось змінив — повертаємо змінену версію
          await writeLocal(r.path, s.content ?? '')
          link.synced[r.path] = s.hash!
          report.pulled.push(r.path)
        } else {
          await bothChanged(r.path, s)
          newFiles = true
        }
      }
      await checkpoint()
    }
    if (!newFiles) break
  }

  for (const p of Object.keys(bin)) if (!local.has(p)) delete bin[p]
  if (newBases.size) await setMany([...newBases].map(([p, t]) => [bkey(link.vaultId, p), t]), bases).catch(() => {})
  link.lastRev = safeLink().lastRev
  link.lastSync = Date.now()
  return report
}
