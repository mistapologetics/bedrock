// «Вкладення на вимогу»: забираємо з парного пристрою лише потрібні файли (картинки відкритої нотатки — тихо; усе — за кнопкою)
// і віддаємо свої. Кожен файл одразу пишемо в сейф (vault.writeBlob) після перевірки відбитка — у пам'яті лише поточні шматки.
import { useSyncExternalStore } from 'react'
import { BINARY } from './sync'
import { fileUrl, forgetUrl } from './attach'
import { hashFor, loadRemote, onRemote, remoteAll, remoteFor, swapPlaceholder, type RemoteItem } from './catalog'
import { connectPeer, onPeersOnline, peerSnap, setProvider, touchPeer } from './peer'
import { TransferError } from './transfer'
import { dirName, join, type Entry, type Vault } from './vault'

export type FetchCtx = { vault: Vault; cloudId: number }
let ctx: FetchCtx | null = null

const safePath = (p: string) => BINARY.test(p) && !p.startsWith('.') && !p.includes('..') && !p.includes('\\') && !p.split('/').some((s) => s.startsWith('.'))

setProvider(async (req) => {
  const c = ctx
  if (!c || c.cloudId !== req.vault) return { ok: false, m: 'Цей сейф зараз не відкрито на пристрої.' }
  if (!safePath(req.path)) return { ok: false, m: 'Такий файл не віддаю.' }
  const blob = await c.vault.readBlob(req.path).catch(() => null)
  if (!blob) return { ok: false, m: 'Файлу тут немає.' }
  if (blob.size !== req.size || (await hashFor(c.cloudId, req.path, blob)) !== req.hash) return { ok: false, m: 'Файл тут змінився.' }
  return { ok: true, blob }
})

// ---------- Стан для інтерфейсу ----------

export type FetchSnap = {
  running: boolean
  total: number
  done: number
  failed: number
  bytes: number
  bytesTotal: number
  /** байт/с */
  speed: number
  /** чекаємо на пристрій (у мережі немає того, у кого файли) */
  waiting: boolean
  msg: string | null
  /** скільки вкладень лишилося забрати (за каталогами інших пристроїв) */
  missing: number
}
let snap: FetchSnap = { running: false, total: 0, done: 0, failed: 0, bytes: 0, bytesTotal: 0, speed: 0, waiting: false, msg: null, missing: 0 }
const subs = new Set<() => void>()
// Поки йде передача, просимо не гасити екран (на iPhone екран, що погас, зупиняє з'єднання)
type Lock = { release(): Promise<void> }
let wake: Lock | null = null
const holdScreen = (on: boolean) => {
  const wl = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<Lock> } }).wakeLock
  if (!wl) return
  if (on && !wake) void wl.request('screen').then((l) => (wake = l), () => {})
  else if (!on && wake) void wake.release().catch(() => {}), (wake = null)
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && snap.running) (wake = null), holdScreen(true)
})
const emit = (p: Partial<FetchSnap> = {}) => {
  snap = { ...snap, ...p }
  holdScreen(snap.running)
  subs.forEach((f) => f())
}
export const useFetch = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => snap)

const fetched = new Set<(path: string) => void>()
/** Файл щойно з'явився на пристрої (оновити картинки, дерево тощо). */
export const onFetched = (f: (path: string) => void) => (fetched.add(f), () => void fetched.delete(f))

// ---------- Черга ----------

type Job = { path: string; items: RemoteItem[]; tries: number; note: boolean }
const queue: Job[] = []
const parked: Job[] = []
const inFlight = new Set<string>()
let workers = 0
const WORKERS = 4
let samples: { t: number; n: number }[] = []
let stopAll = false
let allKey = ''
const sleep = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms))

const speed = () => {
  const now = Date.now()
  samples = samples.filter((s) => now - s.t < 5000)
  return samples.length ? samples.reduce((a, s) => a + s.n, 0) / Math.max(1, (now - samples[0].t) / 1000) : 0
}

function activeCount() {
  return queue.length + parked.length + inFlight.size
}

function pickSource(job: Job) {
  const online = new Set(peerSnap().online)
  return job.items.find((i) => online.has(i.dev))
}

