// Картки для повторення: рядок «Питання :: Відповідь» у будь-якій нотатці.
// Інтервали — спрощений SM-2. Прогрес зберігається на пристрої (нотатки не засмічуються службовими позначками).
import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, RotateCcw } from 'lucide-react'
import { createStore, get, set } from 'idb-keyval'
import { stem } from '../md'
import { GLOSSARY_FILE, parseGlossary } from '../glossary'
import type { ToolCtx } from './registry'

type Card = { id: string; q: string; a: string; path: string }
type Memo = { due: number; ivl: number; ease: number; reps: number }

const CARD = /^\s*(?:[-*+]\s+)?(.+?)\s+::\s+(.+?)\s*$/
const DAY = 86400_000
const store = createStore('bedrock-cards', 'memo')
const plain = (s: string) => s.replace(/\*\*|__|`|\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a?: string, b?: string) => b ?? a ?? '')

function hash(s: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return (h >>> 0).toString(36)
}

export function findCards(index: Map<string, string>) {
  const out: Card[] = []
  for (const [path, md] of index) {
    if (!md.includes('::')) continue
    let fence = false
    for (const line of md.split('\n')) {
      if (/^\s*```/.test(line)) fence = !fence
      const m = !fence && CARD.exec(line)
      if (m) out.push({ id: hash(path + '\u0000' + m[1]), q: plain(m[1]), a: plain(m[2]), path })
    }
  }
  return out
}

// Оцінка: 0 — не пам'ятаю, 1 — важко, 2 — добре, 3 — легко
function next(m: Memo | undefined, grade: number): Memo {
  const now = Date.now()
  const prev = m ?? { due: now, ivl: 0, ease: 2.5, reps: 0 }
  if (grade === 0) return { due: now + 10 * 60_000, ivl: 0, ease: Math.max(1.3, prev.ease - 0.2), reps: 0 }
  const ease = Math.max(1.3, prev.ease + [0, -0.15, 0, 0.15][grade])
  const ivl = prev.reps === 0 ? [0, 1, 1, 3][grade] : prev.reps === 1 ? [0, 3, 4, 7][grade] : Math.round(prev.ivl * (grade === 1 ? 1.2 : grade === 3 ? ease * 1.3 : ease))
  return { due: now + ivl * DAY, ivl, ease, reps: prev.reps + 1 }
}
const when = (m: Memo, g: number) => {
  const d = next(m, g)
  if (d.ivl === 0) return '10 хв'
  return d.ivl < 30 ? `${d.ivl} дн` : d.ivl < 365 ? `${Math.round(d.ivl / 30)} міс` : `${(d.ivl / 365).toFixed(1)} р`
}

