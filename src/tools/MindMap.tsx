// Мапа думок: заголовки й списки нотатки — гілками дерева. Гілки згортаються, мапу можна
// зберегти картинкою в нотатку. Сама мапа нічого не зберігає: це інший погляд на ту саму нотатку.
import { useMemo, useRef, useState } from 'react'
import { ImageDown, Minus, Plus } from 'lucide-react'
import { isNote, splitFrontmatter, stem } from '../md'
import type { ToolCtx } from './registry'

type Node = { id: string; text: string; kids: Node[] }
const clip = (s: string, n = 34) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const plain = (s: string) =>
  s
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, a: string, b?: string) => b ?? a)
    .replace(/!\[[^\]]*\]\([^)]*\)|<[^>]+>/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~=]+/g, '')
    .replace(/\s*📅.*$/u, '')
    .trim()

/** Заголовки — гілки за рівнем; пункти списків — гілки під своїм заголовком (за відступом). */
export function parseTree(title: string, md: string): Node {
  const root: Node = { id: 'r', text: title, kids: [] }
  const heads: { level: number; node: Node }[] = [{ level: 0, node: root }]
  let list: { indent: number; node: Node }[] = []
  let n = 0
  let fence = false
  for (const line of splitFrontmatter(md).body.split('\n')) {
    if (/^\s*```/.test(line)) fence = !fence
    if (fence) continue
    const h = /^(#{1,6})\s+(.+)$/.exec(line)
    if (h) {
      const level = h[1].length
      while (heads.length > 1 && heads[heads.length - 1].level >= level) heads.pop()
      const node = { id: 'n' + n++, text: plain(h[2]), kids: [] }
      heads[heads.length - 1].node.kids.push(node)
      heads.push({ level, node })
      list = []
      continue
    }
    const li = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.+)$/.exec(line)
    if (li) {
      const indent = li[1].replace(/\t/g, '    ').length
      while (list.length && list[list.length - 1].indent >= indent) list.pop()
      const node = { id: 'n' + n++, text: plain(li[2]), kids: [] }
      ;(list.length ? list[list.length - 1].node : heads[heads.length - 1].node).kids.push(node)
      list.push({ indent, node })
    } else if (line.trim()) list = []
  }
  return root
}

type Placed = { node: Node; x: number; y: number; w: number; depth: number; parent?: Placed; folded: boolean }
const ROW = 34
const COLORS = ['#3b6fb6', '#b5523b', '#3f8f5a', '#8a5bb3', '#b08a2e', '#2f8a8a']

function layout(root: Node, folded: Set<string>) {
  const out: Placed[] = []
  let row = 0
  const colX: number[] = []
  const place = (node: Node, depth: number, parent?: Placed): Placed => {
    const w = Math.min(34, node.text.length) * 7.4 + 22
    colX[depth + 1] = Math.max(colX[depth + 1] ?? 0, (colX[depth] ?? 0) + w + 40)
    const p: Placed = { node, x: 0, y: 0, w, depth, parent, folded: folded.has(node.id) && node.kids.length > 0 }
    out.push(p)
    const kids = p.folded ? [] : node.kids.map((k) => place(k, depth + 1, p))
    p.y = kids.length ? (kids[0].y + kids[kids.length - 1].y) / 2 : row++ * ROW
    return p
  }
  colX[0] = 0
  place(root, 0)
  for (const p of out) p.x = colX[p.depth] ?? 0
  return { list: out, width: Math.max(...out.map((p) => p.x + p.w)) + 20, height: row * ROW + 20 }
}

export default function MindMap(c: ToolCtx) {
  const notes = useMemo(() => c.files.filter(isNote).sort((a, b) => stem(a).localeCompare(stem(b), 'uk')), [c.files])
  const [path, setPath] = useState(c.note && isNote(c.note) ? c.note : (notes[0] ?? ''))
  const [folded, setFolded] = useState<Set<string>>(new Set())
  const [zoom, setZoom] = useState(1)
  const svg = useRef<SVGSVGElement>(null)
  const tree = useMemo(() => parseTree(path ? stem(path) : '', c.index.get(path) ?? ''), [path, c.index])
  const { list, width, height } = useMemo(() => layout(tree, folded), [tree, folded])
  const toggle = (id: string) =>
    setFolded((f) => {
      const n = new Set(f)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const branchColor = (p: Placed): string => {
    let q = p
    while (q.parent && q.parent.parent) q = q.parent
    const i = q.parent ? q.parent.node.kids.indexOf(q.node) : 0
    return p.depth === 0 ? '#444' : COLORS[i % COLORS.length]
  }

  const savePng = async () => {
    if (!svg.current || !c.note) return c.say('Спершу відкрийте нотатку, куди вставити мапу')
    const clone = svg.current.cloneNode(true) as SVGSVGElement
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    clone.querySelectorAll('text').forEach((t) => t.setAttribute('fill', '#1d1d1f'))
    const data = new XMLSerializer().serializeToString(clone)
    const img = new Image()
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data)
    await img.decode()
    const k = 2
    const cv = document.createElement('canvas')
    cv.width = (width + 40) * k
    cv.height = (height + 40) * k
    const g = cv.getContext('2d')!
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, cv.width, cv.height)
    g.drawImage(img, 20 * k, 20 * k, width * k, height * k)
    const blob = await new Promise<Blob | null>((ok) => cv.toBlob(ok, 'image/png'))
    if (!blob) return
    const saved = await c.attach(new File([blob], `мапа-${stem(path)}.png`, { type: 'image/png' }), { compress: true })
    await c.append(c.note, `\n![Мапа думок: ${stem(path)}](${encodeURI(saved)})\n`)
    c.say('Мапу вставлено в нотатку', c.note)
  }

  return (
    <div className="tool mindmap">
      <div className="tool-bar">
        <select className="input grow" value={path} onChange={(e) => (setPath(e.target.value), setFolded(new Set()))} aria-label="Нотатка">
          {notes.map((n) => (
            <option key={n} value={n}>
              {n.replace(/\.md$/, '')}
            </option>
          ))}
        </select>
        <button className="icon" title="Менше" onClick={() => setZoom((z) => Math.max(0.4, z - 0.15))}>
          <Minus size={16} />
        </button>
        <button className="icon" title="Більше" onClick={() => setZoom((z) => Math.min(2, z + 0.15))}>
          <Plus size={16} />
        </button>
        <button className="btn" onClick={() => void savePng()} disabled={!tree.kids.length}>
          <ImageDown size={16} /> Картинкою в нотатку
        </button>
      </div>
      {!tree.kids.length ? (
        <p className="hint">У цій нотатці немає заголовків чи списків — з них і будується мапа. Додайте «## Розділ» або пункти «- …».</p>
      ) : (
        <>
          <p className="faint small">Натисніть кружечок біля гілки, щоб згорнути чи розгорнути її. Двічі натисніть назву — відкриється нотатка.</p>
          <div className="mm-wrap">
            <svg ref={svg} width={width * zoom} height={height * zoom} viewBox={`0 0 ${width} ${height}`} className="mm">
              {list.map(
                (p) =>
                  p.parent && (
                    <path
                      key={'l' + p.node.id}
                      d={`M${p.parent.x + p.parent.w} ${p.parent.y + 14} C${p.parent.x + p.parent.w + 24} ${p.parent.y + 14}, ${p.x - 24} ${p.y + 14}, ${p.x} ${p.y + 14}`}
                      fill="none"
                      stroke={branchColor(p)}
                      strokeOpacity={0.55}
                      strokeWidth={p.depth === 1 ? 2.4 : 1.5}
                    />
                  ),
              )}
              {list.map((p) => (
                <g key={p.node.id} transform={`translate(${p.x} ${p.y})`}>
                  <rect width={p.w} height={28} rx={p.depth === 0 ? 14 : 8} fill={p.depth === 0 ? '#3b6fb6' : branchColor(p)} fillOpacity={p.depth === 0 ? 1 : p.depth === 1 ? 0.18 : 0.08} stroke={branchColor(p)} strokeOpacity={p.depth === 0 ? 0 : 0.4} />
                  <text x={11} y={18.5} fontSize={p.depth === 0 ? 14 : 13} fontWeight={p.depth < 2 ? 700 : 400} fill={p.depth === 0 ? '#fff' : 'currentColor'} onDoubleClick={() => c.open(path)}>
                    <title>{p.node.text}</title>
                    {clip(p.node.text)}
                  </text>
                  {p.node.kids.length > 0 && p.depth > 0 && (
                    <g className="mm-fold" onClick={() => toggle(p.node.id)} transform={`translate(${p.w + 1} 14)`}>
                      <circle r={7} fill="var(--surface, #fff)" stroke={branchColor(p)} />
                      <text x={0} y={4} fontSize={11} textAnchor="middle" fill={branchColor(p)}>
                        {p.folded ? p.node.kids.length : '−'}
                      </text>
                    </g>
                  )}
                </g>
              ))}
            </svg>
          </div>
        </>
      )}
    </div>
  )
}
