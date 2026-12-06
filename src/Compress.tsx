// Стиснення зображень: питання при додаванні та стиснення вже наявних (щоб звільнити місце в хмарі).
import { useEffect, useRef, useState } from 'react'
import { ImageDown } from 'lucide-react'
import { canWebp, COMPRESSIBLE, getImgPref, mb, relinkImages, setImgPref, toWebp, webpStem, type ImgPref } from './imagePack'
import { toTrash } from './data'
import { isCanvas, isNote } from './md'
import { freeName, type Entry, type Vault } from './vault'
import { Sheet } from './ui'

/** Питання «Стиснути?» під час додавання зображення. */
export function ImgAskSheet({ n, orig, comp, onAnswer }: { n: number; orig: number; comp: number; onAnswer(yes: boolean, remember: boolean): void }) {
  const [remember, setRemember] = useState(false)
  const times = orig / Math.max(1, comp)
  return (
    <Sheet onClose={() => onAnswer(false, false)} title={n === 1 ? 'Стиснути зображення?' : `Стиснути зображення (${n})?`}>
      <div className="sheet-body import">
        <p>
          {n === 1 ? 'Зображення займає' : 'Зображення займають'} <b>{mb(orig)}</b>. Стиснуте у WebP — <b>{mb(comp)}</b>
          {lessBy(times)}. На око якість майже не зміниться, а в хмарі
          лишиться більше місця.
        </p>
        <label className="check">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          <span>
            Не запитувати більше
            <span className="faint small"> — змінити можна в «Стиснути зображення»</span>
          </span>
        </label>
        <div className="row-btns">
          <button className="btn primary" onClick={() => onAnswer(true, remember)}>
            <ImageDown size={16} /> Стиснути
          </button>
          <button className="btn ghost" onClick={() => onAnswer(false, remember)}>
            Залишити як є
          </button>
        </div>
      </div>
    </Sheet>
  )
}

const plural = (n: number, one: string, few: string, many: string) => {
  const d = n % 10, h = n % 100
  return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many
}
const lessBy = (times: number) => {
  if (times < 1.5) return ''
  if (times < 2.5) return ' (майже вдвічі менше)'
  const n = Math.round(times)
  return ` (у ${n} ${plural(n, 'раз', 'рази', 'разів')} менше)`
}

const PREFS: { id: ImgPref; label: string }[] = [
  { id: 'ask', label: 'Питати' },
  { id: 'always', label: 'Завжди стискати' },
  { id: 'never', label: 'Не стискати' },
]

const flatFiles = (list: Entry[]): string[] => list.flatMap((e) => (e.kind === 'dir' ? flatFiles(e.children ?? []) : [e.path]))

type Props = {
  vault: Vault
  /** перед початком: зберегти незбережене в редакторі */
  beforeRun(): Promise<void>
  onClose(): void
  onDone(r: { done: number; saved: number }): void
}

/** Стиснути наявні PNG/JPG у WebP: оригінали — у кошик (30 днів), посилання в нотатках виправляються самі. */
export function CompressSheet({ vault, beforeRun, onClose, onDone }: Props) {
  const [pref, setPref] = useState<ImgPref>(getImgPref)
  const [found, setFound] = useState<{ paths: string[]; bytes: number } | null>(null)
  const [busy, setBusy] = useState<{ done: number; total: number; saved: number; name: string } | null>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  useEffect(() => {
    let live = true
    ;(async () => {
      const paths = flatFiles(await vault.tree()).filter((p) => COMPRESSIBLE.test(p))
      let bytes = 0
      for (const p of paths) bytes += (await vault.readBlob(p).catch(() => null))?.size ?? 0
      if (live) setFound({ paths, bytes })
    })()
    return () => void (live = false)
  }, [vault])

  const choose = (v: ImgPref) => (setPref(v), setImgPref(v))

  const run = async () => {
    if (!found) return
    await beforeRun()
    const ctl = (abort.current = new AbortController())
    const moved: [string, string][] = []
    let saved = 0
    const total = found.paths.length
    setBusy({ done: 0, total, saved: 0, name: '' })
    try {
      for (const [i, path] of found.paths.entries()) {
        if (ctl.signal.aborted) break
        setBusy({ done: i, total, saved, name: path.split('/').pop() ?? path })
        const blob = await vault.readBlob(path).catch(() => null)
        const out = blob && (await toWebp(blob, path))
        if (!blob || !out) continue // не вдалося або майже нічого не дає — лишаємо як є
        const { dir, stem } = webpStem(path)
        const to = await freeName(vault, dir, stem, '.webp')
        await vault.writeBlob(to, out)
        await toTrash(vault, path, false)
        moved.push([path, to])
        saved += blob.size - out.size
      }
      // посилання в нотатках і полотнах
      if (moved.length) {
        const docs = flatFiles(await vault.tree()).filter((p) => isNote(p) || isCanvas(p))
        for (const [i, p] of docs.entries()) {
          setBusy({ done: total, total, saved, name: `посилання: ${i + 1} з ${docs.length}` })
          const text = await vault.read(p).catch(() => null)
          if (text === null) continue
          const next = relinkImages(text, moved)
          if (next !== text) await vault.write(p, next)
        }
      }
    } finally {
      abort.current = null
      setBusy(null)
      onDone({ done: moved.length, saved })
    }
  }

  const pct = busy?.total ? Math.round((busy.done / busy.total) * 100) : null
  return (
    <Sheet onClose={busy ? () => {} : onClose} title="Стиснути зображення">
      <div className="sheet-body import">
        {!canWebp() ? (
          <p className="hint">Цей браузер не вміє зберігати WebP. Відкрийте Бедрок у Chrome, Edge чи Firefox — там стиснення буде доступне.</p>
        ) : (
          <>
            <p className="hint">
              PNG і JPG перетворюються у WebP якості 85 (на око майже без різниці), а більші за 2560 пікселів — зменшуються. Зазвичай файл стає в 5–15 разів меншим.
            </p>
            <ul className="import-how">
              <li>Оригінали йдуть у кошик на 30 днів — їх можна повернути.</li>
              <li>Посилання в нотатках виправляються самі.</li>
              <li>Картинки, які майже не стискаються, лишаються як є.</li>
            </ul>
            {busy ? (
              <div className="import-run" role="status" aria-live="polite">
                <div className="plan-bar">
                  <i style={{ width: `${pct}%` }} />
                </div>
                <p className="faint small">
                  {busy.done < busy.total ? `Стискаю ${busy.done + 1} з ${busy.total}` : 'Виправляю посилання'} · звільнено {mb(busy.saved)}
                  {busy.name ? ` · ${busy.name}` : ''}
                </p>
                <button className="btn ghost" onClick={() => abort.current?.abort()}>
                  Зупинити
                </button>
              </div>
            ) : !found ? (
              <p className="faint small">Шукаю зображення…</p>
            ) : found.paths.length ? (
              <button className="btn primary big wide" onClick={() => void run()}>
                <ImageDown size={18} /> Стиснути {found.paths.length} {plural(found.paths.length, 'зображення', 'зображення', 'зображень')} ({mb(found.bytes)})
              </button>
            ) : (
              <p className="faint small">PNG чи JPG у сейфі немає — стискати нічого.</p>
            )}
            <div className="img-pref">
              <span className="small muted">Коли додаю нове зображення</span>
              <div className="seg">
                {PREFS.map((o) => (
                  <button key={o.id} className={pref === o.id ? 'on' : ''} disabled={!!busy} onClick={() => choose(o.id)}>
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </Sheet>
  )
}