export default function Flashcards(c: ToolCtx) {
  // терміни з «Глосарію» (якщо модуль увімкнено) — окрема колода: термін → пояснення
  const withGloss = c.hasTool('glossary')
  const cards = useMemo(() => {
    const list = findCards(c.index)
    const gloss = withGloss ? c.index.get(GLOSSARY_FILE) : undefined
    if (gloss)
      for (const t of parseGlossary(gloss))
        if (t.def && !list.some((x) => x.path === GLOSSARY_FILE && x.q === plain(t.term)))
          list.push({ id: hash(GLOSSARY_FILE + '\u0000' + t.term), q: plain(t.term), a: plain(t.def), path: GLOSSARY_FILE })
    return list
  }, [c.index, withGloss])
  const key = `memo:${c.vault.name}`
  const [memo, setMemo] = useState<Record<string, Memo> | null>(null)
  const [deck, setDeck] = useState<string | null>(null) // шлях нотатки або '*' — усі
  const [queue, setQueue] = useState<Card[]>([])
  const [shown, setShown] = useState(false)
  const [done, setDone] = useState(0)

  useEffect(() => {
    void get<Record<string, Memo>>(key, store).then((m) => setMemo(m ?? {}))
  }, [key])

  const decks = useMemo(() => {
    const now = Date.now()
    const m = new Map<string, { total: number; due: number }>()
    for (const k of cards) {
      const d = m.get(k.path) ?? { total: 0, due: 0 }
      d.total++
      if (!memo?.[k.id] || memo[k.id].due <= now) d.due++
      m.set(k.path, d)
    }
    return [...m].sort((a, b) => b[1].due - a[1].due || stem(a[0]).localeCompare(stem(b[0]), 'uk'))
  }, [cards, memo])
  const totalDue = decks.reduce((s, [, d]) => s + d.due, 0)

  const start = (path: string) => {
    const now = Date.now()
    const due = cards.filter((k) => (path === '*' || k.path === path) && (!memo?.[k.id] || memo[k.id].due <= now))
    // нові й прострочені впереміш, але спершу ті, що давно чекають
    due.sort((a, b) => (memo?.[a.id]?.due ?? 0) - (memo?.[b.id]?.due ?? 0) || Math.random() - 0.5)
    setDeck(path)
    setQueue(due.slice(0, 100))
    setShown(false)
    setDone(0)
  }
  const grade = (g: number) => {
    const card = queue[0]
    if (!card || !memo) return
    const m = next(memo[card.id], g)
    const all = { ...memo, [card.id]: m }
    setMemo(all)
    void set(key, all, store)
    setQueue((q) => (g === 0 ? [...q.slice(1), q[0]] : q.slice(1)))
    if (g > 0) setDone((x) => x + 1)
    setShown(false)
  }

  useEffect(() => {
    if (!deck) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,textarea')) return
      if (e.key === ' ' || e.key === 'Enter') (e.preventDefault(), setShown(true))
      else if (shown && ['1', '2', '3', '4'].includes(e.key)) grade(Number(e.key) - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!memo) return <p className="hint">…</p>

  if (deck) {
    const card = queue[0]
    return (
      <div className="tool cards">
        <div className="tool-bar">
          <button className="btn ghost" onClick={() => setDeck(null)}>
            <ArrowLeft size={16} /> Колоди
          </button>
          <span className="grow" />
          <span className="faint small">
            {done} повторено · лишилось {queue.length}
          </span>
        </div>
        {!card ? (
          <div className="tool-empty">
            <b>На сьогодні все</b>
            <p className="hint">Наступні картки з’являться, коли настане їхній час.</p>
            <button className="btn" onClick={() => setDeck(null)}>
              До колод
            </button>
          </div>
        ) : (
          <>
            <div className={`flash ${shown ? 'shown' : ''}`} onClick={() => setShown(true)}>
              <small>{stem(card.path)}</small>
              <p className="flash-q">{card.q}</p>
              {shown ? <p className="flash-a">{card.a}</p> : <p className="faint small">Натисніть або «Пробіл», щоб побачити відповідь</p>}
            </div>
            {shown && (
              <div className="grades">
                {['Не пам’ятаю', 'Важко', 'Добре', 'Легко'].map((t, g) => (
                  <button key={t} className={`btn ${g === 2 ? 'primary' : ''}`} onClick={() => grade(g)}>
                    {t}
                    <small>{when(memo[card.id] ?? { due: 0, ivl: 0, ease: 2.5, reps: 0 }, g)}</small>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    )
  }

  return (
    <div className="tool cards">
      {!cards.length ? (
        <div className="tool-empty">
          <b>Карток ще немає</b>
          <p className="hint">
            Напишіть у будь-якій нотатці рядок <code>Столиця Франції :: Париж</code> — ліворуч питання, праворуч відповідь. Кожна нотатка з такими рядками стає колодою.
          </p>
        </div>
      ) : (
        <>
          <button className="btn primary big wide" disabled={!totalDue} onClick={() => start('*')}>
            <RotateCcw size={17} /> {totalDue ? `Повторити все (${totalDue})` : 'На сьогодні все повторено'}
          </button>
          <ul className="tool-list">
            {decks.map(([path, d]) => (
              <li key={path}>
                <button onClick={() => (d.due ? start(path) : c.open(path))}>
                  <b>{stem(path)}</b>
                  <span className="faint small">
                    {d.total} {d.total === 1 ? 'картка' : d.total < 5 ? 'картки' : 'карток'}
                  </span>
                  <span className={`count ${d.due ? 'on' : ''}`}>{d.due || '✓'}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="hint small">Прогрес повторення зберігається на цьому пристрої.</p>
        </>
      )}
    </div>
  )
}
