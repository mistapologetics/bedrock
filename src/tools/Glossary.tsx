// Глосарій: перелік термінів із поясненнями. Живе в нотатці «Глосарій.md», а терміни з неї
// підсвічуються в усіх нотатках — наведіть на термін, і видно пояснення.
import { useMemo, useState } from 'react'
import { Check, Pencil, Plus, Trash2 } from 'lucide-react'
import { GLOSSARY_FILE, parseGlossary, renderGlossary, type Term } from '../glossary'
import type { ToolCtx } from './registry'

export default function Glossary(c: ToolCtx) {
  const list = useMemo(() => parseGlossary(c.index.get(GLOSSARY_FILE) ?? ''), [c.index])
  const [term, setTerm] = useState('')
  const [def, setDef] = useState('')
  const [edit, setEdit] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const save = (l: Term[]) => c.write(GLOSSARY_FILE, renderGlossary(l))
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return [...list].sort((a, b) => a.term.localeCompare(b.term, 'uk')).filter((t) => !s || t.term.toLowerCase().includes(s) || t.def.toLowerCase().includes(s))
  }, [list, q])

  const submit = async () => {
    const t = term.trim().replace(/\*/g, '')
    if (!t) return
    const rest = list.filter((x) => x.term !== (edit ?? t) && x.term.toLowerCase() !== t.toLowerCase())
    await save([...rest, { term: t, def: def.trim().replace(/\n+/g, ' ') }])
    setTerm('')
    setDef('')
    setEdit(null)
  }
  const startEdit = (t: Term) => (setEdit(t.term), setTerm(t.term), setDef(t.def))
  const remove = (t: Term) => confirm(`Прибрати «${t.term}» з глосарію?`) && void save(list.filter((x) => x !== t))
  // abc-рядок: перші літери термінів
  const letters = useMemo(() => [...new Set(list.map((t) => t.term[0]?.toUpperCase()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'uk')), [list])

  return (
    <div className="tool glossary">
      <form className="gloss-form" onSubmit={(e) => (e.preventDefault(), void submit())}>
        <input className="input" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Термін, напр.: Виправдання" />
        <textarea className="input" rows={2} value={def} onChange={(e) => setDef(e.target.value)} placeholder="Пояснення — коротко, своїми словами" />
        <div className="tool-bar">
          <button className="btn primary" disabled={!term.trim()}>
            {edit ? <Check size={16} /> : <Plus size={16} />} {edit ? 'Зберегти' : 'Додати термін'}
          </button>
          {edit && (
            <button type="button" className="btn ghost" onClick={() => (setEdit(null), setTerm(''), setDef(''))}>
              Скасувати
            </button>
          )}
          <button type="button" className="linkish small" onClick={() => c.open(GLOSSARY_FILE)} disabled={!c.files.includes(GLOSSARY_FILE)}>
            Відкрити нотатку «Глосарій»
          </button>
          {c.hasTool('cards') && list.length > 0 && (
            <button type="button" className="linkish small" onClick={() => c.openTool('cards')}>
              Повторювати в «Картках»
            </button>
          )}
        </div>
      </form>
      {!list.length ? (
        <p className="hint">
          Додайте перший термін. Він з’явиться в нотатці «Глосарій» рядком <code>- **Термін** — пояснення</code> (так можна дописувати й там), а в усіх нотатках слово буде підсвічене: наведіть на нього — і побачите пояснення.
        </p>
      ) : (
        <>
          {list.length > 6 && <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Пошук серед ${list.length} термінів`} />}
          {letters.length > 3 && !q && (
            <div className="gloss-abc">
              {letters.map((l) => (
                <a key={l} href={`#gl-${l}`} onClick={(e) => (e.preventDefault(), document.getElementById(`gl-${l}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }))}>
                  {l}
                </a>
              ))}
            </div>
          )}
          <dl className="gloss-list">
            {shown.map((t, i) => (
              <div key={t.term} id={i === 0 || shown[i - 1].term[0]?.toUpperCase() !== t.term[0]?.toUpperCase() ? `gl-${t.term[0]?.toUpperCase()}` : undefined}>
                <dt>
                  {t.term}
                  <span className="gloss-acts">
                    <button className="icon" title="Змінити" onClick={() => startEdit(t)}>
                      <Pencil size={14} />
                    </button>
                    <button className="icon" title="Прибрати" onClick={() => remove(t)}>
                      <Trash2 size={14} />
                    </button>
                  </span>
                </dt>
                <dd>{t.def || <span className="faint">без пояснення</span>}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </div>
  )
}
