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
              out.push(
                Decoration.widget(
                  pos + node.nodeSize - 1,
                  (view, getPos) => {
                    const s = document.createElement('button')
                    s.type = 'button'
                    s.className = 'fold-count'
                    s.contentEditable = 'false'
                    s.textContent = `${r.count} ${r.count === 1 ? 'блок' : r.count < 5 ? 'блоки' : 'блоків'}`
                    s.title = 'Розгорнути'
                    s.onmousedown = (e) => (e.preventDefault(), e.stopPropagation())
                    s.onclick = (e) => (e.preventDefault(), toggle(view, getPos, true))
                    return s
                  },
                  { side: 1, key: `fold-n:${r.count}`, ignoreSelection: true },
                ),
              )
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
