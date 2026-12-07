// Щоденник: календар місяця з днями, коли є запис («Щоденник/РРРР-ММ-ДД.md» — ті самі нотатки дня,
// що й у швидкому записі з огляду), серія днів поспіль і «цього дня» в минулі місяці й роки.
import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Flame, PenLine } from 'lucide-react'
import { dayKey } from '../tasks'
import { fill, TEMPLATES } from '../templates'
import { splitFrontmatter } from '../md'
import type { ToolCtx } from './registry'

const DIR = 'Щоденник'
const DAY = 86400_000
const MONTHS = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень']
const WD = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд']
const pathOf = (key: string) => `${DIR}/${key}.md`
const preview = (md: string) => {
  const t = splitFrontmatter(md)
    .body.replace(/^\*\*Дата:\*\*.*$/m, '')
    .replace(/^#{1,6}\s+(Що сьогодні|Думки|Плани)\s*$/gm, '')
    .replace(/^- \[ \] Справа$/m, '')
    .replace(/#щоденник/g, '')
    .replace(/[#*_>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return t.length > 140 ? t.slice(0, 140) + '…' : t
}

export default function Journal(c: ToolCtx) {
  const days = useMemo(() => {
    const m = new Map<string, string>()
    for (const f of c.files) {
      // нотатки дня з будь-якої папки (після імпорту з Obsidian вони лежать глибше); свої — першими
      const k = /(?:^|\/)(\d{4}-\d{2}-\d{2})\.md$/.exec(f)?.[1]
      if (k && (!m.has(k) || f.startsWith(DIR + '/'))) m.set(k, f)
    }
    return m
  }, [c.files])
  const today = dayKey()
  const [month, setMonth] = useState(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), 1)
  })

  const streak = useMemo(() => {
    let n = 0
    for (let t = Date.now() - (days.has(today) ? 0 : DAY); days.has(dayKey(new Date(t))); t -= DAY) n++
    return n
  }, [days, today])

  const cells = useMemo(() => {
    const first = (month.getDay() + 6) % 7
    const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
    return [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => dayKey(new Date(month.getFullYear(), month.getMonth(), i + 1)))]
  }, [month])
  const inMonth = cells.filter((k) => k && days.has(k)).length

  // цього дня: той самий день місяця в попередні місяці й роки
  const onThisDay = useMemo(() => {
    const dd = today.slice(8)
    const md = today.slice(5)
    return [...days.keys()]
      .filter((k) => k !== today && (k.slice(5) === md || k.slice(8) === dd))
      .sort()
      .reverse()
      .slice(0, 6)
  }, [days, today])

  const openDay = async (key: string) => {
    const path = days.get(key) ?? pathOf(key)
    if (!days.has(key)) await c.write(path, fill(TEMPLATES.find((t) => t.id === 'daily')!, key))
    c.open(path)
  }
  const label = (k: string) => new Date(k + 'T12:00').toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'short' })

  return (
    <div className="tool journal">
      <div className="tool-bar">
        <button className="btn primary" onClick={() => void openDay(today)}>
          <PenLine size={16} /> {days.has(today) ? 'Відкрити сьогоднішній запис' : 'Написати про сьогодні'}
        </button>
        <span className="journal-streak" title="Днів поспіль із записом">
          <Flame size={16} /> {streak} {streak === 1 ? 'день' : streak >= 2 && streak <= 4 ? 'дні' : 'днів'} поспіль
        </span>
        <span className="faint small">Усього записів: {days.size}</span>
      </div>

      <div className="journal-cal">
        <header>
          <button className="icon" title="Попередній місяць" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}>
            <ChevronLeft size={18} />
          </button>
          <b>
            {MONTHS[month.getMonth()]} {month.getFullYear()}
          </b>
          <span className="faint small">записів: {inMonth}</span>
          <button className="icon" title="Наступний місяць" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}>
            <ChevronRight size={18} />
          </button>
        </header>
        <div className="journal-grid">
          {WD.map((w) => (
            <span key={w} className="journal-wd">
              {w}
            </span>
          ))}
          {cells.map((k, i) =>
            k ? (
              <button key={k} className={`journal-day ${days.has(k) ? 'has' : ''} ${k === today ? 'today' : ''}`} title={days.has(k) ? preview(c.index.get(days.get(k)!) ?? '') || label(k) : `${label(k)} — створити запис`} onClick={() => void openDay(k)} disabled={k > today}>
                {Number(k.slice(8))}
              </button>
            ) : (
              <span key={'e' + i} />
            ),
          )}
        </div>
      </div>

      {onThisDay.length > 0 && (
        <section>
          <h4 className="dict-sub">Цього дня раніше</h4>
          <ul className="tool-list">
            {onThisDay.map((k) => (
              <li key={k}>
                <button onClick={() => c.open(days.get(k)!)}>
                  <b>{label(k)}</b>
                  <span className="faint small journal-snip">{preview(c.index.get(days.get(k)!) ?? '')}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
