// Передача файлів між двома пристроями по каналу WebRTC (RTCDataChannel). Обидва кінці рівноправні: кожен і просить, і віддає.
//
// Кадри:
//  - текст (JSON): { t:'get', id, vault, path, hash, size } — попросити файл; { t:'meta', id, size } — починаю віддавати;
//    { t:'end', id } — файл віддано; { t:'err', id, m } — не можу; { t:'cancel', id }; { t:'ping' } / { t:'pong' };
//  - двійковий: 4 байти номера запиту + шматок файлу (64 КБ).
// Файл віддається шматками з бекпресером (bufferedAmount), а отримувач перевіряє відбиток, щойно файл дійшов.
// Відбиток «bh1»: sha256 від підряд записаних sha256 сегментів по 4 МБ — його можна рахувати на льоту, не тримаючи в пам'яті весь файл.

const SEG = 4 * 1024 * 1024
export const CHUNK = 64 * 1024
const HIGH = 4 * 1024 * 1024 // вище цього — чекаємо, поки канал випорожниться
const LOW = 1024 * 1024

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')

/** Відбиток файлу «шматок за шматком» — однаковий, хоч би як вхідні дані нарізано. */
export class SegHasher {
  private buf = new Uint8Array(SEG)
  private fill = 0
  private digests: Uint8Array[] = []
  total = 0

  async push(chunk: Uint8Array) {
    this.total += chunk.byteLength
    let off = 0
    while (off < chunk.byteLength) {
      const n = Math.min(SEG - this.fill, chunk.byteLength - off)
      this.buf.set(chunk.subarray(off, off + n), this.fill)
      this.fill += n
      off += n
      if (this.fill === SEG) await this.seg()
    }
  }

  private async seg() {
    this.digests.push(new Uint8Array(await crypto.subtle.digest('SHA-256', this.buf.subarray(0, this.fill))))
    this.fill = 0
  }

  async done() {
    if (this.fill) await this.seg()
    const all = new Uint8Array(this.digests.length * 32)
    this.digests.forEach((d, i) => all.set(d, i * 32))
    return hex(await crypto.subtle.digest('SHA-256', all))
  }
}

/** Відбиток файлу, прочитаного з диска сегментами (пам'ять — не більше одного сегмента). */
export async function hashBlob(blob: Blob) {
  const h = new SegHasher()
  for (let off = 0; off < blob.size; off += SEG) await h.push(new Uint8Array(await blob.slice(off, off + SEG).arrayBuffer()))
  return h.done()
}

export type GetReq = { vault: number; path: string; hash: string; size: number }
/** Хто віддає: повертає файл або причину відмови. */
export type Provider = (req: GetReq) => Promise<{ ok: true; blob: Blob } | { ok: false; m: string }>

type Pending = {
  size: number
  got: number
  chunks: Uint8Array[]
  hasher: SegHasher
  hash: string
  chain: Promise<void>
  onProgress?(n: number): void
  ok(b: Blob): void
  bad(e: Error): void
  started: boolean
}

export class TransferError extends Error {
  constructor(
    message: string,
    public kind: 'closed' | 'refused' | 'hash' | 'cancel',
  ) {
    super(message)
  }
}

/** Один відкритий канал. */
export class Channel {
  private pending = new Map<number, Pending>()
  private seq = 1
  private serveChain: Promise<void> = Promise.resolve()
  private serving = new Set<number>()
  private cancelled = new Set<number>()
  private lastRx = Date.now()
  private timer = 0
  closed = false
  /** Скільки байтів файлів отримано цим каналом (для швидкості). */
  rx = 0
  onClose?: () => void

  constructor(
    readonly dc: RTCDataChannel,
    private provide: Provider,
  ) {
    dc.binaryType = 'arraybuffer'
    dc.bufferedAmountLowThreshold = LOW
    dc.onmessage = (e) => this.onMessage(e.data)
    dc.onclose = () => this.close()
    dc.onerror = () => this.close()
    // ping/pong: мобільні браузери іноді «засинають» без жодного сигналу про обрив
    this.timer = window.setInterval(() => {
      if (this.closed) return
      if (Date.now() - this.lastRx > 25_000) return this.close()
      this.send({ t: 'ping' })
    }, 8000)
  }

  get open() {
    return !this.closed && this.dc.readyState === 'open'
  }

  private send(o: object) {
    if (this.dc.readyState === 'open') this.dc.send(JSON.stringify(o))
  }

  close() {
    if (this.closed) return
    this.closed = true
    clearInterval(this.timer)
    try {
      this.dc.close()
    } catch {
      /* вже закрито */
    }
    for (const p of this.pending.values()) p.bad(new TransferError('Зв’язок із пристроєм перервано.', 'closed'))
    this.pending.clear()
    this.onClose?.()
  }

