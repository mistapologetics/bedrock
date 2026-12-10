// Картки з біблійним текстом: красива картинка з текстом і посиланням — щоб поділитися чи вставити в нотатку.
import { useEffect, useRef, useState } from 'react'
import { Download, ImagePlus, Share2 } from 'lucide-react'
import { findRefs, refTitle, TRANSLATIONS, verses } from '../bible'
import type { ToolCtx } from './registry'

const STYLES = [
  { id: 'dawn', name: 'Світанок', a: '#f6d365', b: '#fda085', ink: '#2b1d10' },
  { id: 'night', name: 'Ніч', a: '#0f2027', b: '#2c5364', ink: '#f2f6f8' },
  { id: 'forest', name: 'Ліс', a: '#134e5e', b: '#71b280', ink: '#f4fff6' },
  { id: 'paper', name: 'Папір', a: '#f5f2ec', b: '#e6dfd0', ink: '#1e1c19' },
  { id: 'plum', name: 'Слива', a: '#41295a', b: '#2f0743', ink: '#f6ecff' },
] as const
const SIZES = [
  { id: 'sq', name: 'Квадрат', w: 1080, h: 1080 },
  { id: 'story', name: 'Історія', w: 1080, h: 1920 },
] as const

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = []
  for (const para of text.split('\n')) {
    let cur = ''
    for (const w of para.split(/\s+/)) {
      const t = cur ? cur + ' ' + w : w
      if (ctx.measureText(t).width > width && cur) (lines.push(cur), (cur = w))
      else cur = t
    }
    lines.push(cur)
  }
  return lines
}

export function drawCard(canvas: HTMLCanvasElement, text: string, caption: string, style: (typeof STYLES)[number], size: (typeof SIZES)[number]) {
  const { w, h } = size
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  const g = ctx.createLinearGradient(0, 0, w, h)
  g.addColorStop(0, style.a)
  g.addColorStop(1, style.b)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = style.ink
  ctx.textBaseline = 'alphabetic'
  const pad = Math.round(w * 0.1)
  const family = getComputedStyle(document.documentElement).getPropertyValue('--read') || 'Georgia, serif'
  // підбираємо найбільший шрифт, з яким текст влізає
  let fs = Math.round(w * 0.075)
  let lines: string[] = []
  const room = h - pad * 2 - fs * 2.4
  for (; fs > 26; fs -= 2) {
    ctx.font = `500 ${fs}px ${family}`
    lines = wrap(ctx, text, w - pad * 2)
    if (lines.length * fs * 1.38 <= room) break
  }
  const block = lines.length * fs * 1.38
  let y = (h - block - fs * 1.8) / 2 + fs
  ctx.textAlign = 'center'
  ctx.globalAlpha = 0.28
  ctx.font = `700 ${fs * 2.2}px ${family}`
  ctx.fillText('“', w / 2, y - fs * 0.2 - block / 2 + 0)
  ctx.globalAlpha = 1
  ctx.font = `500 ${fs}px ${family}`
  for (const l of lines) (ctx.fillText(l, w / 2, y), (y += fs * 1.38))
  ctx.font = `700 ${Math.round(fs * 0.62)}px ${family}`
  ctx.globalAlpha = 0.85
  ctx.fillText(caption, w / 2, y + fs * 0.9)
  ctx.globalAlpha = 1
}

export default function VerseCard(c: ToolCtx) {
  const [q, setQ] = useState(c.arg ?? '')
  const [tr, setTr] = useState<string>(c.bibleTr)
  const [style, setStyle] = useState<(typeof STYLES)[number]>(STYLES[0])
  const [size, setSize] = useState<(typeof SIZES)[number]>(SIZES[0])
  const [text, setText] = useState('')
  const [cap, setCap] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const cv = useRef<HTMLCanvasElement>(null)

  const load = async (trId = tr) => {
    setErr('')
    const ref = findRefs(q, true)[0]?.ref
    if (!ref) return setErr('Введіть посилання, наприклад «Ів 3:16» або «Пс 23:1-3».')
    setBusy(true)
    try {
      const vs = await verses(trId, ref)
      const joined = vs.map((v) => v.text).join(' ')
      if (joined.length > 900) return setErr('Для картки це забагато тексту — візьміть кілька, наприклад «Ів 1:1-5».')
      setText(joined)
      setCap(`${refTitle(ref, vs)} · ${TRANSLATIONS.find((t) => t.id === trId)?.name ?? ''}`)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (c.arg) void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (text && cv.current) drawCard(cv.current, text, cap, style, size)
  }, [text, cap, style, size])

  const file = () =>
    new Promise<File>((ok, bad) =>
      cv.current!.toBlob((b) => (b ? ok(new File([b], `${cap.replace(/[^\p{L}\p{N}]+/gu, '-')}.png`, { type: 'image/png' })) : bad(new Error('Не вийшло створити картинку'))), 'image/png'),
    )
  const download = async () => {
    const f = await file()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(f)
    a.download = f.name
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  }
  const share = async () => {
    const f = await file()
    if (navigator.canShare?.({ files: [f] })) await navigator.share({ files: [f], title: cap }).catch(() => {})
    else await download()
  }
  const insert = async () => {
    if (!c.note) return c.say('Спершу відкрийте нотатку')
    const path = await c.attach(await file(), { compress: false })
    await c.append(c.note, `\n![](${path.replace(/[ ()]/g, encodeURIComponent)})\n`)
    c.say('Картку додано в нотатку', c.note)
  }

  return (
    <div className="tool versecard">
      <div className="tool-bar">
        <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void load()} placeholder="Посилання: Ів 3:16" />
        <select className="input" value={tr} onChange={(e) => (setTr(e.target.value), text && void load(e.target.value))} aria-label="Переклад">
          {TRANSLATIONS.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <button className="btn primary" disabled={busy} onClick={() => void load()}>Створити</button>
      </div>
      {err && <p className="error">{err}</p>}
      {text && (
        <>
          <div className="dict-chips">
            {STYLES.map((s) => <button key={s.id} className={`dict-chip ${style.id === s.id ? 'on' : ''}`} onClick={() => setStyle(s)}>{s.name}</button>)}
            {SIZES.map((s) => <button key={s.id} className={`dict-chip ${size.id === s.id ? 'on' : ''}`} onClick={() => setSize(s)}>{s.name}</button>)}
          </div>
          <canvas ref={cv} className="verse-canvas" />
          <div className="row-btns">
            <button className="btn primary" onClick={() => void share()}><Share2 size={16} /> Поділитися</button>
            <button className="btn" onClick={() => void download()}><Download size={16} /> Зберегти</button>
            <button className="btn" onClick={() => void insert()}><ImagePlus size={16} /> У нотатку</button>
          </div>
        </>
      )}
      {!text && !err && <p className="hint">Тексти завантажуються з інтернету для розділів, які ви відкриваєте, і зберігаються на пристрої.</p>}
    </div>
  )
}