function finishIfIdle() {
  if (activeCount() > 0) return
  localStorage.removeItem(allKey)
  emit({ running: false, speed: 0, waiting: false, msg: snap.failed ? `Не вдалося забрати: ${snap.failed}` : null })
  // лічильник «лишилось забрати» — за свіжим деревом (файли щойно з'явились)
  if (ctx) void ctx.vault.tree().then(refreshMissing)
}

function park(job: Job) {
  if (!parked.includes(job)) parked.push(job)
  emit({ waiting: true, msg: 'Пристрій із вкладеннями не в мережі — продовжу, щойно з’явиться.' })
}

async function worker() {
  workers++
  try {
    while (!stopAll) {
      const job = queue.shift()
      if (!job) break
      const c = ctx
      if (!c) return park(job)
      if (await c.vault.exists(job.path)) {
        emit({ done: snap.done + 1 })
        continue
      }
      const src = pickSource(job)
      if (!src) {
        park(job)
        continue
      }
      inFlight.add(job.path)
      try {
        const ch = await connectPeer(src.dev)
        touchPeer(src.dev)
        const blob = await ch.get({ vault: c.cloudId, path: job.path, hash: src.h, size: src.s }, (n) => {
          samples.push({ t: Date.now(), n })
          emit({ bytes: snap.bytes + n, speed: speed() })
        })
        // дублікат (поки чекали, файл з'явився іншим шляхом) не затираємо
        if (!(await c.vault.exists(job.path))) await c.vault.writeBlob(job.path, blob)
        forgetUrl(job.path)
        swapPlaceholder(job.path, await fileUrl(c.vault, job.path).catch(() => null))
        fetched.forEach((f) => f(job.path))
        emit({ done: snap.done + 1, waiting: parked.length > 0 })
      } catch (e) {
        const err = e as TransferError
        job.tries++
        if (err.kind === 'cancel') {
          /* зупинено людиною */
        } else if (err.kind === 'closed' || !(err instanceof TransferError)) {
          // обрив або пристрій недосяжний: залишаємо в черзі, повернемось, коли він з'явиться
          if (job.tries > 6) fail(job)
          else {
            samples = []
            queue.push(job)
            await sleep(Math.min(8000, 700 * job.tries))
          }
        } else if (job.tries > 2) fail(job)
        else {
          // пристрій відмовив (файл змінився) або файл пошкоджено в дорозі — інше джерело/повтор
          if (err.kind === 'refused') job.items = job.items.filter((i) => i !== src)
          if (!job.items.length) fail(job)
          else queue.push(job)
        }
      } finally {
        inFlight.delete(job.path)
      }
    }
  } finally {
    workers--
    if (!workers) finishIfIdle()
  }
}

function fail(job: Job) {
  emit({ failed: snap.failed + 1, done: snap.done + 1 })
  void job
}

function pump() {
  while (!stopAll && workers < WORKERS && queue.length) void worker()
}

function enqueue(jobs: Job[], front = false) {
  const known = new Set([...queue, ...parked].map((j) => j.path).concat([...inFlight]))
  const fresh = jobs.filter((j) => !known.has(j.path))
  if (!fresh.length) return 0
  stopAll = false
  if (front) queue.unshift(...fresh)
  else queue.push(...fresh)
  const bytes = fresh.reduce((a, j) => a + j.items[0].s, 0)
  if (!snap.running) emit({ running: true, total: fresh.length, done: 0, failed: 0, bytes: 0, bytesTotal: bytes, speed: 0, msg: null })
  else emit({ total: snap.total + fresh.length, bytesTotal: snap.bytesTotal + bytes })
  pump()
  return fresh.length
}

// відновлення, коли парний пристрій знову онлайн
onPeersOnline(() => {
  if (!parked.length) return
  const back = parked.splice(0).filter((j) => pickSource(j))
  const rest = parked.length
  for (const j of back) queue.push(j)
  if (!rest) emit({ waiting: false, msg: null })
  pump()
  // ті, кого ще нема, лишаємо
})
setInterval(() => {
  if (!parked.length) return
  for (let i = parked.length - 1; i >= 0; i--) if (pickSource(parked[i])) queue.push(...parked.splice(i, 1))
  if (!parked.length) emit({ waiting: false, msg: null })
  pump()
}, 8000)

// ---------- Що відсутнє ----------

