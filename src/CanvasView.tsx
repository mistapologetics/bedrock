// Дошка (.canvas, як у Obsidian): картки з текстом і нотатками, стрілки між ними, групи.
// Пересування — тягнути картку; полотно — тягнути порожнє місце; масштаб — коліщатко або два пальці.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, FileText, Maximize, Plus, SquareDashed, Trash2 } from 'lucide-react'
import { splitFrontmatter, stem } from './md'
import { mineralOf, mineralStyle } from './strata'

type Side = 'top' | 'right' | 'bottom' | 'left'
type CNode = { id: string; type: 'text' | 'file' | 'link' | 'group'; x: number; y: number; width: number; height: number; text?: string; file?: string; url?: string; label?: string; color?: string }
type CEdge = { id: string; fromNode: string; toNode: string; fromSide?: Side; toSide?: Side; label?: string; color?: string }
type Doc = { nodes: CNode[]; edges: CEdge[] }

const COLORS: Record<string, string> = { '1': '#e5484d', '2': '#f76b15', '3': '#e2a336', '4': '#30a46c', '5': '#0090ff', '6': '#8e4ec6' }
const uid = () => Math.random().toString(16).slice(2, 18)

function parse(json: string): Doc {
  try {
    const d = JSON.parse(json || '{}')
    return { nodes: Array.isArray(d.nodes) ? d.nodes : [], edges: Array.isArray(d.edges) ? d.edges : [] }
  } catch {
    return { nodes: [], edges: [] }
  }
}

// точка на краю картки, найближча до іншої картки
function anchor(n: CNode, side: Side) {
  return side === 'top' ? { x: n.x + n.width / 2, y: n.y } : side === 'bottom' ? { x: n.x + n.width / 2, y: n.y + n.height } : side === 'left' ? { x: n.x, y: n.y + n.height / 2 } : { x: n.x + n.width, y: n.y + n.height / 2 }
}
function sides(a: CNode, b: CNode): [Side, Side] {
  const dx = b.x + b.width / 2 - (a.x + a.width / 2)
  const dy = b.y + b.height / 2 - (a.y + a.height / 2)
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? ['right', 'left'] : ['left', 'right']) : dy > 0 ? ['bottom', 'top'] : ['top', 'bottom']
}
const dir = (s: Side) => (s === 'top' ? [0, -1] : s === 'bottom' ? [0, 1] : s === 'left' ? [-1, 0] : [1, 0])

type Props = { initial: string; files: string[]; index: Map<string, string>; onChange(json: string): void; onOpen(path: string): void }

