// Синхронізація сейфу через акаунт МІСТ (mistapologetics.com/api/bedrock/*).
//
// Як це працює:
//  - для кожного файлу пам'ятаємо відбиток (sha256) версії, яку востаннє бачили на сервері (synced);
//  - «забрати»: сервер віддає файли, змінені після мітки lastRev; якщо в нас файл не змінювався — просто
//    записуємо серверну версію; якщо змінювались обидві — наша стає «конфліктною копією» поруч;
//  - «віддати»: усі файли, чий відбиток відрізняється від synced, надсилаємо разом із base=synced;
//    сервер приймає зміну, лише якщо в нього досі та сама версія (інакше — конфлікт, див. вище).
// Так жодна зміна не губиться, навіть якщо пристрій довго був без інтернету.
import { clear, createStore, del, get, set } from 'idb-keyval'
import { baseName, dirName, freeName, type Entry, type Vault } from './vault'

export const MIST_URL = ((import.meta.env.VITE_MIST_URL as string | undefined) || 'https://mistapologetics.com').replace(/\/+$/, '')
const TOKEN_KEY = 'bedrock.token'

export type Account = { name: string; username: string | null; avatar: string | null; usage?: { bytes: number; limit: number } }
export type CloudVault = { id: number; name: string; files: number; updatedAt: string }
export type Link = { vaultId: number; vaultName: string; lastRev: number; synced: Record<string, string>; lastSync?: number }
type ServerFile = { path: string; content: string | null; hash: string | null; rev: number; deleted: boolean }
type PushResult = { path: string; ok: true; hash: string | null; rev: number } | { path: string; conflict: true; server: ServerFile | null }

