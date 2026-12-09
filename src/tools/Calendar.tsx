// Календар: нотатки з датою (у назві чи у властивостях «дата», «створено») і завдання з 📅 — на одній сітці місяця.
import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, FilePlus } from 'lucide-react'
import { dayKey, findTasks } from '../tasks'
import { isNote, splitFrontmatter, stem } from '../md'
import type { ToolCtx } from './registry'

const MONTHS = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень']
const WD = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'нд']
const DATE_PROPS = /^(дата|date|створено|created|due|початок|термін)$/i
const ISO = /(\d{4})-(\d{2})-(\d{2})/
type Item = { kind: 'note' | 'task'; path: string; label: string; done?: boolean; time?: string }

export default function Calendar(c: ToolCtx) {
  const now = new Date()
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() })
  const [day, setDay] = useState(dayKey())

  const byDay = useMemo(() => {
    const map = new Map<string, Item[]>()
    const add = (k: string, it: Item) => map.set(k, [...(map.get(k) ?? []), it])
    for (const [path, md] of c.index) {
      if (!isNote(path)) continue
      const days = new Set<string>()
      const inName = ISO.exec(stem(path))
      if (inName) days.add(inName[0])
      for (const p of splitFrontmatter(md).props) {
        const m = DATE_PROPS.test(p.key) && ISO.exec(p.value)
        if (m) days.add(m[0])
      }
      for (const d of days) add(d, { kind: 'note', path, label: stem(path) })
    }
    for (const t of findTasks(c.index)) add(t.date, { kind: 'task', path: t.path, label: t.text, done: t.done, time: t.time })
    return map
  }, [c.index])

  const first = new Date(ym.y, ym.m, 1)
  const lead = (first.getDay() + 6) % 7
  const total = new Date(ym.y, ym.m + 1, 0).getDate()
  const cells = Array.from({ length: Math.ceil((lead + total) / 7) * 7 }, (_, i) => (i < lead || i >= lead + total ? null : i - lead + 1))
  const key = (d: number) => `${ym.y}-${String(ym.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  const move = (n: number) => setYm((v) => ({ y: v.y + Math.floor((v.m + n) / 12), m: (v.m + n + 12) % 12 }))
  const items = byDay.get(day) ?? []
  const path = `Щоденник/${day}.md`
  const create = async () => {
    if (!c.files.includes(path)) await c.write(path, `---\nдата: ${day}\n---\n\n# ${day.split('-').reverse().join('.')}\n\n`)
    c.open(path)
  }

  return (
    <div className="tool calendar">
      <div className="tool-bar">
        <button className="btn" onClick={() => move(-1)} aria-label="Попередній місяць"><ChevronLeft size={16} /></button>
        <b className="grow center">{MONTHS[ym.m]} {ym.y}</b>
        <button className="btn" onClick={() => move(1)} aria-label="Наступний місяць"><ChevronRight size={16} /></button>
        <button className="btn" onClick={() => (setYm({ y: now.getFullYear(), m: now.getMonth() }), setDay(dayKey()))}>Сьогодні</button>
      </div>
      <div className="cal-grid">
        {WD.map((w) => <span key={w} className="cal-wd">{w}</span>)}
        {cells.map((d, i) =>
          d === null ? <span key={i} /> : (
            <button key={i} className={`cal-day ${key(d) === day ? 'sel' : ''} ${key(d) === dayKey() ? 'today' : ''}`} onClick={() => setDay(key(d))}>
              {d}
              {!!byDay.get(key(d))?.length && <i>{Math.min(byDay.get(key(d))!.length, 9)}</i>}
            </button>
          ),
        )}
      </div>
      <h4 className="look-h">{day.split('-').reverse().join('.')}</h4>
      <div className="list">
        {items.map((it, i) => (
          <button key={i} className="list-row" onClick={() => c.open(it.path)}>
            <span className="list-name">{it.kind === 'task' ? (it.done ? '☑ ' : '☐ ') : ''}{it.label}{it.time ? ` · ${it.time}` : ''}</span>
            <span className="list-hint">{it.kind === 'task' ? stem(it.path) : ''}</span>
          </button>
        ))}
        {!items.length && <p className="faint small">На цей день нічого немає.</p>}
      </div>
      <button className="btn" onClick={() => void create()}><FilePlus size={16} /> {c.files.includes(path) ? 'Відкрити нотатку дня' : 'Нотатка на цей день'}</button>
    </div>
  )
}
