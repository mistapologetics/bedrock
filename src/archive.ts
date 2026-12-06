// Читання архівів без завантаження всього в пам'ять.
// .zip — читаємо лише центральний каталог (кінець файлу) і розпаковуємо тільки потрібні записи зрізами File.slice
//        нативним DecompressionStream, тож гігабайтний архів не «з'їдає» ні пам'ять, ні головний потік.
// .rar — у веб-воркері через WASM (node-unrar-js), теж лише потрібні файли; сам воркер вантажиться, коли знадобиться.
import { inflateSync } from 'fflate'

export type Item = {
  /** шлях усередині архіву (завжди зі «/», без початкового «/» і «./») */
  path: string
  /** розмір після розпакування */
  size: number
  /** false — зашифровано або незвичний спосіб стиснення: прочитати не вийде */
  readable: boolean
}

export interface Archive {
  readonly kind: 'zip' | 'rar'
  readonly items: Item[]
  /** Підготувати файли до читання. Для .rar — розпакувати їх у воркері (по одному, не блокуючи сторінку); для .zip нічого не робить. */
  prepare(paths: string[], onEach?: (done: number, total: number) => void): Promise<void>
  get(path: string): Promise<Blob>
  close(): void
}

/** Найбільший .rar, який ще можна прочитати: його доводиться цілком тримати в пам'яті воркера. */
export const RAR_MAX = 1.5 * 1024 ** 3
const CD_MAX = 256 * 1024 ** 2

// ---------- Загальне ----------

/** Привести шлях із архіву до звичного вигляду; null — небезпечний шлях («..»). */
export function normPath(raw: string): string | null {
  const segs = raw.replace(/\\/g, '/').split('/').filter((s) => s && s !== '.')
  if (segs.includes('..')) return null
  return segs.join('/')
}

const aborted = () => new DOMException('Скасовано', 'AbortError')

/** Який це архів: за перших байтах, а не за назвою (назву можна переіменувати). */
export async function sniff(file: Blob, name = ''): Promise<'zip' | 'rar' | null> {
  const h = new Uint8Array(await file.slice(0, 8).arrayBuffer())
  if (h[0] === 0x50 && h[1] === 0x4b && (h[2] === 3 || h[2] === 5)) return 'zip'
  if (h[0] === 0x52 && h[1] === 0x61 && h[2] === 0x72 && h[3] === 0x21 && h[4] === 0x1a && h[5] === 0x07) return 'rar'
  // саморозпакувні архіви починаються з програми — тоді довіряємося розширенню
  if (/\.zip$/i.test(name)) return 'zip'
  if (/\.rar$/i.test(name)) return 'rar'
  return null
}

export async function openArchive(file: Blob, name = ''): Promise<Archive | null> {
  const kind = await sniff(file, name)
  if (kind === 'zip') return openZip(file)
  if (kind === 'rar') return openRar(file)
  return null
}

// ---------- ZIP ----------

const SIG_CD = 0x02014b50
const SIG_LOCAL = 0x04034b50
const SIG_EOCD = 0x06054b50
const SIG_Z64_LOC = 0x07064b50
const SIG_Z64_EOCD = 0x06064b50

type ZEntry = { off: number; csize: number; usize: number; method: number }

const view = async (b: Blob, from: number, to: number) => new DataView(await b.slice(Math.max(0, from), to).arrayBuffer())
const UTF8_STRICT = new TextDecoder('utf-8', { fatal: true })
const UTF8 = new TextDecoder('utf-8')
const OEM = new TextDecoder('ibm866') // старі програми пишуть назви в DOS-кодуванні; для кирилиці це 866

function zipName(bytes: Uint8Array, utf8Flag: boolean) {
  if (utf8Flag) return UTF8.decode(bytes)
  try {
    return UTF8_STRICT.decode(bytes)
  } catch {
    return OEM.decode(bytes)
  }
}