export class SyncError extends Error {
  constructor(
    public kind: 'auth' | 'offline' | 'server',
    message: string,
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

async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = getToken()
  if (!token) throw new SyncError('auth', 'Увійдіть через МІСТ.')
  let res: Response
  try {
    res = await fetch(MIST_URL + path, {
      method: init.method ?? 'GET',
      headers: { authorization: `Bearer ${token}`, ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    })
  } catch {
    throw new SyncError('offline', 'Немає зв’язку з сервером.')
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY)
    throw new SyncError('auth', data.error || 'Потрібно увійти знову.')
  }
  if (!res.ok || !data.ok) throw new SyncError('server', data.error || `Помилка сервера (${res.status}).`)
  return data as T
}

export const fetchAccount = () => api<{ user: Account; usage?: Account['usage'] }>('/api/bedrock/me').then((r) => ({ ...r.user, usage: r.usage }))
export const listVaults = () => api<{ vaults: CloudVault[] }>('/api/bedrock/vaults').then((r) => r.vaults)
export const createVault = (name: string) => api<{ vault: CloudVault }>('/api/bedrock/vaults', { method: 'POST', body: { name } }).then((r) => r.vault)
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

// Що синхронізуємо: нотатки й малюнки, а також папки (у протоколі — шлях із «/» у кінці, щоб і порожні пласти
// з'являлися на інших пристроях). Правила назв ті самі, що на сервері: файл із недопустимою назвою просто
// пропускаємо, щоб він не зупиняв синхронізацію всього іншого.
const SYNCABLE = /\.(md|excalidraw|canvas|txt)$/i
const okPath = (p: string, dir: boolean) =>
  p.length <= 400 &&
  !p.includes('\\') &&
  !/[\u0000-\u001f\u007f:*?"<>|]/.test(p) &&
  p.split('/').every((s) => s.trim() && s === s.trim() && !s.startsWith('.')) &&
  (dir || SYNCABLE.test(p))
const flat = (list: Entry[]): string[] => list.flatMap((e) => (e.kind === 'dir' ? [e.path + '/', ...flat(e.children ?? [])] : [e.path]))
const isDirPath = (p: string) => p.endsWith('/')
const enc = new TextEncoder()
export async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(s))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function conflictPath(v: Vault, path: string) {
  const ext = /\.[^.]+$/.exec(baseName(path))?.[0] ?? ''
  const stem = baseName(path).slice(0, baseName(path).length - ext.length)
  const d = new Date()
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}-${String(d.getMinutes()).padStart(2, '0')}`
  return freeName(v, dirName(path), `${stem} (конфлікт ${stamp})`, ext)
}

export type SyncReport = { pulled: string[]; pushed: number; conflicts: string[] }

// Невеликий запас назад у часі: зміна, записана іншим запитом на мить раніше, не проскочить повз нас.
const OVERLAP_MS = 120_000

export async function syncVault(v: Vault, link: Link): Promise<SyncReport> {
  const report: SyncReport = { pulled: [], pushed: 0, conflicts: [] }

  // Що зараз лежить у сейфі
  const local = new Map<string, { content: string; hash: string }>()
  const EMPTY = await sha256('')
  for (const path of flat(await v.tree())) {
    if (isDirPath(path)) {
      if (okPath(path.slice(0, -1), true)) local.set(path, { content: '', hash: EMPTY })
      continue
    }
    if (!okPath(path, false)) continue
    const content = await v.read(path).catch(() => null)
    if (content !== null) local.set(path, { content, hash: await sha256(content) })
  }
  const dirGone: string[] = [] // папки, видалені на іншому пристрої: прибираємо в кінці, якщо в них нічого не лишилось

  const writeLocal = async (path: string, content: string) => {
    await v.write(path, content)
    local.set(path, { content, hash: await sha256(content) })
  }
  // Зберегти нашу версію як конфліктну копію (вона піде на сервер як новий файл)
  const keepAsConflict = async (path: string) => {
    const mine = local.get(path)
    if (!mine) return
    const copy = await conflictPath(v, path)
    await writeLocal(copy, mine.content)
    report.conflicts.push(copy)
  }

  // 1. Забрати нове з сервера
  let since = Math.max(0, link.lastRev - OVERLAP_MS)
  for (;;) {
    const res = await api<{ files: ServerFile[]; more: boolean }>(`/api/bedrock/sync?vault=${link.vaultId}&since=${since}`)
    for (const f of res.files) {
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
        continue
      }
      if (f.deleted) {
        if (!mine) delete link.synced[f.path]
        else if (synced && mine.hash === synced) {
          // ми файл не міняли — видаляємо й у себе
          await v.remove(f.path)
          local.delete(f.path)
          delete link.synced[f.path]
          report.pulled.push(f.path)
        } else delete link.synced[f.path] // ми його змінили або створили — лишаємо, він піде на сервер як новий
        continue
      }
      if (f.hash === synced) continue
      if (mine?.hash === f.hash) {
        link.synced[f.path] = f.hash!
        continue
      }
      if (!mine || mine.hash === synced) {
        await writeLocal(f.path, f.content ?? '')
        link.synced[f.path] = f.hash!
        report.pulled.push(f.path)
        continue
      }
      // змінено і тут, і там
      await keepAsConflict(f.path)
      await writeLocal(f.path, f.content ?? '')
      link.synced[f.path] = f.hash!
      report.pulled.push(f.path)
    }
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

  // 2. Віддати свої зміни (другий прохід — для конфліктних копій, що з'явилися в першому)
  for (let pass = 0; pass < 2; pass++) {
    const changes: { path: string; content: string | null; base: string | null }[] = []
    for (const [path, f] of local) if (f.hash !== link.synced[path]) changes.push({ path, content: f.content, base: link.synced[path] ?? null })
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
      const res = await api<{ results: PushResult[] }>('/api/bedrock/sync', { method: 'POST', body: { vault: link.vaultId, changes: batch } })
      for (const r of res.results) {
        if ('ok' in r) {
          if (r.hash) link.synced[r.path] = r.hash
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
        } else {
          await keepAsConflict(r.path)
          await writeLocal(r.path, s.content ?? '')
          newFiles = true
        }
        link.synced[r.path] = s.hash!
        report.pulled.push(r.path)
      }
    }
    if (!newFiles) break
  }

  link.lastSync = Date.now()
  return report
}

