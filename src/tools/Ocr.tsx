// Текст на фото й у PDF: розпізнати все, що є в сейфі, і шукати за словами з картинок і сканів.
import { useEffect, useRef, useState } from 'react'
import { ScanText } from 'lucide-react'
import { allOcr, getOcr, indexFile, OCR_IMG, OCR_PDF, searchOcr, stopOcr } from '../ocr'
import type { ToolCtx } from './registry'

export default function Ocr(c: ToolCtx) {
  const cand = c.files.filter((p) => OCR_IMG.test(p) || OCR_PDF.test(p))
  const [done, setDone] = useState<Set<string> | null>(null)
  const [busy, setBusy] = useState<{ i: number; total: number; name: string } | null>(null)
  const [fail, setFail] = useState(0)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<{ path: string; snippet: string }[]>([])
  const stop = useRef(false)

  const refresh = () => void allOcr(c.vault.name).then((m) => setDone(new Set(m.keys())))
  useEffect(refresh, [c.vault]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => void (stop.current = true), [])
  useEffect(() => {
    if (q.trim().length < 2) return setHits([])
    const t = setTimeout(() => void searchOcr(c.vault.name, q, 30).then(setHits), 200)
    return () => clearTimeout(t)
  }, [q, c.vault.name])

  const todo = cand.filter((p) => !done?.has(p))
  const run = async () => {
    stop.current = false
    setFail(0)
    let bad = 0
    for (const [i, p] of todo.entries()) {
      if (stop.current) break
      setBusy({ i, total: todo.length, name: p.split('/').pop() ?? p })
      try {
        const blob = await c.vault.readBlob(p)
        const old = await getOcr(c.vault.name, p)
        if (!old || old.size !== blob.size) await indexFile(c.vault, p)
      } catch {
        bad++
        setFail(bad)
      }
      if (i % 5 === 4) refresh()
    }
    await stopOcr() // звільняємо пам'ять (воркер і мовні дані)
    setBusy(null)
    refresh()
  }

  return (
    <div className="tool ocr">
      <p className="hint">
        Бедрок прочитає текст на картинках (PNG, JPG, WebP) і в PDF — навіть у сканах — і шукатиме за ним у загальному пошуку. Це робить ваш пристрій; зображення нікуди не надсилаються. Перший раз завантажуються мовні дані (≈ 15 МБ, потрібен інтернет).
      </p>
      <p>
        Картинок і PDF: <b>{cand.length}</b>, прочитано: <b>{done ? cand.length - todo.length : '…'}</b>
        {fail > 0 && <span className="warn"> · не вдалося: {fail}</span>}
      </p>
      {busy ? (
        <div className="import-run" role="status">
          <div className="plan-bar"><i style={{ width: `${Math.round((busy.i / busy.total) * 100)}%` }} /></div>
          <p className="faint small">{busy.i + 1} з {busy.total} · {busy.name}{busy.i === 0 ? ' · перший раз завантажуються мовні дані, це може тривати кілька хвилин' : ''}</p>
          <button className="btn ghost" onClick={() => (stop.current = true)}>Зупинити (прочитане збережеться)</button>
        </div>
      ) : (
        <button className="btn primary big wide" disabled={!todo.length} onClick={() => void run()}>
          <ScanText size={18} /> {todo.length ? `Прочитати ${todo.length}` : 'Усе прочитано'}
        </button>
      )}
      <input className="input" style={{ marginTop: 12 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Шукати слово на картинках і в PDF" />
      <div className="list">
        {hits.map((h) => (
          <button key={h.path} className="list-row" onClick={() => c.open(h.path)}>
            <span className="list-name">{h.path.split('/').pop()}</span>
            <span className="list-hint">{h.snippet}</span>
          </button>
        ))}
        {q.trim().length > 1 && !hits.length && <p className="faint small">Нічого не знайдено.</p>}
      </div>
    </div>
  )
}
