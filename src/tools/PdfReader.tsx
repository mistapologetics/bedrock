// Читалка PDF (модуль «PDF з цитатами»): сторінки малюються, коли до них доходить прокрутка;
// виділений текст одним натиском стає цитатою в нотатці — з посиланням на файл і номером сторінки.
import { useEffect, useRef, useState } from 'react'
import { getDocument, GlobalWorkerOptions, TextLayer, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { Minus, Plus, Quote } from 'lucide-react'
import { stem } from '../md'
import { baseName } from '../vault'

GlobalWorkerOptions.workerSrc = workerUrl

type Props = {
  url: string
  path: string
  files: string[]
  /** нотатка, куди класти цитати (за замовчуванням — остання відкрита) */
  current: string | null
  onQuote(note: string, md: string): Promise<void>
}

export default function PdfReader(p: Props) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(1)
  const [width, setWidth] = useState(0)
  const [sizes, setSizes] = useState<{ w: number; h: number }[]>([])
  const [sel, setSel] = useState<{ text: string; page: number; x: number; y: number } | null>(null)
  const [note, setNote] = useState(() => localStorage.getItem(`bedrock.pdf.note:${p.path}`) || p.current || '')
  const [page, setPage] = useState(1)
  const wrap = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let on = true
    let d: PDFDocumentProxy | null = null
    setDoc(null)
    setError('')
    fetch(p.url)
      .then((r) => r.arrayBuffer())
      .then((data) => getDocument({ data }).promise)
      .then(async (x) => {
        d = x
        if (!on) return void x.loadingTask.destroy()
        // розміри сторінок наперед — щоб прокрутка не стрибала
        const s: { w: number; h: number }[] = []
        for (let i = 1; i <= x.numPages; i++) {
          const v = (await x.getPage(i)).getViewport({ scale: 1 })
          s.push({ w: v.width, h: v.height })
        }
        if (on) (setSizes(s), setDoc(x))
      })
      .catch(() => on && setError('Не вдалося відкрити PDF.'))
    return () => {
      on = false
      void d?.loadingTask.destroy()
    }
  }, [p.url])

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => localStorage.setItem(`bedrock.pdf.note:${p.path}`, note), [note, p.path])

  // виділення тексту → кнопка «Цитата»
  useEffect(() => {
    const onUp = () =>
      setTimeout(() => {
        const s = window.getSelection()
        const text = s?.toString().replace(/\s+/g, ' ').trim() ?? ''
        const node = s?.anchorNode
        const pageEl = (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>('[data-page]')
        if (!text || !pageEl || !wrap.current?.contains(pageEl)) return setSel(null)
        const r = s!.getRangeAt(0).getBoundingClientRect()
        setSel({ text, page: Number(pageEl.dataset.page), x: r.left + r.width / 2, y: r.top })
      }, 10)
    document.addEventListener('mouseup', onUp)
    document.addEventListener('touchend', onUp)
    return () => (document.removeEventListener('mouseup', onUp), document.removeEventListener('touchend', onUp))
  }, [])

  const quote = async () => {
    if (!sel || !note) return
    const md = `\n> ${sel.text}\n> — [[${baseName(p.path)}]], с. ${sel.page}\n`
    await p.onQuote(note, md)
    window.getSelection()?.removeAllRanges()
    setSel(null)
  }

  const scale = width && sizes[0] ? ((width - 24) / Math.max(...sizes.map((s) => s.w))) * zoom : 1
  const notes = p.files.filter((f) => f.toLowerCase().endsWith('.md'))
  return (
    <div className="pdf-reader">
      <div className="pdf-bar">
        <b title={p.path}>{stem(p.path)}</b>
        <span className="faint small">{doc ? `с. ${page} з ${doc.numPages}` : ''}</span>
        <span className="grow" />
        <button className="icon" onClick={() => setZoom((z) => Math.max(0.5, z - 0.15))} title="Зменшити">
          <Minus size={16} />
        </button>
        <button className="icon" onClick={() => setZoom((z) => Math.min(3, z + 0.15))} title="Збільшити">
          <Plus size={16} />
        </button>
        <label className="pdf-target" title="Куди класти цитати">
          <Quote size={15} />
          <select className="input" value={note} onChange={(e) => setNote(e.target.value)}>
            <option value="">— нотатка для цитат —</option>
            {notes.map((f) => (
              <option key={f} value={f}>
                {stem(f)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="pdf-pages" ref={wrap} onScroll={(e) => {
        const el = e.currentTarget
        const kids = [...el.querySelectorAll<HTMLElement>('[data-page]')]
        const mid = el.scrollTop + el.clientHeight / 3
        const cur = kids.find((k) => k.offsetTop + k.offsetHeight > mid)
        if (cur) setPage(Number(cur.dataset.page))
      }}>
        {error && <p className="error">{error}</p>}
        {!doc && !error && <p className="faint">Відкриваю…</p>}
        {doc && sizes.map((s, i) => <PdfPage key={i + ':' + scale} doc={doc} n={i + 1} w={s.w * scale} h={s.h * scale} scale={scale} root={wrap.current} />)}
      </div>
      {sel && (
        <div className="pdf-pop" style={{ left: sel.x, top: sel.y }}>
          {note ? (
            <button className="btn primary" onMouseDown={(e) => e.preventDefault()} onClick={() => void quote()}>
              <Quote size={15} /> Цитата в «{stem(note)}»
            </button>
          ) : (
            <span className="small">Виберіть угорі нотатку для цитат</span>
          )}
        </div>
      )}
    </div>
  )
}

function PdfPage({ doc, n, w, h, scale, root }: { doc: PDFDocumentProxy; n: number; w: number; h: number; scale: number; root: HTMLElement | null }) {
  const box = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(n <= 2)
  useEffect(() => {
    const el = box.current
    if (!el || seen) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setSeen(true), { root, rootMargin: '600px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [seen, root])
  useEffect(() => {
    const el = box.current
    if (!seen || !el) return
    let cancelled = false
    let task: { cancel(): void } | null = null
    void doc.getPage(n).then(async (page) => {
      if (cancelled) return
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const vp = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(vp.width * dpr)
      canvas.height = Math.floor(vp.height * dpr)
      canvas.style.width = `${vp.width}px`
      canvas.style.height = `${vp.height}px`
      const layer = document.createElement('div')
      layer.className = 'textLayer'
      layer.style.setProperty('--total-scale-factor', String(scale))
      layer.style.setProperty('--scale-factor', String(scale))
      el.replaceChildren(canvas, layer)
      const r = page.render({ canvas, viewport: page.getViewport({ scale: scale * dpr }) })
      task = r
      await r.promise.catch(() => {})
      if (cancelled) return
      await new TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport: vp }).render().catch(() => {})
    })
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [seen, doc, n, scale])
  return <div className="pdf-page" data-page={n} ref={box} style={{ width: w, height: h }} />
}
