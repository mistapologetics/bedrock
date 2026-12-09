// Статистика письма: скільки слів і за які дні ви написали, серія днів поспіль, найпродуктивніший день.
// Рахується з історії змін нотаток на цьому пристрої — нічого не відправляється.
import { useEffect, useState } from 'react'
import { writingByDay } from '../data'
import { dayKey } from '../tasks'
import { isNote } from '../md'
import type { ToolCtx } from './registry'

const words = (t: string) => (t.match(/[\p{L}\p{N}'’-]+/gu) ?? []).length
const key = (d: Date) => dayKey(d)

export default function Stats(c: ToolCtx) {
  const [days, setDays] = useState<Map<string, number> | null>(null)
  useEffect(() => {
    let live = true
    void writingByDay(c.vault.name, c.index).then((m) => live && setDays(m))
    return () => void (live = false)
  }, [c.vault.name, c.index])

  const total = [...c.index].reduce((a, [p, t]) => a + (isNote(p) ? words(t) : 0), 0)
  const notes = c.files.filter(isNote).length
  if (!days) return <div className="tool"><p className="hint">Рахую…</p></div>

  const today = new Date()
  const last = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(today)
    d.setDate(d.getDate() - (29 - i))
    return { k: key(d), n: days.get(key(d)) ?? 0, d }
  })
  const max = Math.max(1, ...last.map((x) => x.n))
  let streak = 0
  for (let i = 0; ; i++) {
    const d = new Date(today)
    d.setDate(d.getDate() - i)
    if (days.get(key(d))) streak++
    else if (i > 0) break
    else continue
  }
  const week = last.slice(-7).reduce((a, x) => a + x.n, 0)
  const month = last.reduce((a, x) => a + x.n, 0)
  const best = [...days].sort((a, b) => b[1] - a[1])[0]

  return (
    <div className="tool stats">
      <div className="focus-day">
        <div><b>{days.get(key(today)) ?? 0}</b><span>слів сьогодні</span></div>
        <div><b>{week}</b><span>за 7 днів</span></div>
        <div><b>{month}</b><span>за 30 днів</span></div>
      </div>
      <div className="focus-day">
        <div><b>{streak}</b><span>днів поспіль</span></div>
        <div><b>{notes}</b><span>нотаток</span></div>
        <div><b>{total.toLocaleString('uk')}</b><span>слів усього</span></div>
      </div>
      <h4 className="look-h">Останні 30 днів</h4>
      <div className="bars" role="img" aria-label="Слів за день">
        {last.map((x) => <i key={x.k} title={`${x.k}: ${x.n}`} style={{ height: `${Math.max(3, (x.n / max) * 100)}%` }} className={x.n ? 'on' : ''} />)}
      </div>
      {best && <p className="faint small">Найпродуктивніший день — {best[0].split('-').reverse().join('.')}: {best[1]} слів.</p>}
      <p className="faint small">Лічильник слідкує за змінами, які ви робили в Бедроку на цьому пристрої (історія версій), тож до першого запису тут порожньо.</p>
    </div>
  )
}