async function inflateBlob(raw: Blob, size: number): Promise<Blob> {
  if (typeof DecompressionStream === 'function') {
    try {
      let n = 0
      const guard = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, c) {
          n += chunk.length
          if (n > size + 64) throw new Error('Розпаковано більше, ніж записано в архіві — він пошкоджений')
          c.enqueue(chunk)
        },
      })
      const out = raw.stream().pipeThrough(new DecompressionStream('deflate-raw')).pipeThrough(guard)
      return await new Response(out).blob()
    } catch {
      /* 'deflate-raw' не підтримується або дані пошкоджені — пробуємо запасний шлях */
    }
  }
  if (size > 64 * 1024 ** 2) throw new Error('Цей браузер не вміє розпаковувати такі великі файли — оновіть його')
  return new Blob([inflateSync(new Uint8Array(await raw.arrayBuffer()), { out: new Uint8Array(size) }) as BlobPart])
}

async function openZip(file: Blob): Promise<Archive> {
  const total = file.size
  // кінець архіву: «End of central directory» стоїть в останніх 22 байтах + коментар до 64 КБ
  const tailLen = Math.min(total, 22 + 20 + 65535)
  const tail = await view(file, total - tailLen, total)
  let e = tailLen - 22
  while (e >= 0 && tail.getUint32(e, true) !== SIG_EOCD) e--
  if (e < 0) throw new Error('Не вдалося прочитати .zip: немає кінця архіву — файл пошкоджений або це не .zip')
  const eocdPos = total - tailLen + e
  let count = tail.getUint16(e + 10, true)
  let cdSize = tail.getUint32(e + 12, true)
  let cdOff = tail.getUint32(e + 16, true)
  if ((count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) && e >= 20 && tail.getUint32(e - 20, true) === SIG_Z64_LOC) {
    // zip64: розміри не вміщаються в 32 біти (архіви понад 4 ГБ або понад 65 535 файлів)
    const at = Number(tail.getBigUint64(e - 20 + 8, true))
    const z = await view(file, at, at + 56)
    if (z.getUint32(0, true) === SIG_Z64_EOCD) {
      count = Number(z.getBigUint64(32, true))
      cdSize = Number(z.getBigUint64(40, true))
      cdOff = Number(z.getBigUint64(48, true))
    }
  }
  if (cdSize > CD_MAX) throw new Error('Перелік файлів в архіві задовгий — схоже, архів пошкоджений')
  // якщо перед архівом приклеєно щось своє (саморозпакувні), усі зсуви зміщені
  let shift = 0
  const first = await view(file, cdOff, cdOff + 4)
  if (first.byteLength < 4 || first.getUint32(0, true) !== SIG_CD) shift = eocdPos - cdSize - cdOff
  const cd = await view(file, cdOff + shift, cdOff + shift + cdSize)
  const bytes = new Uint8Array(cd.buffer)

  const entries = new Map<string, ZEntry>()
  const items: Item[] = []
  let p = 0
  for (let i = 0; i < count && p + 46 <= cd.byteLength; i++) {
    if (cd.getUint32(p, true) !== SIG_CD) break
    const flags = cd.getUint16(p + 8, true)
    const method = cd.getUint16(p + 10, true)
    let csize = cd.getUint32(p + 20, true)
    let usize = cd.getUint32(p + 24, true)
    const nlen = cd.getUint16(p + 28, true)
    const elen = cd.getUint16(p + 30, true)
    const clen = cd.getUint16(p + 32, true)
    let off = cd.getUint32(p + 42, true)
    let name = zipName(bytes.subarray(p + 46, p + 46 + nlen), (flags & 0x800) !== 0)
    for (let x = p + 46 + nlen, end = x + elen; x + 4 <= end; ) {
      const id = cd.getUint16(x, true)
      const len = cd.getUint16(x + 2, true)
      const d = x + 4
      if (id === 0x0001) {
        let q = d // zip64: у розширенні лежать лише ті числа, що не влізли в 32 біти — у порядку: розмір, стиснений, зсув
        if (usize === 0xffffffff) (usize = Number(cd.getBigUint64(q, true))), (q += 8)
        if (csize === 0xffffffff) (csize = Number(cd.getBigUint64(q, true))), (q += 8)
        if (off === 0xffffffff) off = Number(cd.getBigUint64(q, true))
      } else if (id === 0x7075 && len > 5 && cd.getUint8(d) === 1) {
        name = UTF8.decode(bytes.subarray(d + 5, d + len)) // «Info-ZIP Unicode Path»
      }
      x = d + len
    }
    p += 46 + nlen + elen + clen
    if (name.endsWith('/') || name.endsWith('\\')) continue // папка
    const path = normPath(name)
    if (!path) continue
    const readable = (flags & 0x41) === 0 && (method === 0 || method === 8)
    entries.set(path, { off: off + shift, csize, usize, method })
    items.push({ path, size: usize, readable })
  }

  return {
    kind: 'zip',
    items,
    async prepare() {},
    async get(path) {
      const z = entries.get(path)
      if (!z) throw new Error('Немає в архіві: ' + path)
      const h = await view(file, z.off, z.off + 30)
      if (h.byteLength < 30 || h.getUint32(0, true) !== SIG_LOCAL) throw new Error('Пошкоджений запис в архіві: ' + path)
      const start = z.off + 30 + h.getUint16(26, true) + h.getUint16(28, true)
      const raw = file.slice(start, start + z.csize)
      return z.method === 0 ? raw : inflateBlob(raw, z.usize)
    },
    close() {},
  }
}

