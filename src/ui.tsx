import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { seeded } from './strata'

/** Відмінок після числівника: 1 елемент, 2 елементи, 5 елементів. */
export const plural = (n: number, one: string, few: string, many: string) => {
  const a = Math.abs(n) % 100
  const b = a % 10
  return a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many
}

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
  // усі пейзажі одразу — який видно, вирішує тема (themes.css)
  const art = useMemo(() => landscapes(seed, height, layers), [seed, height, layers])
  return (
    <svg className={`strata ${className}`} viewBox={`0 0 1000 ${height}`} preserveAspectRatio="none" aria-hidden>
      {art.map((g) => (
        <g key={g.cls} className={g.cls}>
          {g.paths.map((p, i) =>
            p.line ? (
              <path key={i} d={p.d} opacity={p.o} fill="none" stroke="var(--m)" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
            ) : (
              <path key={i} d={p.d} opacity={p.o} fill="var(--m)" />
            ),
          )}
        </g>
      ))}
    </svg>
  )
}

type Ridge = { d: string; o: number; line?: boolean }

/** Пейзажі пластів: f — пласти (Бедрок), w — хвилі, t — ялинки, h — пагорби, p — волокна, g — креслення, s — замети. */
function landscapes(seed: string, h: number, layers: number) {
  const r = seeded(seed)
  const W = 1000
  const area = (d: string, o: number): Ridge => ({ d: `${d} L${W} ${h} L0 ${h} Z`, o })
  const many = (n: number, f: (i: number) => Ridge) => Array.from({ length: n }, (_, i) => f(i))
  const n1 = (x: number) => x.toFixed(1)

  const sine = many(layers, (i) => {
    const base = h * (0.18 + (i / layers) * 0.78)
    const amp = 4 + r() * 10
    const f1 = 1 + r() * 2.5
    const f2 = 3 + r() * 4
    const ph = r() * Math.PI * 2
    let d = `M0 ${h} L0 ${n1(base)}`
    for (let x = 0; x <= W; x += 25) d += ` L${x} ${n1(base + Math.sin((x / W) * Math.PI * f1 + ph) * amp + Math.sin((x / W) * Math.PI * f2 + ph * 2) * amp * 0.35)}`
    return { d: `${d} L${W} ${h} Z`, o: 0.1 + (i / layers) * 0.55 }
  })

  // дуги: same — однакові (хвилі), інакше нерівні (пагорби)
  const curve = (step: number, am: number, same: boolean, count: number) =>
    many(count, (i) => {
      const b = h * (0.25 + (i / count) * 0.68)
      let k = -r() * step
      let up = r() < 0.5 ? 1 : -1
      let d = `M${k.toFixed(0)} ${n1(b)}`
      while (k < W) {
        const w = same ? step : step * (0.6 + r() * 0.8)
        d += ` Q${(k + w / 2).toFixed(0)} ${n1(b + up * h * am * (same ? 1 : 0.4 + r()))} ${(k + w).toFixed(0)} ${n1(b)}`
        k += w
        up = -up
      }
      return area(d, 0.08 + (i / count) * 0.5)
    })

  const trees = many(3, (i) => {
    let d = `M0 ${h}`
    let k = 0
    while (k < W) {
      const w = Math.min(W - k, 26 + r() * 34)
      const base = h * (0.74 + i * 0.09)
      const top = base - h * (0.22 + r() * 0.5) * (1 - i * 0.22)
      d += ` L${k.toFixed(0)} ${n1(base)} L${(k + w / 2).toFixed(0)} ${n1(top)} L${(k + w).toFixed(0)} ${n1(base)}`
      k += w
    }
    return area(d, 0.14 + i * 0.2)
  })

  const zigzag = (base: number, amp: number, step: () => number) => {
    let d = `M0 ${n1(base + (r() - 0.5) * amp)}`
    let k = 0
    while (k < W) {
      k = Math.min(W, k + step())
      d += ` L${k.toFixed(0)} ${n1(base + (r() - 0.5) * amp * 2)}`
    }
    return d
  }
  const fibres = many(3, (i) => area(zigzag(h * (0.22 + (i / 3) * 0.7), h * 0.06, () => 7 + r() * 16), 0.08 + (i / 3) * 0.5))
  const lines = many(5, (i) => ({ d: zigzag(h * (0.2 + i * 0.16), h * 0.14, () => 100), o: 0.25 + i * 0.1, line: true }))

  return [
    { cls: 'st-f', paths: sine },
    { cls: 'st-w', paths: curve(125, 0.2, true, 4) },
    { cls: 'st-t', paths: trees },
    { cls: 'st-h', paths: curve(220, 0.3, false, 3) },
    { cls: 'st-p', paths: fibres },
    { cls: 'st-g', paths: lines },
    { cls: 'st-s', paths: curve(420, 0.22, false, 3) },
  ]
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

// ---------- Шторки ----------
// Одне вікно для всього: на телефоні виїжджає знизу (тягни вниз — закриється), на комп'ютері — по центру або зліва.

export const badName = (n: string) => !n.trim() || /[\\/:*?"<>|]/.test(n)

type SheetProps = { onClose(): void; children: React.ReactNode; title?: React.ReactNode; side?: 'center' | 'left'; wide?: boolean; className?: string }

export function Sheet({ onClose, children, title, side = 'center', wide, className = '' }: SheetProps) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; dy: number } | null>(null)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), onClose())
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [onClose])
  const start = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') return
    drag.current = { y: e.clientY, dy: 0 }
  }
  const move = (e: React.PointerEvent) => {
    if (!drag.current || !ref.current) return
    drag.current.dy = Math.max(0, e.clientY - drag.current.y)
    ref.current.style.transform = `translateY(${drag.current.dy}px)`
    ref.current.style.transition = 'none'
  }
  const end = () => {
    if (!drag.current || !ref.current) return
    const far = drag.current.dy > 90
    ref.current.style.transition = ''
    ref.current.style.transform = ''
    drag.current = null
    if (far) onClose()
  }
  return (
    <div className={`scrim ${side}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={`sheet ${side} ${wide ? 'wide' : ''} ${className}`} role="dialog" aria-modal>
        <div className="grip" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
          <i />
        </div>
        {title !== undefined && (
          <header className="sheet-head" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
            <h3>{title}</h3>
            <button className="icon" aria-label="Закрити" onClick={onClose}>
              <X size={18} />
            </button>
          </header>
        )}
        {children}
      </div>
    </div>
  )
}

export const Modal = ({ onClose, children, wide }: { onClose(): void; children: React.ReactNode; wide?: boolean }) => (
  <Sheet onClose={onClose} wide={wide}>
    <div className="sheet-body">{children}</div>
  </Sheet>
)

export function NameDialog({ title, value, onSubmit, onClose }: { title: string; value: string; onSubmit(v: string): void; onClose(): void }) {
  const [v, setV] = useState(value)
  const ok = !badName(v)
  return (
    <Sheet onClose={onClose} title={title}>
      <form className="sheet-body" onSubmit={(e) => (e.preventDefault(), ok && (onSubmit(v.trim()), onClose()))}>
        <input className="field big" autoFocus value={v} onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} />
        <div className="row">
          <button type="button" className="btn ghost" onClick={onClose}>
            Скасувати
          </button>
          <button className="btn primary" disabled={!ok}>
            Гаразд
          </button>
        </div>
      </form>
    </Sheet>
  )
}

/** Чи вузький екран (телефон). */
export function useMedia(q: string) {
  const [m, setM] = useState(() => matchMedia(q).matches)
  useEffect(() => {
    const mq = matchMedia(q)
    const on = () => setM(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [q])
  return m
}

export const Kbd = ({ children }: { children: React.ReactNode }) => <kbd className="kbd">{children}</kbd>

// Свайп рядка на телефоні: вліво — одна дія (видалити), вправо — інша (закріпити).
type SwipeAct = { label: string; icon: React.ReactNode; run(): void }
export function Swipe({ children, left, right, className = '' }: { children: React.ReactNode; left?: SwipeAct; right?: SwipeAct; className?: string }) {
  const [dx, setDx] = useState(0)
  const t = useRef<{ x: number; y: number; on: boolean; off: boolean } | null>(null)
  const LIMIT = 90
  const clamp = (v: number) => Math.max(left ? -130 : 0, Math.min(right ? 130 : 0, v))
  return (
    <div
      className={`swipe ${dx ? 'moving' : ''} ${className}`}
      onTouchStart={(e) => (t.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, on: false, off: false })}
      onTouchMove={(e) => {
        const s = t.current
        if (!s || s.off) return
        const mx = e.touches[0].clientX - s.x
        const my = e.touches[0].clientY - s.y
        if (!s.on) {
          if (Math.abs(my) > 10 && Math.abs(my) > Math.abs(mx)) return void (s.off = true)
          if (Math.abs(mx) > 14) s.on = true
          else return
        }
        setDx(clamp(mx))
      }}
      onTouchEnd={() => {
        const d = dx
        t.current = null
        setDx(0)
        if (d <= -LIMIT) left?.run()
        else if (d >= LIMIT) right?.run()
      }}
      onTouchCancel={() => ((t.current = null), setDx(0))}
    >
      {right && dx > 0 && (
        <div className={`swipe-act right ${dx >= LIMIT ? 'ready' : ''}`}>
          {right.icon} {right.label}
        </div>
      )}
      {left && dx < 0 && (
        <div className={`swipe-act left ${dx <= -LIMIT ? 'ready' : ''}`}>
          {left.label} {left.icon}
        </div>
      )}
      <div className="swipe-body" style={dx ? { transform: `translateX(${dx}px)` } : undefined}>
        {children}
      </div>
    </div>
  )
}
