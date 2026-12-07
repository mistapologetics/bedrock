// Завдання з усіх нотаток: кожен рядок «- [ ] …» у сейфі, з датою (📅) чи без, в одному списку.
// Позначка тут — це позначка в самій нотатці, тож в Obsidian і на інших пристроях вона та сама.
import { useMemo, useState } from 'react'
import { FileText, Plus } from 'lucide-react'
import { dayKey, reminderText, toggleTask } from '../tasks'
import { isNote, stem } from '../md'
import type { ToolCtx } from './registry'

type Item = { path: string; line: number; text: string; done: boolean; date: string; time?: string }
type Filter = 'open' | 'today' | 'dated' | 'nodate' | 'done'
const FILTERS: [Filter, string][] = [
  ['open', 'Відкриті'],
  ['today', 'Сьогодні й прострочені'],
  ['dated', 'З датою'],
  ['nodate', 'Без дати'],
  ['done', 'Виконані'],
]
const TASK = /^\s*[-*+]\s+\[( |x|X)\]\s+(.*)$/
const WHEN = /\s*📅\s*(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}):(\d{2}))?/u
const FILE = 'Завдання.md'

function allTasks(index: Map<string, string>): Item[] {
  const out: Item[] = []
  for (const [path, md] of index) {
    if (!isNote(path) || !md.includes('[')) continue
    let fence = false
    md.split('\n').forEach((raw, line) => {
      if (/^\s*```/.test(raw)) fence = !fence
      const t = !fence && TASK.exec(raw)
      if (!t) return
      const w = WHEN.exec(t[2])
      out.push({
        path,
        line,
        text: t[2].replace(WHEN, '').replace(/\\/g, '').trim() || 'Без назви',
        done: t[1] !== ' ',
        date: w?.[1] ?? '',
        time: w?.[2] ? `${w[2].padStart(2, '0')}:${w[3]}` : undefined,
      })
    })
  }
  return out
}

export default function Tasks(c: ToolCtx) {
  const all = useMemo(() => allTasks(c.index), [c.index])
  const [filter, setFilter] = useState<Filter>('open')
  const [text, setText] = useState('')
  const [date, setDate] = useState('')
  const [q, setQ] = useState('')
  const today = dayKey()

  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return all
      .filter((t) => {
        if (s && !t.text.toLowerCase().includes(s) && !stem(t.path).toLowerCase().includes(s)) return false
        if (filter === 'done') return t.done
        if (t.done) return false
        if (filter === 'today') return !!t.date && t.date <= today
        if (filter === 'dated') return !!t.date
        if (filter === 'nodate') return !t.date
        return true
      })
      .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.path.localeCompare(b.path, 'uk') || a.line - b.line)
  }, [all, filter, q, today])

  // групи за нотатками — так видно, звідки завдання
  const groups = useMemo(() => {
    const m = new Map<string, Item[]>()
    for (const t of list) (m.get(t.path) ?? m.set(t.path, []).get(t.path)!).push(t)
    return [...m]
  }, [list])

  const toggle = async (t: Item) => {
    const md = await c.read(t.path)
    if (!TASK.test(md.split('\n')[t.line] ?? '')) return c.say('Нотатка змінилася — оновіть список')
    await c.write(t.path, toggleTask(md, t.line))
  }
  const add = async () => {
    const s = text.trim()
    if (!s) return
    await c.append(FILE, `- [ ] ${s}${date ? reminderText(date) : ''}`)
    setText('')
    setDate('')
    c.say('Додано в «Завдання»', FILE)
  }
  const count = (f: Filter) =>
    all.filter((t) => (f === 'done' ? t.done : !t.done && (f === 'open' || (f === 'today' ? !!t.date && t.date <= today : f === 'dated' ? !!t.date : !t.date)))).length
  const due = (t: Item) => {
    if (!t.date) return null
    const late = !t.done && t.date < today
    const label = t.date === today ? 'сьогодні' : new Date(t.date + 'T12:00').toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' })
    return <span className={`task-due ${late ? 'late' : t.date === today ? 'now' : ''}`}>{label + (t.time ? ', ' + t.time : '')}</span>
  }

  return (
    <div className="tool tasks-tool">
      <form className="tool-bar" onSubmit={(e) => (e.preventDefault(), void add())}>
        <input className="input grow" value={text} onChange={(e) => setText(e.target.value)} placeholder="Нове завдання…" />
        <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Дата" />
        <button className="btn primary" disabled={!text.trim()}>
          <Plus size={16} /> Додати
        </button>
      </form>
      <div className="dict-chips">
        {FILTERS.map(([f, label]) => (
          <button key={f} className={`dict-chip ${filter === f ? 'on' : ''}`} onClick={() => setFilter(f)}>
            {label} <span className="faint">{count(f)}</span>
          </button>
        ))}
      </div>
      {all.length > 8 && <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Пошук завдань" />}
      {!all.length && (
        <p className="hint">
          Завдання — це рядок «- [ ] …» у будь-якій нотатці. Додайте «📅 2026-12-24», щоб воно мало дату. Нові завдання звідси йдуть у нотатку «Завдання».
        </p>
      )}
      {!!all.length && !list.length && <p className="hint">Тут порожньо.</p>}
      {groups.map(([path, items]) => (
        <section key={path} className="task-group">
          <button className="linkish small task-note" onClick={() => c.open(path)}>
            <FileText size={13} /> {stem(path)}
          </button>
          <ul className="task-items">
            {items.map((t) => (
              <li key={t.line} className={t.done ? 'done' : ''}>
                <label>
                  <input type="checkbox" checked={t.done} onChange={() => void toggle(t)} />
                  <span>{t.text}</span>
                </label>
                {due(t)}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
