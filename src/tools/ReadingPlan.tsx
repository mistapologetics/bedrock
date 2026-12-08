// План читання Біблії. Сам план — звичайна нотатка зі списком днів («- [x] День 2 — Буття 4–6 ✅ 2026-12-06»),
// тож він синхронізується, видний в історії версій і його можна правити руками.
import { useMemo, useState } from 'react'
import { BookOpen, Check, Flame, Undo2 } from 'lucide-react'
import { CHAPTERS, bookName, verses } from '../bible'
import { splitFrontmatter, stringifyFrontmatter } from '../md'
import { dayKey } from '../tasks'
import type { ToolCtx } from './registry'

const PLANS = [
  { id: 'рік', name: 'Уся Біблія за рік', days: 365, from: 1, to: 66 },
  { id: 'нз-90', name: 'Новий Завіт за 90 днів', days: 90, from: 40, to: 66 },
  { id: 'євангелія-30', name: 'Євангелія за 30 днів', days: 30, from: 40, to: 43 },
]
const KEY = 'план-читання'
const DAY_LINE = /^- \[( |x|X)\] День (\d+) — (.+?)(?:\s+✅\s*(\d{4}-\d{2}-\d{2}))?\s*$/

/** Розділи книг from..to, рівномірно на N днів; суміжні розділи однієї книги — «Буття 1–3». */
export function makePlan(days: number, from: number, to: number) {
  const all: [number, number][] = []
  for (let b = from; b <= to; b++) for (let c = 1; c <= CHAPTERS[b - 1]; c++) all.push([b, c])
  const out: string[] = []
  for (let d = 0; d < days; d++) {
    const part = all.slice(Math.round((d * all.length) / days), Math.round(((d + 1) * all.length) / days))
    const books: string[] = []
    for (let i = 0; i < part.length; ) {
      let j = i
      while (j + 1 < part.length && part[j + 1][0] === part[i][0]) j++
      books.push(`${bookName(part[i][0])} ${part[i][1]}${j > i ? '–' + part[j][1] : ''}`)
      i = j + 1
    }
    out.push(books.join('; '))
  }
  return out
}

/** «Буття 1–3; Вихід 1» → список розділів */
function chaptersOf(text: string) {
  const out: { book: number; chapter: number }[] = []
  for (const part of text.split(';')) {
    const m = /^\s*(.+?)\s+(\d+)(?:–(\d+))?\s*$/.exec(part)
    if (!m) continue
    const book = Array.from({ length: 66 }, (_, i) => i + 1).find((b) => bookName(b) === m[1])
    if (!book) continue
    for (let c = Number(m[2]); c <= Number(m[3] ?? m[2]); c++) out.push({ book, chapter: c })
  }
  return out
}

type Day = { n: number; text: string; done: boolean; date?: string; line: number }

