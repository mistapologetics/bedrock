// Звички: позначки по днях, серії, карта за 12 тижнів. Дані — у нотатці «Звички.md»
// («## Назва» і під нею дати через кому), тож синхронізуються й читаються без Бедрока.
import { useMemo, useState } from 'react'
import { Flame, Plus, Trash2 } from 'lucide-react'
import { dayKey } from '../tasks'
import type { ToolCtx } from './registry'

const FILE = 'Звички.md'
type Habit = { name: string; days: Set<string> }
const DAY = 86400_000
const WD = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']

export function parseHabits(md: string): Habit[] {
  const out: Habit[] = []
  for (const line of md.split('\n')) {
    const h = /^##\s+(.+?)\s*$/.exec(line)
    if (h) out.push({ name: h[1], days: new Set() })
    else if (out.length) for (const d of line.match(/\d{4}-\d{2}-\d{2}/g) ?? []) out[out.length - 1].days.add(d)
  }
  return out
}
const render = (hs: Habit[]) =>
  `# Звички\n\nЦю нотатку веде модуль «Звички»: під кожною назвою — дні, коли звичку виконано.\n\n` +
  hs.map((h) => `## ${h.name}\n${[...h.days].sort().join(', ')}\n`).join('\n')

const streakOf = (h: Habit) => {
  let n = 0
  for (let t = Date.now() - (h.days.has(dayKey()) ? 0 : DAY); h.days.has(dayKey(new Date(t))); t -= DAY) n++
  return n
}

export default function Habits(c: ToolCtx) {
  const path = c.files.find((f) => f === FILE) ?? FILE
  const habits = useMemo(() => parseHabits(c.index.get(path) ?? ''), [c.index, path])
  const [name, setName] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const save = (hs: Habit[]) => c.write(path, render(hs))

  const week = Array.from({ length: 7 }, (_, i) => new Date(Date.now() - (6 - i) * DAY))
  const toggle = (h: Habit, d: string) => {
    const days = new Set(h.days)
    if (days.has(d)) days.delete(d)
    else days.add(d)
    void save(habits.map((x) => (x.name === h.name ? { ...x, days } : x)))
  }
  const add = () => {
    const n = name.trim().replace(/^#+\s*/, '')
    if (!n || habits.some((h) => h.name === n)) return
    void save([...habits, { name: n, days: new Set() }])
    setName('')
  }
  const remove = (h: Habit) => {
    if (confirm(`Видалити звичку «${h.name}» разом з усіма позначками? (Попередня версія лишиться в історії нотатки.)`)) void save(habits.filter((x) => x.name !== h.name))
  }

  return (
    <div className="tool habits">
      {habits.length > 0 && (
        <div className="hab-table">
          <div className="hab-row hab-head">
            <span />
            {week.map((d) => (
              <span key={d.toISOString()} className={dayKey(d) === dayKey() ? 'today' : ''}>
                {WD[d.getDay()]}
                <small>{d.getDate()}</small>
              </span>
            ))}
            <span />
          </div>
          {habits.map((h) => {
            const s = streakOf(h)
            return (
              <div key={h.name}>
                <div className="hab-row">
                  <button className="hab-name" onClick={() => setOpen(open === h.name ? null : h.name)} title="Показати карту">
                    {h.name}
                  </button>
                  {week.map((d) => {
                    const k = dayKey(d)
                    return <button key={k} className={`hab-tick ${h.days.has(k) ? 'on' : ''}`} aria-pressed={h.days.has(k)} aria-label={`${h.name}, ${k}`} onClick={() => toggle(h, k)} />
                  })}
                  <span className={`hab-streak ${s ? 'on' : ''}`} title="Днів поспіль">
                    <Flame size={14} /> {s}
                  </span>
                </div>
                {open === h.name && (
                  <div className="hab-more">
                    <div className="hab-map">
                      {Array.from({ length: 84 }, (_, i) => {
                        const d = new Date(Date.now() - (83 - i) * DAY)
                        return <i key={i} className={h.days.has(dayKey(d)) ? 'on' : ''} title={dayKey(d)} />
                      })}
                    </div>
                    <span className="faint small">
                      За 12 тижнів: {Array.from({ length: 84 }, (_, i) => dayKey(new Date(Date.now() - i * DAY))).filter((k) => h.days.has(k)).length} з 84 днів · усього {h.days.size}
                    </span>
                    <button className="btn ghost" onClick={() => remove(h)}>
                      <Trash2 size={15} /> Видалити
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
      {!habits.length && <p className="hint">Додайте першу звичку — наприклад, «Читати Біблію», «Прогулянка», «Без телефона після 22:00».</p>}
      <form className="tool-bar" onSubmit={(e) => (e.preventDefault(), add())}>
        <input className="input grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="Нова звичка" maxLength={60} />
        <button className="btn" disabled={!name.trim()}>
          <Plus size={16} /> Додати
        </button>
      </form>
    </div>
  )
}