/** Вкладення з каталогів інших пристроїв, яких немає тут. */
export async function missingAttachments(v: Vault, tree: Entry[]) {
  const have = new Set<string>()
  const walk = (l: Entry[]) => l.forEach((e) => (e.kind === 'dir' ? walk(e.children ?? []) : have.add(e.path)))
  walk(tree)
  const out: Job[] = []
  for (const [path, items] of remoteAll()) if (!have.has(path) && safePath(path)) out.push({ path, items, tries: 0, note: false })
  void v
  return out
}

export async function setFetchContext(c: FetchCtx | null, tree?: Entry[]) {
  ctx = c
  stopAll = true
  queue.length = 0
  parked.length = 0
  samples = []
  emit({ running: false, total: 0, done: 0, failed: 0, bytes: 0, bytesTotal: 0, speed: 0, waiting: false, msg: null, missing: 0 })
  if (!c) return
  allKey = `bedrock.p2p.all.${c.cloudId}`
  await loadRemote(c.vault)
  if (tree) await refreshMissing(tree)
  // «Забрати всі» не закінчилось, коли закрили програму — продовжуємо
  if (tree && localStorage.getItem(allKey) === '1') void fetchAll(tree)
}

export async function refreshMissing(tree: Entry[]) {
  if (!ctx) return
  emit({ missing: (await missingAttachments(ctx.vault, tree)).length })
}

/** «Забрати всі вкладення»: усе, чого тут немає, з тих пристроїв, що в мережі (решту — щойно з'являться). */
export async function fetchAll(tree: Entry[]) {
  if (!ctx) return 0
  localStorage.setItem(allKey, '1')
  const jobs = await missingAttachments(ctx.vault, tree)
  const n = enqueue(jobs)
  if (!n && !activeCount()) finishIfIdle()
  return n
}

export function stopFetch() {
  stopAll = true
  queue.length = 0
  parked.length = 0
  if (allKey) localStorage.removeItem(allKey)
  emit({ running: false, speed: 0, waiting: false, msg: null })
}

// ---------- Тиха підкачка для відкритої нотатки ----------

let lastNote: { path: string; text: string } | null = null
const tried = new Map<string, number>()

function refsOf(text: string) {
  const refs = new Set<string>()
  for (const m of text.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)/g)) refs.add(m[1])
  for (const m of text.matchAll(/!\[\[([^\]|#]+)/g)) refs.add(m[1].trim())
  for (const m of text.matchAll(/<img[^>]+src=["']([^"']+)/gi)) refs.add(m[1])
  return [...refs].filter((r) => !/^(https?:|data:|blob:|mailto:)/i.test(r))
}

export function candidates(notePath: string | null, ref: string) {
  let p = ref
  try {
    p = decodeURI(ref)
  } catch {
    /* як є */
  }
  p = p.replace(/^\.?\//, '')
  return [p, notePath ? join(dirName(notePath), p) : null].filter((x): x is string => !!x)
}

/** Відкрили нотатку: тихо просимо лише її відсутні вкладення, якщо пристрій онлайн (інакше лишається ескіз). */
export async function fetchForNote(notePath: string, text: string) {
  lastNote = { path: notePath, text }
  const c = ctx
  if (!c || !remoteAll().size) return
  const jobs: Job[] = []
  const seen = new Set<string>()
  for (const ref of refsOf(text)) {
    const cands = candidates(notePath, ref)
    // голе ім'я з ![[…]] — шукаємо серед каталогів за назвою файлу
    if (!ref.includes('/')) for (const k of remoteAll().keys()) if (k.endsWith('/' + ref) || k === ref) cands.push(k)
    for (const p of cands) {
      const items = remoteFor(p)
      if (!items || seen.has(p) || !safePath(p)) continue
      seen.add(p)
      if (await c.vault.exists(p)) continue
      const last = tried.get(p) ?? 0
      if (Date.now() - last < 15_000) continue
      tried.set(p, Date.now())
      jobs.push({ path: p, items, tries: 0, note: true })
    }
  }
  if (jobs.length) enqueue(jobs, true)
}

// відкрита нотатка знову стала актуальною: з'явився онлайн парний пристрій або приїхав свіжий каталог
const again = () => lastNote && void fetchForNote(lastNote.path, lastNote.text)
onPeersOnline(() => (tried.clear(), again()))
onRemote(() => again())
