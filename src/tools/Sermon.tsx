// Конспект проповіді чи лекції: тема, основний текст (вірші підставляються самі), головна думка,
// пункти з віршами, ілюстрації, заклик. Результат — звичайна нотатка в «Проповіді», яку можна
// правити далі й показати в «Суфлері». Чернетка форми зберігається, поки нотатку не створено.
import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, BookOpen, Clock, FilePlus, FileText, MonitorPlay, Plus, Trash2 } from 'lucide-react'
import { findRefs, refTitle, TRANSLATIONS, verses } from '../bible'
import type { ToolCtx } from './registry'

type Point = { title: string; refs: string; text: string }
type Draft = { theme: string; text: string; idea: string; intro: string; points: Point[]; illus: string; call: string; place: string; date: string }
const KEY = 'bedrock.sermon.draft'
const DIR = 'Проповіді'
const empty = (): Draft => ({ theme: '', text: '', idea: '', intro: '', points: [{ title: '', refs: '', text: '' }], illus: '', call: '', place: '', date: new Date().toISOString().slice(0, 10) })
const WPM = 120 // слів за хвилину живої мови

async function quote(tr: string, raw: string) {
  const out: string[] = []
  for (const { ref } of findRefs(raw.replace(/;/g, ' ; '), true).slice(0, 6)) {
    try {
      const vs = await verses(tr, ref)
      out.push(`> ${vs.map((v) => (vs.length > 1 ? `${v.verse} ` : '') + v.text).join(' ')}\n> — *${refTitle(ref, vs)}*`)
    } catch {
      out.push(`> *${refTitle(ref)}*`)
    }
  }
  return out.join('\n\n')
}

