// Читання вголос: нотатка озвучується голосом пристрою (без інтернету й без сервера), абзац за абзацом.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, SkipBack, SkipForward, Square } from 'lucide-react'
import { splitFrontmatter, stem } from '../md'
import type { ToolCtx } from './registry'

/** Markdown → звичайний текст для озвучення: без посилань-адрес, картинок, коду й розмітки. */
export function speakable(md: string) {
  const body = splitFrontmatter(md).body
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[\[([^\]|]*)\|?([^\]]*)\]\]/g, (_, a: string, b: string) => b || a)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s*[-*+]\s+(\[[ xX]\]\s+)?/gm, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[*_`~=]+/g, '')
  const out: string[] = []
  for (const para of body.split(/\n{2,}|\n(?=\S)/)) {
    const t = para.replace(/\s+/g, ' ').trim()
    if (!t) continue
    // довгі абзаци ріжемо за реченнями: браузери обривають надто довге мовлення
    let cur = ''
    for (const s of t.split(/(?<=[.!?…])\s+/)) {
      if ((cur + ' ' + s).length > 220 && cur) (out.push(cur), (cur = s))
      else cur = cur ? cur + ' ' + s : s
    }
    if (cur) out.push(cur)
  }
  return out
}

export default function ReadAloud(c: ToolCtx) {
  const synth = typeof speechSynthesis === 'undefined' ? null : speechSynthesis
  const [parts, setParts] = useState<string[] | null>(null)
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [voice, setVoice] = useState(() => localStorage.getItem('bedrock.voice') ?? '')
  const [rate, setRate] = useState(() => Number(localStorage.getItem('bedrock.voiceRate')) || 1)
  const [i, setI] = useState(0)
  const [state, setState] = useState<'stop' | 'play' | 'pause'>('stop')
  const run = useRef(0) // номер запуску: старе мовлення, що ще не вмовкло, ігноруємо
  const at = useRef(0)

  useEffect(() => {
    if (c.note) void c.read(c.note).then((t) => setParts(speakable(t)))
    else setParts([])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.note])
  useEffect(() => {
    if (!synth) return
    const load = () => setVoices(synth.getVoices())
    load()
    synth.addEventListener('voiceschanged', load)
    return () => synth.removeEventListener('voiceschanged', load)
  }, [synth])
  useEffect(() => () => void (run.current++, synth?.cancel()), [synth])

  const list = useMemo(() => {
    const uk = voices.filter((v) => /^uk/i.test(v.lang))
    const rest = voices.filter((v) => !/^uk/i.test(v.lang))
    return [...uk, ...rest]
  }, [voices])
  const chosen = list.find((v) => v.voiceURI === voice) ?? list[0]

  const speak = (n: number) => {
    if (!synth || !parts) return
    const id = ++run.current
    synth.cancel()
    if (n >= parts.length) return void (setState('stop'), setI(0), (at.current = 0))
    at.current = n
    setI(n)
    setState('play')
    const u = new SpeechSynthesisUtterance(parts[n])
    if (chosen) (u.voice = chosen), (u.lang = chosen.lang)
    else u.lang = 'uk-UA'
    u.rate = rate
    u.onend = () => id === run.current && speak(n + 1)
    u.onerror = () => id === run.current && setState('stop')
    synth.speak(u)
  }
  const pause = () => (synth?.pause(), setState('pause'))
  const resume = () => (synth?.resume(), setState('play'))
  const stop = () => (run.current++, synth?.cancel(), setState('stop'))

  if (!synth) return <div className="tool tool-empty"><b>Цей браузер не вміє озвучувати текст</b></div>
  if (!c.note) return <div className="tool tool-empty"><b>Відкрийте нотатку</b><p className="hint">Модуль читає вголос ту нотатку, яку ви зараз відкрили.</p></div>
  return (
    <div className="tool readaloud">
      <p className="hint">«{stem(c.note)}» — {parts ? `${parts.length} фрагментів` : 'готую…'}. Працює на голосі вашого пристрою, без інтернету.</p>
      <div className="tool-bar">
        <button className="btn" disabled={!parts?.length || i === 0 && state === 'stop'} onClick={() => speak(Math.max(0, i - 1))} aria-label="Назад"><SkipBack size={16} /></button>
        {state === 'play' ? (
          <button className="btn primary" onClick={pause}><Pause size={16} /> Пауза</button>
        ) : state === 'pause' ? (
          <button className="btn primary" onClick={resume}><Play size={16} /> Далі</button>
        ) : (
          <button className="btn primary" disabled={!parts?.length} onClick={() => speak(i)}><Play size={16} /> Читати</button>
        )}
        <button className="btn" disabled={state === 'stop'} onClick={stop} aria-label="Зупинити"><Square size={16} /></button>
        <button className="btn" disabled={!parts?.length || i >= (parts?.length ?? 0) - 1} onClick={() => speak(i + 1)} aria-label="Далі"><SkipForward size={16} /></button>
      </div>
      <div className="tool-bar">
        <select className="input grow" value={chosen?.voiceURI ?? ''} onChange={(e) => (setVoice(e.target.value), localStorage.setItem('bedrock.voice', e.target.value))} aria-label="Голос">
          {list.map((v) => (
            <option key={v.voiceURI} value={v.voiceURI}>{v.name} ({v.lang})</option>
          ))}
        </select>
        <label className="small muted">
          Швидкість {rate.toFixed(1)}×{' '}
          <input type="range" min="0.6" max="1.8" step="0.1" value={rate} onChange={(e) => (setRate(Number(e.target.value)), localStorage.setItem('bedrock.voiceRate', e.target.value))} />
        </label>
      </div>
      {!voices.some((v) => /^uk/i.test(v.lang)) && !!voices.length && <p className="hint">Українського голосу на пристрої немає — читатиме іншим. Його можна додати в налаштуваннях системи (мова й голос).</p>}
      <ol className="read-parts">
        {parts?.map((p, n) => (
          <li key={n} className={n === i && state !== 'stop' ? 'on' : ''}>
            <button className="linkish" onClick={() => speak(n)}>{p}</button>
          </li>
        ))}
      </ol>
    </div>
  )
}
