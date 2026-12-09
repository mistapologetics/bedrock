// Згортання в нотатці: заголовки (ховають усе нижче до заголовка такого ж чи вищого рівня), цитати й зображення.
// Стан живе лише в відкритому редакторі (у файл нічого не пишемо), позиції переживають правки тексту.
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view'
import type { Node as PMNode } from '@milkdown/kit/prose/model'

const key = new PluginKey<Set<number>>('bedrock-fold')
const FOLDABLE = new Set(['heading', 'blockquote', 'image-block'])

/** Діапазон, який ховає згорнутий вузол: [from, to) і скільки блоків у ньому. */
function hiddenRange(doc: PMNode, pos: number, node: PMNode): { from: number; to: number; count: number } | null {
  if (node.type.name === 'heading') {
    const from = pos + node.nodeSize
    let to = from
    let count = 0
    const level = Number(node.attrs.level) || 1
    doc.forEach((n, off) => {
      if (off < from || off !== to) return
      if (n.type.name === 'heading' && Number(n.attrs.level) <= level) return
      to = off + n.nodeSize
      count++
    })
    return count ? { from, to, count } : null
  }
  if (node.type.name === 'blockquote' && node.childCount > 1) {
    const from = pos + 1 + node.child(0).nodeSize
    return { from, to: pos + node.nodeSize - 1, count: node.childCount - 1 }
  }
  return null
}

/** Розмір зображення в alt: «підпис|300x200» (так пише й Obsidian). */
export const SIZE_RE = /\|\s*(\d{2,4})\s*x\s*(\d{2,4})\s*$/
export const parseSize = (alt: string) => {
  const m = SIZE_RE.exec(alt)
  return m ? { w: Number(m[1]), h: Number(m[2]) } : null
}

type Mode = 'e' | 's' | 'se'
/** Тягнемо за край чи кутик: вільно по обох осях, із Shift — зберігаючи пропорції. */
export function startResize(e: PointerEvent, mode: Mode, img: HTMLElement, maxW: number, onDone: (w: number, h: number) => void) {
  e.preventDefault()
  e.stopPropagation()
  const handle = e.currentTarget as HTMLElement
  const r = img.getBoundingClientRect()
  const w0 = r.width
  const h0 = r.height
  const x0 = e.clientX
  const y0 = e.clientY
  let w = w0
  let h = h0
  handle.setPointerCapture(e.pointerId)
  const move = (ev: PointerEvent) => {
    let nw = mode === 's' ? w0 : w0 + ev.clientX - x0
    let nh = mode === 'e' ? h0 : h0 + ev.clientY - y0
    if (ev.shiftKey) {
      const k = mode === 'e' ? nw / w0 : mode === 's' ? nh / h0 : Math.max(nw / w0, nh / h0)
      nw = w0 * k
      nh = h0 * k
    }
    const kmax = nw > maxW ? maxW / nw : 1
    nw = Math.max(60, nw * kmax)
    nh = Math.max(40, nh * (ev.shiftKey ? kmax : 1))
    w = Math.round(nw)
    h = Math.round(nh)
    img.style.setProperty('width', w + 'px', 'important')
    img.style.setProperty('height', h + 'px', 'important')
    img.style.setProperty('aspect-ratio', 'auto', 'important')
    img.style.setProperty('max-height', 'none', 'important')
    img.style.setProperty('object-fit', 'fill', 'important')
  }
  const up = () => {
    handle.removeEventListener('pointermove', move)
    handle.removeEventListener('pointerup', up)
    handle.removeEventListener('pointercancel', up)
    if (Math.abs(w - w0) > 3 || Math.abs(h - h0) > 3) onDone(w, h)
  }
  handle.addEventListener('pointermove', move)
  handle.addEventListener('pointerup', up)
  handle.addEventListener('pointercancel', up)
}