export default function Sermon(c: ToolCtx) {
  const [d, setD] = useState<Draft>(() => ({ ...empty(), ...(JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? {}) }))
  const [busy, setBusy] = useState(false)
  const [made, setMade] = useState<string | null>(null) // щойно створена нотатка
  useEffect(() => localStorage.setItem(KEY, JSON.stringify(d)), [d])
  const up = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const upPoint = (i: number, p: Partial<Point>) => setD((x) => ({ ...x, points: x.points.map((pt, j) => (j === i ? { ...pt, ...p } : pt)) }))
  const move = (i: number, dir: -1 | 1) =>
    setD((x) => {
      const ps = [...x.points]
      const j = i + dir
      if (j < 0 || j >= ps.length) return x
      ;[ps[i], ps[j]] = [ps[j], ps[i]]
      return { ...x, points: ps }
    })
  const words = [d.intro, d.idea, d.illus, d.call, ...d.points.flatMap((p) => [p.title, p.text])].join(' ').split(/\s+/).filter(Boolean).length
  const textRefs = findRefs(d.text.replace(/;/g, ' ; '), true)
  const trName = TRANSLATIONS.find((t) => t.id === c.bibleTr)?.name ?? c.bibleTr

  const create = async () => {
    if (!d.theme.trim()) return c.say('Напишіть тему')
    setBusy(true)
    try {
      const parts: string[] = []
      parts.push(`---\nтип: проповідь\nдата: ${d.date}${d.place.trim() ? `\nмісце: ${d.place.trim()}` : ''}${d.text.trim() ? `\nтекст: ${d.text.trim()}` : ''}\n---\n`)
      if (d.text.trim()) parts.push(`## Основний текст\n\n${await quote(c.bibleTr, d.text)}\n`)
      if (d.idea.trim()) parts.push(`## Головна думка\n\n**${d.idea.trim()}**\n`)
      if (d.intro.trim()) parts.push(`## Вступ\n\n${d.intro.trim()}\n`)
      for (const [i, p] of d.points.entries()) {
        if (!p.title.trim() && !p.text.trim() && !p.refs.trim()) continue
        const q = p.refs.trim() ? '\n' + (await quote(c.bibleTr, p.refs)) + '\n' : ''
        parts.push(`## ${i + 1}. ${p.title.trim() || 'Пункт'}\n${q}\n${p.text.trim()}\n`)
      }
      if (d.illus.trim()) parts.push(`## Ілюстрації\n\n${d.illus.trim()}\n`)
      if (d.call.trim()) parts.push(`## Заклик\n\n${d.call.trim()}\n`)
      parts.push(`\n*Переклад: ${trName}. Орієнтовно ${Math.max(1, Math.round(words / WPM))} хв.*\n\n#проповідь\n`)
      const base = `${DIR}/${d.theme.trim().replace(/[\\/:*?"<>|#^[\]]/g, '').slice(0, 80)}`
      let path = `${base}.md`
      for (let n = 2; c.files.includes(path); n++) path = `${base} ${n}.md`
      await c.write(path, parts.join('\n'))
      localStorage.removeItem(KEY)
      setD(empty())
      setMade(path)
    } finally {
      setBusy(false)
    }
  }

  if (made)
    return (
      <div className="tool sermon">
        <div className="sermon-made">
          <p>
            Конспект створено: <b>{made.replace(/^.*\//, '').replace(/\.md$/, '')}</b>
          </p>
          <div className="row-btns">
            <button className="btn primary" onClick={() => c.open(made)}>
              <FileText size={16} /> Відкрити нотатку
            </button>
            {c.hasTool('prompter') && (
              <button className="btn ghost" onClick={() => c.openTool('prompter', made)}>
                <MonitorPlay size={16} /> Показати в «Суфлері»
              </button>
            )}
            <button className="btn ghost" onClick={() => setMade(null)}>
              <Plus size={16} /> Новий конспект
            </button>
          </div>
        </div>
      </div>
    )

  return (
    <div className="tool sermon">
      <div className="sermon-grid">
        <label>
          <span>Тема</span>
          <input className="input" value={d.theme} onChange={(e) => up({ theme: e.target.value })} placeholder="Напр.: Благодать, що навчає" />
        </label>
        <label>
          <span>Основний текст</span>
          <input className="input" value={d.text} onChange={(e) => up({ text: e.target.value })} placeholder="Тит 2:11-14" />
          {!!d.text.trim() && <small className={textRefs.length ? 'faint' : 'error'}>{textRefs.length ? textRefs.map((r) => refTitle(r.ref)).join('; ') + ` — тексти підставляться (${trName})` : 'Не розпізнано посилання'}</small>}
        </label>
        <label>
          <span>Дата</span>
          <input className="input" type="date" value={d.date} onChange={(e) => up({ date: e.target.value })} />
        </label>
        <label>
          <span>Місце</span>
          <input className="input" value={d.place} onChange={(e) => up({ place: e.target.value })} placeholder="Громада, подія" />
        </label>
      </div>
      <label className="sermon-f">
        <span>Головна думка — одним реченням</span>
        <input className="input" value={d.idea} onChange={(e) => up({ idea: e.target.value })} placeholder="Що слухач має запам’ятати?" />
      </label>
      <label className="sermon-f">
        <span>Вступ</span>
        <textarea className="input" rows={2} value={d.intro} onChange={(e) => up({ intro: e.target.value })} />
      </label>

      <div className="sermon-points">
        {d.points.map((p, i) => (
          <fieldset key={i} className="sermon-point">
            <legend>Пункт {i + 1}</legend>
            <div className="tool-bar">
              <input className="input grow" value={p.title} onChange={(e) => upPoint(i, { title: e.target.value })} placeholder="Назва пункту" />
              <input className="input" value={p.refs} onChange={(e) => upPoint(i, { refs: e.target.value })} placeholder="Тексти: Еф 2:8-9" />
              <button className="icon" title="Вище" onClick={() => move(i, -1)} disabled={!i}>
                <ArrowUp size={16} />
              </button>
              <button className="icon" title="Нижче" onClick={() => move(i, 1)} disabled={i === d.points.length - 1}>
                <ArrowDown size={16} />
              </button>
              <button className="icon" title="Прибрати" onClick={() => setD((x) => ({ ...x, points: x.points.filter((_, j) => j !== i) }))} disabled={d.points.length < 2}>
                <Trash2 size={16} />
              </button>
            </div>
            <textarea className="input" rows={3} value={p.text} onChange={(e) => upPoint(i, { text: e.target.value })} placeholder="Пояснення, застосування" />
          </fieldset>
        ))}
        <button className="btn ghost" onClick={() => setD((x) => ({ ...x, points: [...x.points, { title: '', refs: '', text: '' }] }))}>
          <Plus size={16} /> Ще пункт
        </button>
      </div>

      <label className="sermon-f">
        <span>Ілюстрації, історії</span>
        <textarea className="input" rows={2} value={d.illus} onChange={(e) => up({ illus: e.target.value })} />
      </label>
      <label className="sermon-f">
        <span>Заклик і застосування</span>
        <textarea className="input" rows={2} value={d.call} onChange={(e) => up({ call: e.target.value })} />
      </label>

      <div className="sermon-foot">
        <span className="faint small">
          <Clock size={14} /> {words} слів · ≈ {Math.max(0, Math.round(words / WPM))} хв мови без читання текстів
        </span>
        <button className="btn ghost" onClick={() => confirm('Очистити форму?') && setD(empty())}>
          Очистити
        </button>
        <button className="btn primary" onClick={() => void create()} disabled={busy || !d.theme.trim()}>
          {busy ? <BookOpen size={16} /> : <FilePlus size={16} />} {busy ? 'Підставляю тексти…' : 'Створити нотатку'}
        </button>
      </div>
      <p className="hint small">Нотатка ляже в папку «{DIR}». Відкрийте її в «Суфлері» — і проповідь буде великим шрифтом із таймером.</p>
    </div>
  )
}