  /** Попросити файл. Повертає вже перевірений (за відбитком) вміст. */
  get(req: GetReq, onProgress?: (n: number) => void, signal?: AbortSignal): Promise<Blob> {
    return new Promise((ok, bad) => {
      if (!this.open) return bad(new TransferError('Зв’язок із пристроєм перервано.', 'closed'))
      const id = this.seq++
      const abort = () => {
        this.send({ t: 'cancel', id })
        if (this.pending.delete(id)) bad(new TransferError('Скасовано.', 'cancel'))
      }
      if (signal?.aborted) return bad(new TransferError('Скасовано.', 'cancel'))
      signal?.addEventListener('abort', abort, { once: true })
      const done = <T,>(f: (x: T) => void) => (x: T) => (signal?.removeEventListener('abort', abort), f(x))
      this.pending.set(id, { size: req.size, got: 0, chunks: [], hasher: new SegHasher(), hash: req.hash, chain: Promise.resolve(), onProgress, ok: done(ok), bad: done(bad), started: false })
      this.send({ t: 'get', id, ...req })
    })
  }

  private onMessage(data: unknown) {
    this.lastRx = Date.now()
    if (typeof data === 'string') {
      let m: { t: string; id?: number; size?: number; m?: string } & Partial<GetReq>
      try {
        m = JSON.parse(data)
      } catch {
        return
      }
      if (m.t === 'ping') return this.send({ t: 'pong' })
      if (m.t === 'pong') return
      if (m.t === 'get' && typeof m.id === 'number') return this.enqueue(m as { id: number } & GetReq)
      if (m.t === 'cancel' && typeof m.id === 'number') return void this.cancelled.add(m.id)
      const p = typeof m.id === 'number' ? this.pending.get(m.id) : undefined
      if (!p) return
      if (m.t === 'meta') {
        p.started = true
        // размір у відповіді — істина, але має збігатися з тим, що просили (інакше це вже інший файл)
        if (m.size !== p.size) return this.fail(m.id!, new TransferError('Розмір файлу не збігається.', 'refused'))
      } else if (m.t === 'err') this.fail(m.id!, new TransferError(m.m || 'Пристрій не зміг віддати файл.', 'refused'))
      else if (m.t === 'end') {
        p.chain = p.chain.then(async () => {
          if (!this.pending.has(m.id!)) return
          this.pending.delete(m.id!)
          if (p.got !== p.size) return p.bad(new TransferError('Файл дійшов не повністю.', 'hash'))
          if ((await p.hasher.done()) !== p.hash) return p.bad(new TransferError('Файл пошкоджено під час передачі.', 'hash'))
          p.ok(new Blob(p.chunks as BlobPart[]))
        })
      }
      return
    }
    if (data instanceof ArrayBuffer && data.byteLength > 4) {
      const id = new DataView(data).getUint32(0)
      const p = this.pending.get(id)
      if (!p) return
      const chunk = new Uint8Array(data, 4)
      p.got += chunk.byteLength
      this.rx += chunk.byteLength
      if (p.got > p.size) return this.fail(id, new TransferError('Файл більший, ніж очікували.', 'hash'))
      p.chunks.push(chunk)
      p.onProgress?.(chunk.byteLength)
      p.chain = p.chain.then(() => p.hasher.push(chunk))
    }
  }

  private fail(id: number, e: Error) {
    const p = this.pending.get(id)
    if (!p) return
    this.pending.delete(id)
    p.bad(e)
  }

  // ---- віддаємо ----

  private enqueue(req: { id: number } & GetReq) {
    if (this.serving.size > 64) return this.send({ t: 'err', id: req.id, m: 'Забагато запитів.' })
    this.serving.add(req.id)
    this.serveChain = this.serveChain.then(() => this.serve(req)).catch(() => {})
  }

  private async serve(req: { id: number } & GetReq) {
    const { id } = req
    try {
      if (this.cancelled.delete(id) || !this.open) return
      const r = await this.provide(req)
      if (!r.ok) return this.send({ t: 'err', id, m: r.m })
      this.send({ t: 'meta', id, size: r.blob.size })
      const head = new Uint8Array(4)
      new DataView(head.buffer).setUint32(0, id)
      const READ = 1024 * 1024
      for (let off = 0; off < r.blob.size; off += READ) {
        const big = new Uint8Array(await r.blob.slice(off, off + READ).arrayBuffer())
        for (let i = 0; i < big.byteLength; i += CHUNK) {
          if (this.cancelled.has(id)) return
          if (!this.open) return
          const part = big.subarray(i, i + CHUNK)
          const frame = new Uint8Array(4 + part.byteLength)
          frame.set(head)
          frame.set(part, 4)
          await this.drain()
          if (!this.open) return
          this.dc.send(frame)
        }
      }
      this.send({ t: 'end', id })
    } catch {
      this.send({ t: 'err', id, m: 'Не вдалося прочитати файл.' })
    } finally {
      this.serving.delete(id)
      this.cancelled.delete(id)
    }
  }

  /** Бекпресер: не накопичуємо в черзі каналу більше кількох МБ. */
  private drain() {
    if (this.dc.bufferedAmount <= HIGH) return Promise.resolve()
    return new Promise<void>((ok) => {
      const fin = () => (this.dc.removeEventListener('bufferedamountlow', fin), this.dc.removeEventListener('close', fin), ok())
      this.dc.addEventListener('bufferedamountlow', fin)
      this.dc.addEventListener('close', fin)
    })
  }
}
