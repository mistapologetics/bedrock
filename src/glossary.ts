// Глосарій: терміни з нотатки «Глосарій.md» («- **Термін** — пояснення») підсвічуються в усіх нотатках,
// а наведення (чи курсор) на термін показує пояснення. Відмінки враховано приблизно:
// «благодать» знайде й «благодаті», «благодаттю».

export const GLOSSARY_FILE = 'Глосарій.md'
export type Term = { term: string; def: string }

const LINE = /^\s*[-*+]\s+\*\*(.+?)\*\*\s*(?:[—–:-]\s*)?(.*)$/
export function parseGlossary(md: string): Term[] {
  const out: Term[] = []
  for (const l of md.split('\n')) {
    const m = LINE.exec(l)
    if (m && m[1].trim()) out.push({ term: m[1].trim(), def: m[2].trim() })
  }
  return out
}
export const renderGlossary = (list: Term[]) =>
  `# Глосарій\n\nТерміни звідси підсвічуються в усіх нотатках — наведіть на термін, щоб побачити пояснення.\n\n` +
  [...list]
    .sort((a, b) => a.term.localeCompare(b.term, 'uk'))
    .map((t) => `- **${t.term}** — ${t.def}`)
    .join('\n') +
  '\n'

export type Hit = { index: number; length: number; term: Term }
export type Matcher = (text: string) => Hit[]
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Один регулярний вираз на всі терміни; для довших слів — основа без закінчення + до 4 літер. */
export function compile(list: Term[]): Matcher | null {
  const terms = list.filter((t) => t.term.length >= 2).sort((a, b) => b.term.length - a.term.length)
  if (!terms.length) return null
  const pat = terms.map((t) => {
    const w = t.term
    const stem = w.length >= 5 && /[\p{L}]$/u.test(w) ? w.slice(0, -1) : w
    return `(${escRe(stem)}\\p{L}{0,${w.length >= 5 ? 4 : 2}})`
  })
  let re: RegExp
  try {
    re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${pat.join('|')})(?![\\p{L}\\p{N}])`, 'giu')
  } catch {
    return null
  }
  return (text) => {
    const out: Hit[] = []
    for (const m of text.matchAll(re)) {
      const g = m.slice(1).findIndex((x) => x !== undefined)
      if (g >= 0) out.push({ index: m.index!, length: m[0].length, term: terms[g] })
    }
    return out
  }
}

/** Підказка з поясненням: наведення мишею або курсор у терміні (на телефоні). */
export function glossaryTips(root: HTMLElement, matcher: () => Matcher | null) {
  const tip = document.createElement('div')
  tip.className = 'gloss-tip'
  tip.hidden = true
  document.body.append(tip)
  let shown: Term | null = null
  const show = (t: Term | null, x = 0, y = 0) => {
    if (!t) {
      if (shown) (tip.hidden = true), (shown = null)
      return
    }
    if (shown !== t) {
      tip.replaceChildren()
      const b = document.createElement('b')
      b.textContent = t.term
      const p = document.createElement('span')
      p.textContent = t.def || 'Пояснення ще не написано'
      tip.append(b, p)
      shown = t
    }
    tip.hidden = false
    const w = Math.min(340, innerWidth - 16)
    tip.style.maxWidth = w + 'px'
    tip.style.left = Math.max(8, Math.min(x - 20, innerWidth - w - 8)) + 'px'
    tip.style.top = y + 'px'
  }
  const at = (node: Node | null, offset: number) => {
    const m = matcher()
    if (!m || !node || node.nodeType !== Node.TEXT_NODE || !root.contains(node)) return null
    return m(node.textContent ?? '').find((h) => offset >= h.index && offset <= h.index + h.length)?.term ?? null
  }
  let raf = 0
  const move = (e: MouseEvent) => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(() => {
      const d = document as Document & { caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null }
      let node: Node | null = null
      let off = 0
      if (d.caretPositionFromPoint) {
        const p = d.caretPositionFromPoint(e.clientX, e.clientY)
        if (p) (node = p.offsetNode), (off = p.offset)
      } else if (document.caretRangeFromPoint) {
        const r = document.caretRangeFromPoint(e.clientX, e.clientY)
        if (r) (node = r.startContainer), (off = r.startOffset)
      }
      const t = at(node, off)
      show(t, e.clientX, e.clientY + 22)
    })
  }
  const leave = () => show(null)
  const sel = () => {
    if (!matchMedia('(pointer: coarse)').matches) return
    const s = getSelection()
    if (!s?.isCollapsed || !s.anchorNode) return show(null)
    const t = at(s.anchorNode, s.anchorOffset)
    if (!t) return show(null)
    const rect = s.getRangeAt(0).getBoundingClientRect()
    show(t, rect.left, rect.bottom + 10)
  }
  root.addEventListener('mousemove', move)
  root.addEventListener('mouseleave', leave)
  document.addEventListener('selectionchange', sel)
  addEventListener('scroll', leave, true)
  return () => {
    cancelAnimationFrame(raf)
    root.removeEventListener('mousemove', move)
    root.removeEventListener('mouseleave', leave)
    document.removeEventListener('selectionchange', sel)
    removeEventListener('scroll', leave, true)
    tip.remove()
  }
}
