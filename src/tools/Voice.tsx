// Голосові нотатки: запис у вкладення (працює всюди, де є мікрофон) і, де браузер уміє (Chrome, Edge, Android),
// одночасне розпізнавання мовлення в текст. Розпізнавання робить сам браузер — Бедрок аудіо нікуди не надсилає.
import { useEffect, useRef, useState } from 'react'
import { Mic, Square, Save, Trash2 } from 'lucide-react'
import { stem } from '../md'
import { baseName } from '../vault'
import type { ToolCtx } from './registry'

type SR = {
  lang: string
  continuous: boolean
  interimResults: boolean
  start(): void
  stop(): void
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}
const Recognition = (window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => SR }).webkitSpeechRecognition

const TYPES: [string, string][] = [
  ['audio/webm;codecs=opus', '.webm'],
  ['audio/ogg;codecs=opus', '.ogg'],
  ['audio/mp4', '.m4a'],
  ['audio/webm', '.webm'],
]
const LANGS = [
  ['uk-UA', 'Українська'],
  ['en-US', 'English'],
  ['ru-RU', 'Російська'],
]
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export default function Voice(c: ToolCtx) {
  const [state, setState] = useState<'idle' | 'rec' | 'done'>('idle')
  const [secs, setSecs] = useState(0)
  const [text, setText] = useState('')
  const [interim, setInterim] = useState('')
  const [audio, setAudio] = useState<{ blob: Blob; ext: string; url: string } | null>(null)
  const [error, setError] = useState('')
  const [lang, setLang] = useState(() => localStorage.getItem('bedrock.voice.lang') ?? 'uk-UA')
  const [target, setTarget] = useState<string>(c.note ?? '')
  const rec = useRef<MediaRecorder | null>(null)
  const sr = useRef<SR | null>(null)
  const timer = useRef(0)
  const level = useRef<HTMLSpanElement>(null)
  const stopAll = useRef<() => void>(() => {})

  useEffect(() => () => stopAll.current(), [])
  useEffect(() => localStorage.setItem('bedrock.voice.lang', lang), [lang])

  const start = async () => {
    setError('')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch {
      return setError('Немає доступу до мікрофона. Дозвольте його в налаштуваннях браузера.')
    }
    const [mime, ext] = TYPES.find(([t]) => MediaRecorder.isTypeSupported(t)) ?? ['', '.webm']
    const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
    const chunks: Blob[] = []
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    r.onstop = () => {
      const blob = new Blob(chunks, { type: r.mimeType || mime || 'audio/webm' })
      setAudio({ blob, ext, url: URL.createObjectURL(blob) })
      setState('done')
    }
    // рівень гучності — щоб було видно, що мікрофон чує
    const ac = new AudioContext()
    const an = ac.createAnalyser()
    ac.createMediaStreamSource(stream).connect(an)
    const buf = new Uint8Array(an.fftSize)
    let raf = 0
    const draw = () => {
      an.getByteTimeDomainData(buf)
      let peak = 0
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128))
      if (level.current) level.current.style.transform = `scale(${1 + Math.min(1, peak / 50) * 0.6})`
      raf = requestAnimationFrame(draw)
    }
    draw()
    if (Recognition) {
      const s = new Recognition()
      s.lang = lang
      s.continuous = true
      s.interimResults = true
      s.onresult = (e) => {
        let fin = ''
        let tmp = ''
        for (let i = e.resultIndex; i < e.results.length; i++) (e.results[i].isFinal ? (fin += e.results[i][0].transcript) : (tmp += e.results[i][0].transcript))
        if (fin) setText((t) => (t ? t.replace(/\s*$/, ' ') : '') + fin.trim())
        setInterim(tmp)
      }
      s.onerror = (e) => e.error !== 'no-speech' && e.error !== 'aborted' && setError('Розпізнавання мовлення недоступне — запис іде лише як аудіо.')
      s.onend = () => rec.current?.state === 'recording' && sr.current === s && setTimeout(() => s.start(), 200) // браузер зупиняє після паузи — продовжуємо
      sr.current = s
      try {
        s.start()
      } catch {
        /* уже працює */
      }
    }
    r.start(1000)
    rec.current = r
    const t0 = Date.now()
    setSecs(0)
    timer.current = window.setInterval(() => setSecs((Date.now() - t0) / 1000), 250)
    setState('rec')
    stopAll.current = () => {
      clearInterval(timer.current)
      cancelAnimationFrame(raf)
      const s = sr.current
      sr.current = null
      s?.stop()
      if (r.state !== 'inactive') r.stop()
      stream.getTracks().forEach((t) => t.stop())
      void ac.close()
      setInterim('')
    }
  }

  const save = async () => {
    if (!audio || !target) return
    const d = new Date()
    const file = new File([audio.blob], `голос${audio.ext}`, { type: audio.blob.type, lastModified: d.getTime() })
    const path = await c.attach(file)
    const words = text.trim()
    const md = `\n🎙️ ${d.toLocaleString('uk-UA', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} · ${mmss(secs)}\n\n![[${baseName(path)}]]\n${words ? `\n${words}\n` : ''}`
    await c.append(target, md)
    c.say('Запис додано в нотатку', target)
    discard()
  }
  const discard = () => {
    if (audio) URL.revokeObjectURL(audio.url)
    setAudio(null)
    setText('')
    setState('idle')
    setSecs(0)
  }

  const notes = c.files.filter((f) => f.toLowerCase().endsWith('.md'))
  return (
    <div className="tool voice">
      <div className={`voice-orb ${state}`}>
        {state === 'rec' ? (
          <button className="voice-btn rec" onClick={() => stopAll.current()} aria-label="Зупинити запис">
            <span ref={level} className="voice-level" />
            <Square size={26} />
          </button>
        ) : (
          <button className="voice-btn" onClick={() => void start()} disabled={state === 'done'} aria-label="Почати запис">
            <Mic size={30} />
          </button>
        )}
        <span className="voice-time">{state === 'idle' ? (Recognition ? 'Запис із розпізнаванням тексту' : 'Запис голосу') : mmss(secs)}</span>
      </div>
      {Recognition && state === 'idle' && (
        <div className="seg">
          {LANGS.map(([id, n]) => (
            <button key={id} className={lang === id ? 'on' : ''} onClick={() => setLang(id)}>
              {n}
            </button>
          ))}
        </div>
      )}
      {!Recognition && state === 'idle' && <p className="hint small">У цьому браузері мовлення в текст не перетворюється — збережеться лише аудіо. (Розпізнавання є в Chrome, Edge та на Android.)</p>}
      {(text || interim || (state !== 'idle' && Recognition)) && (
        <div className="voice-text">
          {state === 'done' ? (
            <textarea className="input" value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder="Текст не розпізнано — можна дописати вручну" />
          ) : (
            <p>
              {text} <span className="faint">{interim}</span>
              {!text && !interim && <span className="faint">Говоріть…</span>}
            </p>
          )}
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {state === 'done' && audio && (
        <>
          <audio src={audio.url} controls className="voice-play" />
          <label className="voice-target">
            Додати в нотатку
            <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
              {!target && <option value="">— виберіть —</option>}
              {notes.map((f) => (
                <option key={f} value={f}>
                  {stem(f)}
                </option>
              ))}
            </select>
          </label>
          <div className="row-btns">
            <button className="btn primary" disabled={!target} onClick={() => void save()}>
              <Save size={16} /> Зберегти
            </button>
            <button className="btn ghost" onClick={discard}>
              <Trash2 size={16} /> Видалити запис
            </button>
          </div>
        </>
      )}
    </div>
  )
}
