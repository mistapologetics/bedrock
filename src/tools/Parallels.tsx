// Паралелі в колонках: кілька уривків поруч або один уривок у кількох перекладах.
import { useEffect, useState } from 'react'
import { Columns3, CornerDownLeft, Languages } from 'lucide-react'
import { EXTRA_TRANSLATIONS, TRANSLATIONS, findRefs, refTitle, verses, type Ref } from '../bible'
import type { ToolCtx } from './registry'

const ALL = [...TRANSLATIONS, ...EXTRA_TRANSLATIONS] as { id: string; name: string; full: string }[]
type Col = { title: string; tr: string; ref: Ref; verses?: { verse: number; text: string }[]; error?: string }
const EXAMPLES = ['Мт 5:3-12; Лк 6:20-23', 'Мт 26:26-29; Мк 14:22-25; Лк 22:17-20; 1 Кор 11:23-26', 'Бут 1:1-5']

export default function Parallels(c: ToolCtx) {
  const [q, setQ] = useState(() => localStorage.getItem('bedrock.parallels.q') ?? '')
  const [mode, setMode] = useState<'refs' | 'trs'>(() => (localStorage.getItem('bedrock.parallels.mode') as 'refs' | 'trs') ?? 'refs')
  const [trs, setTrs] = useState<string[]>(() => JSON.parse(localStorage.getItem('bedrock.parallels.trs') ?? 'null') ?? [c.bibleTr, 'NKJV'])
  const [cols, setCols] = useState<Col[]>([])

  const refs = findRefs(q.replace(/;/g, ' ; '), true).map((r) => r.ref)
  useEffect(() => {
    localStorage.setItem('bedrock.parallels.q', q)
    localStorage.setItem('bedrock.parallels.mode', mode)
    localStorage.setItem('bedrock.parallels.trs', JSON.stringify(trs))
  }, [q, mode, trs])

  const key = JSON.stringify([refs.map((r) => refTitle(r)), mode, trs, c.bibleTr])
  useEffect(() => {
    const want: Col[] = mode === 'refs' ? refs.slice(0, 6).map((ref) => ({ title: refTitle(ref), tr: c.bibleTr, ref })) : refs[0] ? trs.slice(0, 5).map((tr) => ({ title: ALL.find((t) => t.id === tr)?.name ?? tr, tr, ref: refs[0] })) : []
    setCols(want)
    let on = true
    want.forEach((col, i) =>
      verses(col.tr, col.ref)
        .then((v) => on && setCols((cs) => cs.map((x, j) => (j === i ? { ...x, verses: v } : x))))
        .catch((e: Error) => on && setCols((cs) => cs.map((x, j) => (j === i ? { ...x, error: e.message } : x)))),
    )
    return () => {
      on = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const toggleTr = (id: string) => setTrs((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id].slice(-5)))
  const insert = () => {
    if (!c.note) return c.say('Спершу відкрийте нотатку')
    const md = cols
      .filter((col) => col.verses)
      .map((col) => {
        const trName = ALL.find((t) => t.id === col.tr)?.name ?? col.tr
        return `> **${refTitle(col.ref, col.verses)}** · ${trName}\n` + col.verses!.map((v) => `> **${v.verse}** ${v.text}`).join('\n')
      })
      .join('\n\n')
    if (md) void c.append(c.note, '\n' + md + '\n').then(() => c.say('Уривки додано в нотатку', c.note!))
  }

  return (
    <div className="tool parallels">
      <div className="tool-bar">
        <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Мт 5:3-12; Лк 6:20-23" spellCheck={false} />
        <div className="seg">
          <button className={mode === 'refs' ? 'on' : ''} onClick={() => setMode('refs')} title="Кілька уривків поруч">
            <Columns3 size={15} /> Уривки
          </button>
          <button className={mode === 'trs' ? 'on' : ''} onClick={() => setMode('trs')} title="Один уривок у кількох перекладах">
            <Languages size={15} /> Переклади
          </button>
        </div>
      </div>
      {mode === 'trs' && (
        <div className="chips">
          {ALL.map((t) => (
            <button key={t.id} className={`chip ${trs.includes(t.id) ? 'on' : ''}`} title={t.full} onClick={() => toggleTr(t.id)}>
              {t.name}
            </button>
          ))}
        </div>
      )}
      {!refs.length ? (
        <div className="tool-empty">
          <p className="hint">Введіть посилання через крапку з комою. Наприклад:</p>
          <div className="chips">
            {EXAMPLES.map((e) => (
              <button key={e} className="chip" onClick={() => setQ(e)}>
                {e}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="par-cols" style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(220px, 1fr))` }}>
            {cols.map((col, i) => (
              <article key={i} className="par-col">
                <h4>
                  {col.title}
                  {mode === 'trs' && <small>{refTitle(col.ref)}</small>}
                </h4>
                {col.error ? (
                  <p className="error">{col.error}</p>
                ) : !col.verses ? (
                  <p className="faint">…</p>
                ) : (
                  <p className="par-text" dir={col.tr === 'WLC' ? 'rtl' : undefined}>
                    {col.verses.map((v) => (
                      <span key={v.verse}>
                        <sup>{v.verse}</sup> {v.text}{' '}
                      </span>
                    ))}
                  </p>
                )}
              </article>
            ))}
          </div>
          <div className="row-btns">
            <button className="btn" onClick={insert} disabled={!cols.some((x) => x.verses)}>
              <CornerDownLeft size={16} /> Вставити в нотатку
            </button>
            {mode === 'refs' && refs.length > 6 && <span className="faint small">Показано перші 6 уривків.</span>}
          </div>
          <p className="faint small">Тексти — bolls.life; завантажені розділи працюють і без інтернету.</p>
        </>
      )}
    </div>
  )
}