/** Три ручки (правий край, низ, кутик) — для вставки в блок із картинкою. */
export function resizeHandles(img: () => HTMLElement | null, maxW: () => number, onDone: (w: number, h: number) => void) {
  const out: HTMLElement[] = []
  for (const [mode, title] of [['e', 'Ширина'], ['s', 'Висота'], ['se', 'Розмір (з Shift — зберігаючи пропорції)']] as const) {
    const h = document.createElement('span')
    h.className = `rz rz-${mode}`
    h.title = title
    h.onmousedown = (e) => (e.preventDefault(), e.stopPropagation())
    h.onpointerdown = (e) => {
      const el = img()
      if (el) startResize(e, mode, el, maxW(), onDone)
    }
    out.push(h)
  }
  return out
}

/** Накладка з ручками поверх зображення-блока Crepe: стоїть у нульовій смузі перед ним і слідкує за розміром картинки. */
function imageOverlay(bar: HTMLElement, view: EditorView, getPos: () => number | undefined) {
  const box = document.createElement('div')
  box.className = 'rz-box'
  const img = () => bar.nextElementSibling?.querySelector('img') as HTMLImageElement | null
  const place = () => {
    const el = img()
    if (!el) return
    const a = bar.getBoundingClientRect()
    const b = el.getBoundingClientRect()
    box.style.cssText = `left:${b.left - a.left}px;top:${b.top - a.top}px;width:${b.width}px;height:${b.height}px`
  }
  for (const h of resizeHandles(img, () => view.dom.clientWidth - 40, (w, hgt) => {
    const at = getPos()
    const node = at == null ? null : view.state.doc.nodeAt(at)
    if (at == null || !node || node.type.name !== 'image-block') return
    const base = String(node.attrs.alt ?? '').replace(SIZE_RE, '')
    view.dispatch(view.state.tr.setNodeMarkup(at, undefined, { ...node.attrs, alt: `${base}|${w}x${hgt}` }))
  })) box.append(h)
  // розміри картинки міняються (завантаження, вікно, зміна розміру) — підлаштовуємось
  queueMicrotask(() => {
    const el = img()
    if (!el) return
    place()
    const ro = new ResizeObserver(place)
    ro.observe(el)
    ro.observe(bar)
    el.addEventListener('load', place)
  })
  return box
}

const chevron = (closed: boolean, title: string, cls: string, onToggle: () => void) => {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = `fold-btn ${cls} ${closed ? 'closed' : ''}`
  b.contentEditable = 'false'
  b.title = title
  b.setAttribute('aria-label', title)
  b.setAttribute('aria-expanded', String(!closed))
  b.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>'
  // не забираємо фокус і не ставимо курсор у текст
  b.onmousedown = (e) => (e.preventDefault(), e.stopPropagation())
  b.onclick = (e) => (e.preventDefault(), e.stopPropagation(), onToggle())
  return b
}

