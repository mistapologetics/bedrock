// Спільне редагування наживо: Yjs-документ нотатки, який обмінюється змінами з МІСТ (опитування раз на секунду).
// Працює лише в спільних незашифрованих сейфах. Без мережі редактор просто працює як звичайно.
import * as Y from 'yjs'
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness'
import { api } from './sync'

const COLORS = ['#bd722a', '#1d8a66', '#3159bd', '#b33447', '#7a4cbd', '#a87a06', '#2a8a9a']
const b64 = (u: Uint8Array) => {
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

type Reply = { seq: number; updates: string[]; awareness: string[]; seed: boolean; empty: boolean; peers: number }
export type JoinMode = 'seed' | 'joined'

export class LiveRoom {
  readonly doc = new Y.Doc()
  readonly awareness = new Awareness(this.doc)
  /** скільки інших людей зараз у нотатці */
  onPeers?: (n: number) => void
  /** зв'язок із кімнатою втрачено назавжди — треба відкрити нотатку наново */
  onLost?: () => void
  /** приєдналися й обмінюємось змінами */
  active = false
  private seq = 0
  private pending: Uint8Array[] = []
  private awDirty = true
  private timer = 0
  private stopped = false
  private failures = 0
  private peers = 0

  constructor(
    private vaultId: number,
    private path: string,
    user: { name: string },
  ) {
    const color = COLORS[Math.abs([...user.name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)) % COLORS.length]
    this.awareness.setLocalStateField('user', { name: user.name, color })
    // закрили вкладку — одразу виходимо з кімнати (курсор зникне, кімната зможе початися заново від файлу)
    window.addEventListener('pagehide', this.leave)
    this.doc.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin === this) return
      this.pending.push(u)
      this.soon(250)
    })
    this.awareness.on('update', ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      if (origin === this) return
      if ([...added, ...updated, ...removed].includes(this.doc.clientID)) (this.awDirty = true), this.soon(400)
    })
  }

  private async exchange(extra: { bye?: boolean } = {}): Promise<Reply | null> {
    const keepalive = !!extra.bye
    const update = this.pending.length ? Y.mergeUpdates(this.pending) : null
    const sent = this.pending.length
    const awareness = this.awDirty ? b64(encodeAwarenessUpdate(this.awareness, [this.doc.clientID])) : undefined
    this.awDirty = false
    try {
      const r = await api<Reply>('/api/bedrock/live', {
        method: 'POST',
        body: { vault: this.vaultId, path: this.path, client: this.doc.clientID, since: this.seq, update: update ? b64(update) : undefined, awareness, ...extra },
        keepalive,
      })
      this.pending.splice(0, sent)
      this.failures = 0
      if (r.seq < this.seq) {
        // кімнату почали заново, поки нас не було (довго без зв'язку) — перечитати нотатку з файлу
        this.onLost?.()
        this.stop()
        return null
      }
      for (const u of r.updates) Y.applyUpdate(this.doc, fromB64(u), this)
      this.seq = r.seq
      if (r.awareness.length) for (const a of r.awareness) applyAwarenessUpdate(this.awareness, fromB64(a), this)
      if (r.peers !== this.peers) this.onPeers?.((this.peers = r.peers))
      return r
    } catch {
      if (awareness) this.awDirty = true
      this.failures++
      return null
    }
  }

  private soon(ms: number) {
    if (this.stopped) return
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => void this.tick(), ms)
  }

  private async tick() {
    if (this.stopped) return
    await this.exchange()
    // хтось поруч — частіше; сам чи вкладка схована — рідше; без мережі — ще рідше
    const hidden = document.visibilityState === 'hidden'
    this.soon(this.failures ? Math.min(30_000, 2000 * this.failures) : hidden ? 10_000 : this.peers ? 1000 : 3000)
  }

  /** Зайти в кімнату. 'seed' — кімната порожня і текст нотатки кладемо ми; 'joined' — отримали вже наявний; null — не вийшло. */
  async join(): Promise<JoinMode | null> {
    for (let i = 0; i < 12 && !this.stopped; i++) {
      const r = await this.exchange()
      if (!r) return null
      if (!r.empty) return this.started('joined')
      if (r.seed) return this.started('seed')
      await new Promise((ok) => setTimeout(ok, 700)) // хтось інший саме заповнює кімнату
    }
    return null
  }

  private started(mode: JoinMode) {
    this.active = true
    this.soon(mode === 'seed' ? 100 : 1000)
    return mode
  }

  private leave = () => this.stop()

  stop() {
    if (this.stopped) return
    window.removeEventListener('pagehide', this.leave)
    this.stopped = true
    this.active = false
    clearTimeout(this.timer)
    removeAwarenessStates(this.awareness, [this.doc.clientID], this)
    void this.exchange({ bye: true }).finally(() => (this.awareness.destroy(), this.doc.destroy()))
  }
}