// ---------- RAR ----------

type RarListed = { ev: 'listed'; items: { path: string; size: number; readable: boolean }[] }
type RarFile = { ev: 'file'; path: string; data: ArrayBuffer }

async function openRar(file: Blob): Promise<Archive> {
  if (file.size > RAR_MAX) {
    throw new Error(`.rar завеликий (${Math.round(file.size / 1024 ** 2)} МБ): його доводиться цілком читати в пам'ять. Для великих архівів збережіть .zip.`)
  }
  const worker = new Worker(new URL('./rar.worker.ts', import.meta.url), { type: 'module' })
  // воркер відповідає на кожне звернення рівно одним повідомленням
  let cancel: ((e: Error) => void) | null = null
  const ask = <T>(msg: unknown) =>
    new Promise<T>((ok, bad) => {
      const done = () => (worker.removeEventListener('message', onMsg), worker.removeEventListener('error', onErr), (cancel = null))
      const onMsg = (e: MessageEvent) => {
        done()
        if (e.data?.ev === 'error') bad(new Error(e.data.message))
        else ok(e.data as T)
      }
      const onErr = (e: ErrorEvent) => (done(), bad(new Error(e.message || 'Не вдалося запустити розпаковку .rar')))
      cancel = (x) => (done(), bad(x))
      worker.addEventListener('message', onMsg)
      worker.addEventListener('error', onErr)
      worker.postMessage(msg)
    })
  let listed: RarListed
  try {
    listed = await ask<RarListed>({ cmd: 'open', file })
  } catch (e) {
    worker.terminate()
    throw e
  }
  const items: Item[] = []
  for (const it of listed.items) {
    const path = normPath(it.path)
    if (path) items.push({ path, size: it.size, readable: it.readable })
  }
  const got = new Map<string, Blob>()
  const raw = new Map(listed.items.map((it) => [normPath(it.path) ?? '', it.path]))
  let closed = false

  return {
    kind: 'rar',
    items,
    async prepare(paths, onEach) {
      const names = paths.map((p) => raw.get(p)).filter((n): n is string => !!n)
      if (!names.length) return
      await ask({ cmd: 'extract', names })
      for (let n = 0; n < names.length; n++) {
        if (closed) throw aborted()
        const r = await ask<RarFile | { ev: 'done' }>({ cmd: 'pull' })
        if (r.ev !== 'file') break
        got.set(normPath(r.path) ?? r.path, new Blob([r.data]))
        onEach?.(got.size, names.length)
      }
    },
    async get(path) {
      const b = got.get(path)
      if (!b) throw new Error('Файл не розпакувався: ' + path)
      return b
    },
    close() {
      closed = true
      worker.terminate()
      cancel?.(aborted() as unknown as Error)
    },
  }
}