export function foldPlugin(label: (name: string) => string = () => 'Зображення') {
  /** pos — місце віджета: усередині заголовка/цитати (тоді беремо початок вузла) або перед зображенням. */
  const toggle = (view: EditorView, getPos: () => number | undefined, inside: boolean) => {
    const at = getPos()
    if (at == null) return
    const pos = inside ? view.state.doc.resolve(at).before(view.state.doc.resolve(at).depth) : at
    view.dispatch(view.state.tr.setMeta(key, { toggle: pos }))
  }
  return new Plugin<Set<number>>({
    key,
    state: {
      init: () => new Set<number>(),
      apply(tr, old, _prev, next) {
        let set = old
        if (tr.docChanged) {
          set = new Set()
          for (const p of old) {
            const m = tr.mapping.mapResult(p, 1)
            if (!m.deleted) set.add(m.pos)
          }
        }
        const meta = tr.getMeta(key) as { toggle?: number } | undefined
        if (meta?.toggle != null) {
          set = new Set(set)
          // позиція віджета (початок вузла) → сам вузол
          set.has(meta.toggle) ? set.delete(meta.toggle) : set.add(meta.toggle)
        }
        if (!set.size) return set
        // лишаємо лише ті позиції, де досі стоїть вузол, що згортається; курсор усередині схованого — розгортає
        const out = new Set<number>()
        const head = next.selection.empty ? next.selection.head : -1
        for (const p of set) {
          const node = p >= 0 && p < next.doc.content.size ? next.doc.nodeAt(p) : null
          if (!node || !FOLDABLE.has(node.type.name)) continue
          const r = hiddenRange(next.doc, p, node)
          if (r && head >= r.from && head <= r.to && (tr.selectionSet || tr.docChanged) && !meta) continue
          out.add(p)
        }
        return out
      },
    },
    props: {
      decorations(state) {
        const closed = key.getState(state) ?? new Set<number>()
        const out: Decoration[] = []
        const doc = state.doc
        const hide = (from: number, to: number) => {
          doc.nodesBetween(from, to, (n, p) => {
            if (p >= from && p + n.nodeSize <= to) out.push(Decoration.node(p, p + n.nodeSize, { class: 'fold-hidden' }))
            return false
          })
        }
        doc.forEach((node, pos) => {
          const type = node.type.name
          if (!FOLDABLE.has(type)) return
          const isClosed = closed.has(pos)
          if (type === 'image-block') {
            const name = String(node.attrs.caption || '').trim() || String(node.attrs.src || '').split('/').pop() || ''
            const title = isClosed ? 'Показати зображення' : 'Згорнути зображення'
            out.push(
              Decoration.widget(
                pos,
                (view, getPos) => {
                  const bar = document.createElement('div')
                  bar.className = `fold-img-bar ${isClosed ? 'closed' : ''}`
                  bar.contentEditable = 'false'
                  bar.append(chevron(isClosed, title, 'img', () => toggle(view, getPos, false)))
                  if (!isClosed) bar.append(imageOverlay(bar, view, getPos))
                  if (isClosed) {
                    const t = document.createElement('span')
                    t.className = 'fold-img-name'
                    t.textContent = label(decodeURIComponent(name))
                    t.onmousedown = (e) => (e.preventDefault(), e.stopPropagation())
                    t.onclick = () => toggle(view, getPos, false)
                    bar.append(t)
                  }
                  return bar
                },
                { side: -1, key: `fold-img:${isClosed}:${name}`, ignoreSelection: true },
              ),
            )
            if (isClosed) out.push(Decoration.node(pos, pos + node.nodeSize, { class: 'fold-hidden' }))
            else {
              const sz = parseSize(String(node.attrs.alt ?? ''))
              if (sz) out.push(Decoration.node(pos, pos + node.nodeSize, { class: 'sized', style: `--iw:${sz.w}px;--ar:${sz.w}/${sz.h}` }))
            }
            return
          }
          const r = hiddenRange(doc, pos, node)
          if (type === 'heading') {
            if (!r && !isClosed) return
            out.push(
              Decoration.widget(
                pos + 1,
                (view, getPos) => chevron(isClosed, isClosed ? 'Розгорнути' : 'Згорнути', 'head', () => toggle(view, getPos, true)),
                { side: -1, key: `fold-h:${isClosed}:${r?.count ?? 0}`, ignoreSelection: true },
              ),
            )
            if (isClosed && r) {
              out.push(Decoration.node(pos, pos + node.nodeSize, { class: 'fold-closed' }))
              hide(r.from, r.to)
            }
            return
          }
          // цитата
          out.push(
            Decoration.widget(pos + 1, (view, getPos) => chevron(isClosed, isClosed ? 'Розгорнути цитату' : 'Згорнути цитату', 'quote', () => toggle(view, getPos, true)), {
              side: -1,
              key: `fold-q:${isClosed}`,
              ignoreSelection: true,
            }),
          )
          if (isClosed) out.push(Decoration.node(pos, pos + node.nodeSize, { class: 'fold-closed' }))
        })
        return DecorationSet.create(doc, out)
      },
    },
  })
}
