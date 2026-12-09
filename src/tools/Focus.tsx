// Таймер фокусу: робочі проміжки й перерви (за замовчуванням 25 + 5), слова, написані за сесію, і підсумок дня.
import { useEffect, useRef, useState } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import { dayKey } from '../tasks'
import type { ToolCtx } from './registry'

const KEY = 'bedrock.focus'
type Log = Record<string, { sessions: number; minutes: number; words: number }>
const load = (): Log => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}')
  } catch {
    return {}
  }
}
const words = (t: string) => (t.match(/[\p{L}\p{N}'’-]+/gu) ?? []).length
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

function beep() {
  try {
    const a = new AudioContext()
    for (const [i, f] of [660, 880, 660].entries()) {
      const o = a.createOscillator()
      const g = a.createGain()
      o.frequency.value = f
      g.gain.value = 0.08
      o.connect(g).connect(a.destination)
      o.start(a.currentTime + i * 0.25)
      o.stop(a.currentTime + i * 0.25 + 0.18)
    }
    setTimeout(() => void a.close(), 1500)
  } catch {
    /* без звуку */
  }
}

export default function Focus(c: ToolCtx) {
  const [work, setWork] = useState(25)
  const [rest, setRest] = useState(5)
  const [phase, setPhase] = useState<'work' | 'rest'>('work')
  const [left, setLeft] = useState(25 * 60)
  const [on, setOn] = useState(false)
  const [log, setLog] = useState<Log>(load)
  const [wrote, setWrote] = useState(0)
  const start = useRef<number | null>(null) // слів у нотатці на початку сесії
  const note = c.note
  const end = useRef(0)

  const today = dayKey()
  const day = log[today] ?? { sessions: 0, minutes: 0, words: 0 }
  const save = (next: Log) => (setLog(next), localStorage.setItem(KEY, JSON.stringify(next)))

  // слова: порівнюємо нотатку з тим, що було на початку
  useEffect(() => {
    if (!on || phase !== 'work' || !note) return
    const t = setInterval(() => void c.read(note).then((x) => {
      if (start.current === null) start.current = words(x)
      setWrote(Math.max(0, words(x) - start.current))
    }), 4000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, phase, note])

  useEffect(() => {
    if (!on) return
    const t = setInterval(() => {
      const s = Math.max(0, Math.round((end.current - Date.now()) / 1000))
      setLeft(s)
      if (s > 0) return
      beep()
      if (phase === 'work') {
        const d = log[today] ?? { sessions: 0, minutes: 0, words: 0 }
        save({ ...log, [today]: { sessions: d.sessions + 1, minutes: d.minutes + work, words: d.words + wrote } })
        c.say(`Сесію завершено: ${wrote} слів. Перерва ${rest} хв.`)
        setPhase('rest')
        end.current = Date.now() + rest * 60_000
        setLeft(rest * 60)
      } else {
        setPhase('work')
        start.current = null
        setWrote(0)
        end.current = Date.now() + work * 60_000
        setLeft(work * 60)
      }
    }, 500)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, phase, log, wrote, work, rest])

  const toggle = () => {
    if (!on) end.current = Date.now() + left * 1000
    setOn(!on)
  }
  const reset = () => (setOn(false), setPhase('work'), setLeft(work * 60), (start.current = null), setWrote(0))
  const total = (phase === 'work' ? work : rest) * 60

  return (
    <div className="tool focus">
      <div className={`focus-clock ${phase}`}>
        <svg viewBox="0 0 120 120" aria-hidden>
          <circle cx="60" cy="60" r="54" className="bg" />
          <circle cx="60" cy="60" r="54" className="fg" style={{ strokeDasharray: 339.3, strokeDashoffset: 339.3 * (1 - left / total) }} />
        </svg>
        <div className="focus-time">
          <b>{mmss(left)}</b>
          <span>{phase === 'work' ? 'працюємо' : 'перерва'}</span>
        </div>
      </div>
      <div className="tool-bar center">
        <button className="btn primary" onClick={toggle}>
          {on ? <><Pause size={16} /> Пауза</> : <><Play size={16} /> {left === total ? 'Почати' : 'Далі'}</>}
        </button>
        <button className="btn" onClick={reset} aria-label="Скинути"><RotateCcw size={16} /></button>
      </div>
      <div className="tool-bar center">
        <label className="small muted">Робота, хв <input className="input num" type="number" min={1} max={180} value={work} disabled={on} onChange={(e) => { const v = Math.max(1, Number(e.target.value) || 25); setWork(v); if (phase === 'work') setLeft(v * 60) }} /></label>
        <label className="small muted">Перерва, хв <input className="input num" type="number" min={1} max={60} value={rest} disabled={on} onChange={(e) => setRest(Math.max(1, Number(e.target.value) || 5))} /></label>
      </div>
      <p className="hint center">
        {note ? `Слів у цій сесії: ${wrote} («${note.split('/').pop()?.replace(/\.md$/i, '')}»)` : 'Відкрийте нотатку, щоб рахувати слова.'}
      </p>
      <div className="focus-day">
        <div><b>{day.sessions}</b><span>сесій сьогодні</span></div>
        <div><b>{day.minutes}</b><span>хвилин</span></div>
        <div><b>{day.words}</b><span>слів</span></div>
      </div>
    </div>
  )
}
