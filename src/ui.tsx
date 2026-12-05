import { useEffect, useMemo, useState } from 'react'
import { seeded } from './strata'
import { TEMPLATES, type Template } from './templates'
import { baseName } from './vault'

// ---------- Тема: як у пристрої, або вибрана вручну ----------

export type ThemePref = 'system' | 'light' | 'dark'
const THEME_KEY = 'bedrock.themePref'
const darkQuery = () => matchMedia('(prefers-color-scheme: dark)')

export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(() => (localStorage.getItem(THEME_KEY) as ThemePref) || 'system')
  const [sysDark, setSysDark] = useState(() => darkQuery().matches)
  useEffect(() => {
    const mq = darkQuery()
    const on = (e: MediaQueryListEvent) => setSysDark(e.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const dark = pref === 'system' ? sysDark : pref === 'dark'
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem(THEME_KEY, pref)
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#0d0f11' : '#e9e5dd')
  }, [dark, pref])
  const cycle = () => setPref((p) => (p === 'system' ? 'light' : p === 'light' ? 'dark' : 'system'))
  return { pref, dark, setPref, cycle }
}

export const THEME_NAMES: Record<ThemePref, string> = { system: 'Як у пристрої', light: 'Світла', dark: 'Темна' }

// ---------- Розріз пластів: у кожної нотатки свій ----------

export function Strata({ seed, height = 120, layers = 6, className = '' }: { seed: string; height?: number; layers?: number; className?: string }) {
  const paths = useMemo(() => {
    const rnd = seeded(seed)
    const W = 1000
    const out: { d: string; o: number }[] = []
    for (let i = 0; i < layers; i++) {
      const base = height * (0.18 + (i / layers) * 0.78)
      const amp = 4 + rnd() * 10
      const f1 = 1 + rnd() * 2.5
      const f2 = 3 + rnd() * 4
      const ph = rnd() * Math.PI * 2
      let d = `M0 ${height} L0 ${base.toFixed(1)}`
      for (let x = 0; x <= W; x += 25) {
        const y = base + Math.sin((x / W) * Math.PI * f1 + ph) * amp + Math.sin((x / W) * Math.PI * f2 + ph * 2) * amp * 0.35
        d += ` L${x} ${y.toFixed(1)}`
      }
      d += ` L${W} ${height} Z`
      out.push({ d, o: 0.1 + (i / layers) * 0.55 })
    }
    return out
  }, [seed, height, layers])
  return (
    <svg className={`strata ${className}`} viewBox={`0 0 1000 ${height}`} preserveAspectRatio="none" aria-hidden>
      {paths.map((p, i) => (
        <path key={i} d={p.d} fill="var(--m)" opacity={p.o} />
      ))}
    </svg>
  )
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="logo">
      <path d="M3 22c4-2 8 1 13-1s9-2 13 0v6a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z" fill="var(--min-ochre)" />
      <path d="M3 15c5-2 9 1 13-.5S25 12 29 14v6c-4-2-8-1.5-13 .5S7 20 3 22z" fill="var(--min-ochre)" opacity=".62" />
      <path d="M3 8c4-1.5 9 .5 13-.5S25 5 29 7v5c-4-1.5-8-1-13 .5S7 13.5 3 15V8z" fill="var(--min-ochre)" opacity=".32" />
    </svg>
  )
}

// ---------- Вікна ----------

export const badName = (n: string) => !n.trim() || /[\\/:*?"<>|]/.test(n)

export function Modal({ onClose, children, wide }: { onClose(): void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`}>{children}</div>
    </div>
  )
}

export function NameDialog({ title, value, onSubmit, onClose }: { title: string; value: string; onSubmit(v: string): void; onClose(): void }) {
  const [v, setV] = useState(value)
  const ok = !badName(v)
  return (
    <Modal onClose={onClose}>
      <h3>{title}</h3>
      <form onSubmit={(e) => (e.preventDefault(), ok && (onSubmit(v.trim()), onClose()))}>
        <input className="field" autoFocus value={v} onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} />
        <div className="row">
          <button type="button" className="btn ghost" onClick={onClose}>
            Скасувати
          </button>
          <button className="btn primary" disabled={!ok}>
            Гаразд
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function NewNoteDialog({ dir, template, onCreate, onClose }: { dir: string; template?: Template; onCreate(name: string, t: Template): void; onClose(): void }) {
  const [name, setName] = useState('')
  const [tpl, setTpl] = useState(template ?? TEMPLATES[0])
  const ok = !badName(name)
  return (
    <Modal onClose={onClose} wide>
      <h3>
        Нова нотатка{dir && <span className="muted"> · {baseName(dir)}</span>}
      </h3>
      <form onSubmit={(e) => (e.preventDefault(), ok && (onCreate(name.trim(), tpl), onClose()))}>
        <input className="field big" autoFocus placeholder="Назва, наприклад «Даниїла 7»" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="templates">
          {TEMPLATES.map((t) => (
            <button type="button" key={t.id} className={`tpl ${t.id === tpl.id ? 'on' : ''}`} onClick={() => setTpl(t)}>
              <b>{t.name}</b>
              <span>{t.hint}</span>
            </button>
          ))}
        </div>
        <div className="row">
          <button type="button" className="btn ghost" onClick={onClose}>
            Скасувати
          </button>
          <button className="btn primary" disabled={!ok}>
            Створити
          </button>
        </div>
      </form>
    </Modal>
  )
}

export const Kbd = ({ children }: { children: React.ReactNode }) => <kbd className="kbd">{children}</kbd>