export default function CanvasView({ initial, files, index, onChange, onOpen }: Props) {
  const [doc, setDoc] = useState<Doc>(() => parse(initial))
  const [view, setView] = useState(() => ({ x: 0, y: 0, k: 1 }))
  const [sel, setSel] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [linking, setLinking] = useState<{ from: string; x: number; y: number } | null>(null)
  const [picker, setPicker] = useState<{ x: number; y: number } | null>(null)
  const [q, setQ] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const first = useRef(true)

  // зберігаємо після кожної зміни (як Obsidian: табуляція, щоб файл був читабельний)
  useEffect(() => {
    if (first.current) return void (first.current = false)
    onChange(JSON.stringify(doc, null, '\t'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc])

  // показати всі картки
  const fit = () => {
    const el = box.current
    if (!el || !doc.nodes.length) return setView({ x: (el?.clientWidth ?? 800) / 2, y: (el?.clientHeight ?? 600) / 2, k: 1 })
    const x1 = Math.min(...doc.nodes.map((n) => n.x))
    const y1 = Math.min(...doc.nodes.map((n) => n.y))
    const x2 = Math.max(...doc.nodes.map((n) => n.x + n.width))
    const y2 = Math.max(...doc.nodes.map((n) => n.y + n.height))
    const k = Math.min(1.2, Math.max(0.15, Math.min((el.clientWidth - 80) / (x2 - x1), (el.clientHeight - 160) / (y2 - y1))))
    setView({ k, x: el.clientWidth / 2 - ((x1 + x2) / 2) * k, y: el.clientHeight / 2 - ((y1 + y2) / 2) * k + 20 })
  }
  useEffect(fit, []) // eslint-disable-line react-hooks/exhaustive-deps

  const toWorld = (cx: number, cy: number) => {
    const r = box.current!.getBoundingClientRect()
    return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k }
  }
  const update = (id: string, patch: Partial<CNode>) => setDoc((d) => ({ ...d, nodes: d.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) }))
  const add = (n: Omit<CNode, 'id'>) => {
    const id = uid()
    setDoc((d) => ({ ...d, nodes: [...d.nodes, { ...n, id }] }))
    setSel(id)
    return id
  }
  const centre = () => {
    const el = box.current!
    const r = el.getBoundingClientRect()
    return toWorld(r.left + el.clientWidth / 2, r.top + el.clientHeight / 2)
  }
  const removeSel = () => {
    if (!sel) return
    setDoc((d) => ({ nodes: d.nodes.filter((n) => n.id !== sel), edges: d.edges.filter((e) => e.id !== sel && e.fromNode !== sel && e.toNode !== sel) }))
    setSel(null)
  }

  // ---------- Жести ----------
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef<null | { kind: 'pan' | 'move' | 'resize'; id?: string; sx: number; sy: number; ox: number; oy: number; ow?: number; oh?: number; moved: boolean; pinch?: { d: number; k: number; cx: number; cy: number } }>(null)

  const down = (e: React.PointerEvent, kind: 'pan' | 'move' | 'resize', n?: CNode) => {
    if (editing && n?.id === editing) return
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      gesture.current = { kind: 'pan', sx: 0, sy: 0, ox: view.x, oy: view.y, moved: true, pinch: { d: Math.hypot(a.x - b.x, a.y - b.y), k: view.k, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 } }
      return
    }
    if (kind === 'pan') gesture.current = { kind, sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y, moved: false }
    else if (n) {
      setSel(n.id)
      gesture.current = { kind, id: n.id, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, ow: n.width, oh: n.height, moved: false }
    }
  }
  const move = (e: React.PointerEvent) => {
    if (linking) {
      const w = toWorld(e.clientX, e.clientY)
      setLinking({ ...linking, x: w.x, y: w.y })
    }
    const g = gesture.current
    if (!g) return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (g.pinch && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()]
      const k = Math.min(3, Math.max(0.1, (g.pinch.k * Math.hypot(a.x - b.x, a.y - b.y)) / g.pinch.d))
      const r = box.current!.getBoundingClientRect()
      const cx = g.pinch.cx - r.left
      const cy = g.pinch.cy - r.top
      return setView({ k, x: cx - ((cx - g.ox) / g.pinch.k) * k, y: cy - ((cy - g.oy) / g.pinch.k) * k })
    }
    const dx = e.clientX - g.sx
    const dy = e.clientY - g.sy
    if (Math.abs(dx) + Math.abs(dy) > 3) g.moved = true
    if (g.kind === 'pan') setView((v) => ({ ...v, x: g.ox + dx, y: g.oy + dy }))
    else if (g.kind === 'move' && g.id) update(g.id, { x: Math.round(g.ox + dx / view.k), y: Math.round(g.oy + dy / view.k) })
    else if (g.kind === 'resize' && g.id) update(g.id, { width: Math.max(120, Math.round(g.ow! + dx / view.k)), height: Math.max(60, Math.round(g.oh! + dy / view.k)) })
  }
  // подвійний дотик рахуємо самі (на телефонах dblclick ненадійний)
  const lastTap = useRef<{ t: number; x: number; y: number; id: string } | null>(null)
  const isDouble = (e: React.PointerEvent, id: string) => {
    const l = lastTap.current
    const yes = !!l && l.id === id && Date.now() - l.t < 400 && Math.hypot(l.x - e.clientX, l.y - e.clientY) < 24
    lastTap.current = yes ? null : { t: Date.now(), x: e.clientX, y: e.clientY, id }
    return yes
  }
  const up = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId)
    const g = gesture.current
    if (pointers.current.size === 0) gesture.current = null
    if (!g || g.moved || g.pinch) return
    if (g.kind === 'pan') {
      setSel(null)
      setEditing(null)
      if (isDouble(e, '')) {
        const w = toWorld(e.clientX, e.clientY)
        setEditing(add({ type: 'text', text: '', x: Math.round(w.x - 130), y: Math.round(w.y - 50), width: 260, height: 120 }))
      }
    } else if (g.kind === 'move' && g.id && isDouble(e, g.id)) {
      const n = byId.get(g.id)
      if (!n) return
      if (n.type === 'text' || n.type === 'group') setEditing(n.id)
      else if (n.file && files.includes(n.file)) onOpen(n.file)
    }
  }
  const wheel = (e: React.WheelEvent) => {
    const r = box.current!.getBoundingClientRect()
    const cx = e.clientX - r.left
    const cy = e.clientY - r.top
    const k = Math.min(3, Math.max(0.1, view.k * Math.exp(-e.deltaY * 0.0015)))
    setView({ k, x: cx - ((cx - view.x) / view.k) * k, y: cy - ((cy - view.y) / view.k) * k })
  }

  // клавіші: Delete — прибрати вибране, Escape — зняти вибір
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (editing || (e.target as HTMLElement).closest('input, textarea')) return
      if ((e.key === 'Delete' || e.key === 'Backspace') && sel) (e.preventDefault(), removeSel())
      if (e.key === 'Escape') (setSel(null), setLinking(null))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  const byId = useMemo(() => new Map(doc.nodes.map((n) => [n.id, n])), [doc.nodes])
  const notes = useMemo(() => files.filter((f) => f.endsWith('.md') && stem(f).toLowerCase().includes(q.toLowerCase())).slice(0, 12), [files, q])
  const finishLink = (to: string) => {
    if (linking && to !== linking.from && !doc.edges.some((e) => e.fromNode === linking.from && e.toNode === to)) {
      // сторони не записуємо — стрілка сама обирає найкоротший шлях, хоч куди пересунути картки
      setDoc((d) => ({ ...d, edges: [...d.edges, { id: uid(), fromNode: linking.from, toNode: to, toEnd: 'arrow' } as CEdge] }))
    }
    setLinking(null)
  }

  const edgePath = (e: CEdge) => {
    const a = byId.get(e.fromNode)
    const b = byId.get(e.toNode)
    if (!a || !b) return null
    const [fs0, ts0] = sides(a, b)
    const fs = e.fromSide ?? fs0
    const ts = e.toSide ?? ts0
    const p = anchor(a, fs)
    const q2 = anchor(b, ts)
    const l = Math.max(40, Math.hypot(q2.x - p.x, q2.y - p.y) / 3)
    const [ax, ay] = dir(fs)
    const [bx, by] = dir(ts)
    return { d: `M${p.x},${p.y} C${p.x + ax * l},${p.y + ay * l} ${q2.x + bx * l},${q2.y + by * l} ${q2.x},${q2.y}`, mx: (p.x + q2.x) / 2, my: (p.y + q2.y) / 2 }
  }

  const selNode = sel ? byId.get(sel) : null
  const selEdge = sel && !selNode ? doc.edges.find((e) => e.id === sel) : null

  return (
    <div
      className={`canvas ${linking ? 'linking' : ''}`}
      ref={box}
      onPointerDown={(e) => down(e, 'pan')}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onWheel={wheel}
    >
      <div className="canvas-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
        <svg className="canvas-edges" width="1" height="1">
          <defs>
            <marker id="cv-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
            </marker>
          </defs>
          {doc.edges.map((e) => {
            const p = edgePath(e)
            if (!p) return null
            return (
              <g key={e.id} className={`cv-edge ${sel === e.id ? 'on' : ''}`} style={e.color ? { color: COLORS[e.color] ?? e.color } : undefined} onPointerDown={(ev) => (ev.stopPropagation(), setSel(e.id))}>
                <path d={p.d} className="hit" />
                <path d={p.d} className="line" markerEnd="url(#cv-arrow)" />
                {e.label && (
                  <text x={p.mx} y={p.my} textAnchor="middle" dy="-6">
                    {e.label}
                  </text>
                )}
              </g>
            )
          })}
          {linking &&
            (() => {
              const a = byId.get(linking.from)
              if (!a) return null
              return <path className="cv-ghost" d={`M${a.x + a.width / 2},${a.y + a.height / 2} L${linking.x},${linking.y}`} />
            })()}
        </svg>
        {[...doc.nodes]
          .sort((a, b) => (a.type === 'group' ? -1 : 0) - (b.type === 'group' ? -1 : 0))
          .map((n) => {
            const note = n.type === 'file' && n.file ? n.file : null
            const tint = n.color ? COLORS[n.color] ?? n.color : undefined
            return (
              <div
                key={n.id}
                className={`cv-node ${n.type} ${sel === n.id ? 'on' : ''}`}
                style={{ left: n.x, top: n.y, width: n.width, height: n.height, ...(note ? mineralStyle(mineralOf(note)) : {}), ...(tint ? { ['--tint' as string]: tint } : {}) }}
                onPointerDown={(e) => (linking ? (e.stopPropagation(), finishLink(n.id)) : down(e, 'move', n))}
              >
                {n.type === 'group' ? (
                  editing === n.id ? (
                    <input className="cv-group-label" autoFocus defaultValue={n.label ?? ''} onBlur={(e) => (update(n.id, { label: e.target.value }), setEditing(null))} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
                  ) : (
                    <span className="cv-group-label">{n.label || 'Група'}</span>
                  )
                ) : n.type === 'text' ? (
                  editing === n.id ? (
                    <textarea autoFocus defaultValue={n.text ?? ''} onPointerDown={(e) => e.stopPropagation()} onBlur={(e) => (update(n.id, { text: e.target.value }), setEditing(null))} placeholder="Текст картки…" />
                  ) : (
                    <div className="cv-text">{n.text || <span className="faint">Двічі натисніть, щоб писати</span>}</div>
                  )
                ) : note ? (
                  <div className="cv-file">
                    <b>
                      <FileText size={14} /> {stem(note)}
                    </b>
                    <p>{files.includes(note) ? splitFrontmatter(index.get(note) ?? '').body.replace(/[#*`>[\]]/g, '').slice(0, 400) : 'Нотатку не знайдено'}</p>
                  </div>
                ) : (
                  <div className="cv-text">
                    <a href={n.url} target="_blank" rel="noreferrer">
                      {n.url}
                    </a>
                  </div>
                )}
                {sel === n.id && !editing && (
                  <>
                    <button className="cv-handle link" title="Потягніть до іншої картки — стрілка" onPointerDown={(e) => (e.stopPropagation(), setLinking({ from: n.id, x: n.x + n.width, y: n.y + n.height / 2 }))}>
                      <ArrowRight size={13} />
                    </button>
                    <span className="cv-handle size" onPointerDown={(e) => down(e, 'resize', n)} />
                  </>
                )}
              </div>
            )
          })}
      </div>

      <div className="canvas-tools" onPointerDown={(e) => e.stopPropagation()}>
        <button
          onClick={() => {
            const c = centre()
            setEditing(add({ type: 'text', text: '', x: Math.round(c.x - 130), y: Math.round(c.y - 60), width: 260, height: 120 }))
          }}
        >
          <Plus size={16} /> Картка
        </button>
        <button onClick={() => setPicker(picker ? null : { x: 0, y: 0 })}>
          <FileText size={16} /> Нотатка
        </button>
        <button
          onClick={() => {
            const c = centre()
            add({ type: 'group', label: 'Група', x: Math.round(c.x - 250), y: Math.round(c.y - 170), width: 500, height: 340 })
          }}
        >
          <SquareDashed size={16} /> Група
        </button>
        <button onClick={fit} title="Показати все">
          <Maximize size={16} />
        </button>
        {(selNode || selEdge) && (
          <>
            <span className="cv-sep" />
            {['', '1', '2', '3', '4', '5', '6'].map((c) => (
              <button
                key={c || '0'}
                className={`cv-color ${(selNode?.color ?? selEdge?.color ?? '') === c ? 'on' : ''}`}
                style={{ ['--c' as string]: c ? COLORS[c] : 'var(--line-2)' }}
                title="Колір"
                onClick={() => (selNode ? update(selNode.id, { color: c || undefined }) : setDoc((d) => ({ ...d, edges: d.edges.map((e) => (e.id === sel ? { ...e, color: c || undefined } : e)) })))}
              />
            ))}
            {selEdge && (
              <button onClick={() => setDoc((d) => ({ ...d, edges: d.edges.map((e) => (e.id === sel ? { ...e, label: prompt('Підпис стрілки', e.label ?? '') ?? e.label } : e)) }))}>Підпис</button>
            )}
            <button onClick={removeSel} title="Прибрати (Delete)">
              <Trash2 size={16} />
            </button>
          </>
        )}
      </div>
      {picker && (
        <div className="cv-picker" onPointerDown={(e) => e.stopPropagation()}>
          <input autoFocus placeholder="Знайти нотатку…" value={q} onChange={(e) => setQ(e.target.value)} />
          {notes.map((f) => (
            <button
              key={f}
              onClick={() => {
                const c = centre()
                add({ type: 'file', file: f, x: Math.round(c.x - 150), y: Math.round(c.y - 100), width: 300, height: 200 })
                setPicker(null)
                setQ('')
              }}
            >
              {stem(f)} <small>{f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : ''}</small>
            </button>
          ))}
          {!notes.length && <p className="faint small">Нічого не знайдено</p>}
        </div>
      )}
      {!doc.nodes.length && <p className="canvas-empty">Двічі натисніть на полотно, щоб додати картку. Нотатки — кнопкою «Нотатка» внизу.</p>}
    </div>
  )
}
