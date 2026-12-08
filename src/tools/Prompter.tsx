// Суфлер: нотатка великим шрифтом на весь екран, з плавною прокруткою й таймером.
// Клавіші: Пробіл — пуск/пауза, ↑/↓ — швидкість, +/− — розмір, Esc — вийти.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { FlipHorizontal2, Maximize, Minus, Pause, Play, Plus, RotateCcw } from 'lucide-react'
import { splitFrontmatter, stem } from '../md'
import type { ToolCtx } from './registry'

/** Проста розмітка для читання вголос: заголовки, списки, цитати, жирний/курсив; посилання — лише текст. */
function inline(s: string, key: number): ReactNode {
  const t = s
    .replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a: string, b?: string) => b ?? a)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\\([\\`*_[\]#>-])/g, '$1')
  const parts = t.split(/(\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g)
  return parts.map((p, i) =>
    /^(\*\*|__).*\1$/.test(p) ? <b key={key + ':' + i}>{p.slice(2, -2)}</b> : /^(\*|_).*\1$/.test(p) && p.length > 2 ? <i key={key + ':' + i}>{p.slice(1, -1)}</i> : p,
  )
}
export function renderScript(md: string): ReactNode[] {
  const out: ReactNode[] = []
  let para: string[] = []
  const flush = () => {
    if (para.length) out.push(<p key={out.length}>{inline(para.join(' '), out.length)}</p>)
    para = []
  }
  for (const raw of md.split('\n')) {
    const line = raw.trimEnd()
    if (!line.trim() || /^```/.test(line) || /^(---|\*\*\*)$/.test(line.trim())) {
      flush()
      if (/^(---|\*\*\*)$/.test(line.trim())) out.push(<hr key={out.length} />)
      continue
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    const li = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(line)
    const q = /^>\s?(.*)$/.exec(line)
    if (h) (flush(), out.push(h[1].length <= 2 ? <h2 key={out.length}>{inline(h[2], out.length)}</h2> : <h3 key={out.length}>{inline(h[2], out.length)}</h3>))
    else if (li) (flush(), out.push(<p key={out.length} className="pr-li">{inline(li[1], out.length)}</p>))
    else if (q) (flush(), out.push(<blockquote key={out.length}>{inline(q[1], out.length)}</blockquote>))
    else para.push(line.trim())
  }
  flush()
  return out
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export default function Prompter(c: ToolCtx) {
  const notes = c.files.filter((f) => f.toLowerCase().endsWith('.md'))
  const [path, setPath] = useState(c.arg ?? c.note ?? '')
  const [text, setText] = useState<string | null>(null)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(() => Number(localStorage.getItem('bedrock.prompter.speed')) || 40) // пікселів на секунду
  const [size, setSize] = useState(() => Number(localStorage.getItem('bedrock.prompter.size')) || 44)
  const [mirror, setMirror] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!path) return setText(null)
    void c.read(path).then((t) => setText(splitFrontmatter(t).body))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path])
  useEffect(() => {
    localStorage.setItem('bedrock.prompter.speed', String(speed))
    localStorage.setItem('bedrock.prompter.size', String(size))
  }, [speed, size])

  // прокрутка: дробові пікселі накопичуємо, щоб на малій швидкості рух був плавним
  useEffect(() => {
    if (!playing) return
    let raf = 0
    let last = performance.now()
    let acc = box.current?.scrollTop ?? 0
    const tick = (now: number) => {
      const el = box.current
      if (!el) return
      acc += (speed * (now - last)) / 1000
      setElapsed((x) => x + (now - last) / 1000)
      last = now
      el.scrollTop = acc
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) return setPlaying(false)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, speed])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,select,textarea')) return
      if (e.key === ' ') (e.preventDefault(), setPlaying((p) => !p))
      else if (e.key === 'ArrowUp') (e.preventDefault(), setSpeed((s) => Math.min(300, s + 10)))
      else if (e.key === 'ArrowDown') (e.preventDefault(), setSpeed((s) => Math.max(5, s - 10)))
      else if (e.key === '+' || e.key === '=') setSize((s) => Math.min(120, s + 4))
      else if (e.key === '-') setSize((s) => Math.max(20, s - 4))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const restart = () => {
    setPlaying(false)
    setElapsed(0)
    if (box.current) box.current.scrollTop = 0
  }
  const full = () => (document.fullscreenElement ? void document.exitFullscreen() : void stage.current?.requestFullscreen?.().catch(() => {}))

  return (
    <div className="tool prompter" ref={stage}>
      <div className="tool-bar pr-bar">
        <select className="input" value={path} onChange={(e) => (setPath(e.target.value), restart())}>
          {!path && <option value="">— виберіть нотатку —</option>}
          {notes.map((f) => (
            <option key={f} value={f}>
              {stem(f)}
            </option>
          ))}
        </select>
        <button className="btn primary" onClick={() => setPlaying((p) => !p)} disabled={!text} title="Пробіл">
          {playing ? <Pause size={17} /> : <Play size={17} />}
        </button>
        <button className="icon" onClick={restart} title="На початок">
          <RotateCcw size={17} />
        </button>
        <label className="pr-speed" title="Швидкість (↑/↓)">
          <input type="range" min={5} max={300} step={5} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} />
        </label>
        <button className="icon" onClick={() => setSize((s) => Math.max(20, s - 4))} title="Менший шрифт (−)">
          <Minus size={16} />
        </button>
        <button className="icon" onClick={() => setSize((s) => Math.min(120, s + 4))} title="Більший шрифт (+)">
          <Plus size={16} />
        </button>
        <button className={`icon ${mirror ? 'on' : ''}`} onClick={() => setMirror((m) => !m)} title="Дзеркально (для скла суфлера)">
          <FlipHorizontal2 size={17} />
        </button>
        <button className="icon" onClick={full} title="На весь екран">
          <Maximize size={17} />
        </button>
        <span className="pr-time">{mmss(elapsed)}</span>
      </div>
      <div className="pr-stage" ref={box} style={{ fontSize: size, transform: mirror ? 'scaleX(-1)' : undefined }} onClick={() => setPlaying((p) => !p)}>
        <div className="pr-pad" />
        {text === null ? <p className="faint">Виберіть нотатку, яку читатимете.</p> : renderScript(text)}
        <div className="pr-pad" />
      </div>
      <i className="pr-guide" />
    </div>
  )
}