export default function ReadingPlan(c: ToolCtx) {
  const found = useMemo(() => [...c.index].find(([, md]) => md.startsWith('---') && splitFrontmatter(md).props.some((p) => p.key === KEY)), [c.index])
  const [choice, setChoice] = useState(PLANS[0].id)
  const [reading, setReading] = useState<{ title: string; book: number; chapter: number; verses: { verse: number; text: string }[] } | { error: string } | null>(null)

  if (!found) {
    const create = async () => {
      const plan = PLANS.find((p) => p.id === choice)!
      const days = makePlan(plan.days, plan.from, plan.to)
      const fm = stringifyFrontmatter([
        { key: KEY, value: plan.id },
        { key: 'початок', value: dayKey() },
      ])
      const text = `${fm}\n# ${plan.name}\n\n${days.map((d, i) => `- [ ] День ${i + 1} — ${d}`).join('\n')}\n`
      let path = `${plan.name}.md`
      for (let i = 2; c.files.includes(path); i++) path = `${plan.name} ${i}.md`
      await c.write(path, text)
      c.say('План створено — це нотатка, її можна відкрити й правити', path)
    }
    return (
      <div className="tool plan">
        <p className="hint">Виберіть план. Він стане нотаткою зі списком днів — позначки синхронізуються між пристроями.</p>
        <div className="plan-choice">
          {PLANS.map((p) => (
            <label key={p.id} className={choice === p.id ? 'on' : ''}>
              <input type="radio" name="plan" checked={choice === p.id} onChange={() => setChoice(p.id)} />
              <b>{p.name}</b>
              <small>
                {p.days} днів · ~{Math.round(CHAPTERS.slice(p.from - 1, p.to).reduce((a, b) => a + b, 0) / p.days)} розд. на день
              </small>
            </label>
          ))}
        </div>
        <button className="btn primary big wide" onClick={create}>
          <BookOpen size={17} /> Почати сьогодні
        </button>
      </div>
    )
  }

  const [path, md] = found
  const { props } = splitFrontmatter(md)
  const start = props.find((p) => p.key === 'початок')?.value ?? dayKey()
  const lines = md.split('\n')
  const days: Day[] = []
  lines.forEach((l, line) => {
    const m = DAY_LINE.exec(l)
    if (m) days.push({ n: Number(m[2]), text: m[3], done: m[1] !== ' ', date: m[4], line })
  })
  const doneCount = days.filter((d) => d.done).length
  const nextDay = days.find((d) => !d.done)
  const [y, mo, da] = start.split('-').map(Number)
  const dayNo = Math.floor((Date.now() - new Date(y, mo - 1, da).getTime()) / 86400_000) + 1
  const behind = nextDay ? Math.max(0, dayNo - nextDay.n) : 0
  const dates = new Set(days.map((d) => d.date).filter(Boolean))
  let streak = 0
  for (let t = Date.now() - (dates.has(dayKey()) ? 0 : 86400_000); dates.has(dayKey(new Date(t))); t -= 86400_000) streak++
  const todayDone = dates.has(dayKey())

  const mark = async (d: Day, done: boolean) => {
    const next = [...lines]
    next[d.line] = `- [${done ? 'x' : ' '}] День ${d.n} — ${d.text}${done ? ` ✅ ${dayKey()}` : ''}`
    await c.write(path, next.join('\n'))
  }
  const read = async (ch: { book: number; chapter: number }) => {
    const title = `${bookName(ch.book)} ${ch.chapter}`
    setReading({ title, ...ch, verses: [] })
    try {
      const v = await verses(c.bibleTr, { book: ch.book, chapter: ch.chapter, verses: Array.from({ length: 180 }, (_, i) => i + 1), label: title })
      setReading({ title, ...ch, verses: v })
    } catch (e) {
      setReading({ error: (e as Error).message })
    }
  }
  const last = [...days].reverse().find((d) => d.done)

  return (
    <div className="tool plan">
      <div className="plan-stats">
        <div>
          <b>{doneCount && doneCount * 100 < days.length ? '<1' : Math.round((doneCount / Math.max(1, days.length)) * 100)}%</b>
          <small>
            {doneCount} з {days.length} днів
          </small>
        </div>
        <div className={streak ? 'hot' : ''}>
          <b>
            <Flame size={18} /> {streak}
          </b>
          <small>{streak === 1 ? 'день поспіль' : 'днів поспіль'}</small>
        </div>
        <div>
          <b>{behind ? `−${behind}` : '✓'}</b>
          <small>{behind ? 'днів позаду' : 'за графіком'}</small>
        </div>
      </div>
      <div className="plan-bar">
        <i style={{ width: `${(doneCount / Math.max(1, days.length)) * 100}%` }} />
      </div>
      {nextDay ? (
        <section className="plan-today">
          <h4>
            {todayDone ? 'Наступне читання' : 'Сьогодні'} · День {nextDay.n}
          </h4>
          <div className="chips">
            {chaptersOf(nextDay.text).map((ch) => (
              <button key={ch.book + ':' + ch.chapter} className="chip" onClick={() => void read(ch)}>
                {bookName(ch.book)} {ch.chapter}
              </button>
            ))}
          </div>
          <div className="row-btns">
            <button className="btn primary" onClick={() => void mark(nextDay, true)}>
              <Check size={17} /> Прочитано
            </button>
            {last && (
              <button className="btn ghost" onClick={() => void mark(last, false)} title={`Зняти позначку з дня ${last.n}`}>
                <Undo2 size={16} /> Скасувати день {last.n}
              </button>
            )}
          </div>
        </section>
      ) : (
        <div className="tool-empty">
          <b>План завершено!</b>
        </div>
      )}
      {reading && (
        <article className="plan-read">
          {'error' in reading ? (
            <p className="error">{reading.error}</p>
          ) : (
            <>
              <h3 className="plan-read-head">
                {reading.title}
                {c.hasTool('bibleside') && (
                  <button className="btn ghost small" onClick={() => c.openTool('bibleside', `${reading.book}:${reading.chapter}`)}>
                    <BookOpen size={15} /> Біблія поруч
                  </button>
                )}
              </h3>
              {!reading.verses.length ? (
                <p className="faint">…</p>
              ) : (
                <p>
                  {reading.verses.map((v) => (
                    <span key={v.verse}>
                      <sup>{v.verse}</sup> {v.text}{' '}
                    </span>
                  ))}
                </p>
              )}
            </>
          )}
        </article>
      )}
      <p className="faint small">
        План — нотатка «
        <button className="linkish" onClick={() => c.open(path)}>
          {path.replace(/\.md$/, '')}
        </button>
        ». Щоб почати інший, перейменуйте або видаліть її.
      </p>
    </div>
  )
}
