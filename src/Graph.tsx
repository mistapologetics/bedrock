// Граф зв'язків: кожна нотатка — точка кольору свого пласту, кожне [[посилання]] — лінія.
// Тягніть фон — рухати, коліщатко чи два пальці — масштаб, натисніть точку — побачите сусідів, ще раз — відкрити.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Crosshair, X } from 'lucide-react'
import { outgoing, resolve, stem, tags as tagsOf } from './md'
import { mineralOf } from './strata'

type Props = {
  index: Map<string, string>
  files: string[]
  current: string | null
  onOpen(path: string): void
  /** натиснули «примарний» вузол — посилання на нотатку, якої ще немає */
  onCreate(name: string): void
  onTag(tag: string): void
  onClose(): void
}
type Kind = 'note' | 'ghost' | 'tag' | 'file'
type Node = { id: string; kind: Kind; label: string; x: number; y: number; vx: number; vy: number; deg: number; color: string }

// ![](картинка.png) і [текст](нотатка.md) — звичайні markdown-посилання теж є зв'язками
const MD_LINK = /!?\[[^\]]*\]\(([^)\s]+)\)/g
const decode = (s: string) => {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

export function Graph({ index, files, current, onOpen, onCreate, onTag, onClose }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [local, setLocal] = useState(!!current)
  const [picked, setPicked] = useState<string | null>(current)
  const [count, setCount] = useState({ nodes: 0, links: 0 })
  const [show, setShow] = useState({ ghost: true, tags: false, files: false, orphans: true })
  const flip = (k: keyof typeof show) => setShow((s) => ({ ...s, [k]: !s[k] }))

  // Хто з ким пов'язаний: id — шлях нотатки, «?назва» — посилання без нотатки, «#тег», «файл:шлях»
  const { nodes, links, kinds } = useMemo(() => {
    const all = new Map<string, Set<string>>()
    const kinds = new Map<string, { kind: Kind; label: string }>()
    const add = (a: string, b: string) => {
      all.get(a)!.add(b)
      if (!all.has(b)) all.set(b, new Set())
    }
    for (const path of index.keys()) all.set(path, new Set())
    for (const [path, text] of index) {
      const names = new Set(outgoing(text))
      for (const m of text.matchAll(MD_LINK)) if (!/^[a-z][a-z0-9+.-]*:/i.test(m[1])) names.add(decode(m[1].split('#')[0]))
      for (const name of names) {
        if (!name) continue
        const f = resolve(name, files)
        if (f && f === path) continue
        if (f && index.has(f)) add(path, f)
        else if (f && show.files) (add(path, 'файл:' + f), kinds.set('файл:' + f, { kind: 'file', label: f.split('/').pop()! }))
        else if (!f && show.ghost && !/\.[a-z0-9]{2,4}$/i.test(name)) {
          const g = '?' + name.toLowerCase()
          add(path, g)
          kinds.set(g, { kind: 'ghost', label: name })
        }
      }
      if (show.tags)
        for (const t of tagsOf(text)) {
          const id = '#' + t.toLowerCase()
          add(path, id)
          kinds.set(id, { kind: 'tag', label: '#' + t })
        }
    }
    let keep = new Set(all.keys())
    if (local && current && all.has(current)) {
      // поточна нотатка, її сусіди й сусіди сусідів
      keep = new Set([current])
      for (let step = 0; step < 2; step++)
        for (const [a, to] of all) for (const b of to) if (keep.has(a) || keep.has(b)) (keep.add(a), keep.add(b))
    }
    const links: [string, string][] = []
    const linked = new Set<string>()
    for (const [a, to] of all) if (keep.has(a)) for (const b of to) if (keep.has(b)) (links.push([a, b]), linked.add(a), linked.add(b))
    return { nodes: [...keep].filter((id) => show.orphans || linked.has(id)), links, kinds }
  }, [index, files, local, current, show])

  useEffect(() => {
    const cv = canvas.current!
    const ctx = cv.getContext('2d')!
    const css = getComputedStyle(document.documentElement)
    const color = (p: string) => css.getPropertyValue(`--min-${mineralOf(p)}`).trim() || '#888'
    const text = css.getPropertyValue('--text').trim()
    const faint = css.getPropertyValue('--faint').trim()
    const line = css.getPropertyValue('--line-2').trim()

    const N = new Map<string, Node>()
    nodes.forEach((id, i) => {
      const a = i * 2.39996
      const r = 18 * Math.sqrt(i + 1)
      const k = kinds.get(id)
      N.set(id, { id, kind: k?.kind ?? 'note', label: k?.label ?? stem(id), x: Math.cos(a) * r, y: Math.sin(a) * r, vx: 0, vy: 0, deg: 0, color: k ? faint : color(id) })
    })
    const L = links.map(([a, b]) => [N.get(a)!, N.get(b)!] as const)
    for (const [a, b] of L) (a.deg++, b.deg++)
    setCount({ nodes: N.size, links: L.length })
    const list = [...N.values()]
    const neighbours = (id: string | null) => {
      const s = new Set<string>()
      if (!id) return s
      for (const [a, b] of L) if (a.id === id) s.add(b.id)
      else if (b.id === id) s.add(a.id)
      return s
    }

    const view = { x: 0, y: 0, k: 1 }
    let heat = 1
    let sel = picked && N.has(picked) ? picked : null
    let near = neighbours(sel)
    let raf = 0
    const radius = (n: Node) => 4 + Math.min(10, Math.sqrt(n.deg) * 2.2)

    const fit = () => {
      const r = cv.getBoundingClientRect()
      const dpr = devicePixelRatio || 1
      cv.width = r.width * dpr
      cv.height = r.height * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    fit()
    const size = () => cv.getBoundingClientRect()

    const tick = () => {
      if (heat > 0.005) {
        // відштовхування, пружини посилань, тяжіння до центру
        for (let i = 0; i < list.length; i++) {
          const a = list[i]
          for (let j = i + 1; j < list.length; j++) {
            const b = list[j]
            let dx = a.x - b.x
            let dy = a.y - b.y
            let d2 = dx * dx + dy * dy
            if (d2 < 0.01) (dx = Math.random()), (dy = Math.random()), (d2 = 1)
            if (d2 > 90000) continue
            const f = (900 / d2) * heat
            a.vx += dx * f
            a.vy += dy * f
            b.vx -= dx * f
            b.vy -= dy * f
          }
          a.vx -= a.x * 0.004 * heat
          a.vy -= a.y * 0.004 * heat
        }
        for (const [a, b] of L) {
          const dx = b.x - a.x
          const dy = b.y - a.y
          const d = Math.sqrt(dx * dx + dy * dy) || 1
          const f = ((d - 70) / d) * 0.04 * heat
          a.vx += dx * f
          a.vy += dy * f
          b.vx -= dx * f
          b.vy -= dy * f
        }
        for (const n of list) {
          n.x += n.vx = Math.max(-30, Math.min(30, n.vx * 0.55))
          n.y += n.vy = Math.max(-30, Math.min(30, n.vy * 0.55))
        }
        heat *= 0.985
      }
      draw()
      raf = requestAnimationFrame(tick)
    }

    const draw = () => {
      const { width, height } = size()
      ctx.clearRect(0, 0, width, height)
      ctx.save()
      ctx.translate(width / 2 + view.x, height / 2 + view.y)
      ctx.scale(view.k, view.k)
      ctx.lineWidth = 1 / view.k
      for (const [a, b] of L) {
        const on = sel && (a.id === sel || b.id === sel)
        ctx.strokeStyle = on ? a.color : line
        ctx.globalAlpha = sel && !on ? 0.25 : on ? 0.9 : 0.7
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
      }
      for (const n of list) {
        const dim = sel && n.id !== sel && !near.has(n.id)
        ctx.globalAlpha = dim ? 0.25 : 1
        ctx.fillStyle = n.color
        ctx.beginPath()
        if (n.kind === 'tag') ctx.rect(n.x - radius(n), n.y - radius(n), radius(n) * 2, radius(n) * 2)
        else ctx.arc(n.x, n.y, radius(n), 0, Math.PI * 2)
        if (n.kind === 'ghost') {
          // примарний вузол: порожнє кільце — нотатки ще немає
          ctx.strokeStyle = faint
          ctx.setLineDash([3 / view.k, 3 / view.k])
          ctx.stroke()
          ctx.setLineDash([])
        } else ctx.fill()
        if (n.id === sel || n.id === current) {
          ctx.strokeStyle = text
          ctx.lineWidth = 2 / view.k
          ctx.stroke()
          ctx.lineWidth = 1 / view.k
        }
      }
      // підписи: великі вузли, вибраний із сусідами або все, коли наблизили
      ctx.font = `600 ${12 / view.k}px Manrope Variable, system-ui, sans-serif`
      ctx.textAlign = 'center'
      for (const n of list) {
        const show = n.id === sel || near.has(n.id) || view.k > 1.4 || (n.deg >= 4 && view.k > 0.7) || list.length < 25
        if (!show || (sel && n.id !== sel && !near.has(n.id))) continue
        ctx.globalAlpha = 1
        ctx.fillStyle = n.id === sel ? text : faint
        ctx.fillText(n.label, n.x, n.y + radius(n) + 13 / view.k)
      }
      ctx.restore()
    }

    // ----- керування: миша й дотики -----
    const pts = new Map<number, { x: number; y: number }>()
    let moved = 0
    let pinch = 0
    const toWorld = (x: number, y: number) => {
      const r = size()
      return { x: (x - r.left - r.width / 2 - view.x) / view.k, y: (y - r.top - r.height / 2 - view.y) / view.k }
    }
    const hit = (x: number, y: number) => {
      const w = toWorld(x, y)
      let best: Node | null = null
      let bd = Infinity
      for (const n of list) {
        const d = Math.hypot(n.x - w.x, n.y - w.y)
        if (d < radius(n) + 10 / view.k && d < bd) (best = n), (bd = d)
      }
      return best
    }
    const down = (e: PointerEvent) => {
      cv.setPointerCapture(e.pointerId)
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
      moved = 0
      if (pts.size === 2) {
        const [a, b] = [...pts.values()]
        pinch = Math.hypot(a.x - b.x, a.y - b.y)
      }
    }
    const move = (e: PointerEvent) => {
      const p = pts.get(e.pointerId)
      if (!p) return
      if (pts.size === 2) {
        p.x = e.clientX
        p.y = e.clientY
        const [a, b] = [...pts.values()]
        const d = Math.hypot(a.x - b.x, a.y - b.y)
        if (pinch) view.k = Math.max(0.2, Math.min(5, view.k * (d / pinch)))
        pinch = d
        moved += 10
        return
      }
      view.x += e.clientX - p.x
      view.y += e.clientY - p.y
      moved += Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y)
      p.x = e.clientX
      p.y = e.clientY
    }
    const up = (e: PointerEvent) => {
      pts.delete(e.pointerId)
      if (pts.size) return
      if (moved > 6) return
      const n = hit(e.clientX, e.clientY)
      if (n && n.id === sel) return n.kind === 'ghost' ? onCreate(n.label) : n.kind === 'tag' ? onTag(n.label.slice(1)) : onOpen(n.kind === 'file' ? n.id.slice(5) : n.id)
      sel = n?.id ?? null
      near = neighbours(sel)
      setPicked(sel)
    }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = size()
      const k = Math.max(0.2, Math.min(5, view.k * Math.exp(-e.deltaY * 0.0015)))
      const cx = e.clientX - r.left - r.width / 2
      const cy = e.clientY - r.top - r.height / 2
      view.x = cx - ((cx - view.x) * k) / view.k
      view.y = cy - ((cy - view.y) * k) / view.k
      view.k = k
    }
    cv.addEventListener('pointerdown', down)
    cv.addEventListener('pointermove', move)
    cv.addEventListener('pointerup', up)
    cv.addEventListener('pointercancel', up)
    cv.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('resize', fit)
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      cv.removeEventListener('pointerdown', down)
      cv.removeEventListener('pointermove', move)
      cv.removeEventListener('pointerup', up)
      cv.removeEventListener('pointercancel', up)
      cv.removeEventListener('wheel', wheel)
      window.removeEventListener('resize', fit)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, links, kinds])

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), onClose())
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [onClose])

  return (
    <div className="graph" role="dialog" aria-label="Граф зв’язків">
      <canvas ref={canvas} />
      <header className="graph-head">
        <div>
          <h3>Граф зв’язків</h3>
          <span>
            {count.nodes} точок · {count.links} зв’язків
          </span>
        </div>
        <div className="graph-chips">
          {current && (
            <button className={`chip ${local ? 'on' : ''}`} onClick={() => setLocal((l) => !l)} title="Лише ця нотатка й близькі до неї">
              <Crosshair size={15} /> {local ? 'Довкола нотатки' : 'Усі нотатки'}
            </button>
          )}
          <button className={`chip ${show.ghost ? 'on' : ''}`} onClick={() => flip('ghost')} title="Посилання [[…]] на нотатки, яких ще немає">
            Не створені
          </button>
          <button className={`chip ${show.tags ? 'on' : ''}`} onClick={() => flip('tags')} title="Нотатки з однаковим #тегом зʼєднуються через тег">
            Теги
          </button>
          <button className={`chip ${show.files ? 'on' : ''}`} onClick={() => flip('files')} title="Картинки й файли, вставлені в нотатки">
            Вкладення
          </button>
          <button className={`chip ${show.orphans ? 'on' : ''}`} onClick={() => flip('orphans')} title="Нотатки без жодного зв’язку">
            Окремі
          </button>
        </div>
        <button className="icon" aria-label="Закрити" onClick={onClose}>
          <X size={20} />
        </button>
      </header>
      {picked ? (
        <button className="graph-pick" onClick={() => (picked.startsWith('?') ? onCreate(kinds.get(picked)?.label ?? picked.slice(1)) : picked.startsWith('#') ? onTag(picked.slice(1)) : onOpen(picked.startsWith('файл:') ? picked.slice(5) : picked))}>
          {picked.startsWith('?') ? `Створити «${kinds.get(picked)?.label}»` : picked.startsWith('#') ? `Нотатки з ${kinds.get(picked)?.label}` : `Відкрити «${kinds.get(picked)?.label ?? stem(picked)}»`}
        </button>
      ) : (
        <p className="graph-hint">{count.links ? 'Натисніть точку — побачите її зв’язки' : 'Зв’язків ще немає: пишіть [[назва нотатки]] у тексті — і між ними з’явиться лінія'}</p>
      )}
    </div>
  )
}
