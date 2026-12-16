import { useEffect, useMemo, useRef, useState } from 'react'
import { collab, collabServiceCtx } from '@milkdown/plugin-collab'
import type { LiveRoom } from './live'
import { Crepe } from '@milkdown/crepe'
import { editorViewCtx, remarkStringifyOptionsCtx } from '@milkdown/kit/core'
import type { Ctx } from '@milkdown/kit/ctx'
import { $prose, callCommand, insert } from '@milkdown/kit/utils'
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view'
import type { Node as PMNode } from '@milkdown/kit/prose/model'
import { toggleEmphasisCommand, toggleStrongCommand, turnIntoTextCommand, wrapInBlockquoteCommand, wrapInBulletListCommand, wrapInHeadingCommand } from '@milkdown/kit/preset/commonmark'
import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/frame.css'
import { isDrawing, linkTarget, unescapeWiki } from './md'
import { findRefs, type Ref } from './bible'
import { compile, glossaryTips, type Matcher, type Term } from './glossary'
import { foldPlugin, resizeHandles } from './fold'

type Props = {
  initial: string
  onChange(md: string): void
  /** asNew — відкрити в новій вкладці (колесико миші) */
  onOpenLink(name: string, asNew?: boolean): void
  onCaretLink?(name: string | null): void
  /** Зберегти вибране фото у сейфі й повернути шлях для посилання. */
  onUpload?(file: File): Promise<string>
  /** Шлях із нотатки → адреса, яку покаже браузер. */
  resolveUrl?(url: string): Promise<string> | string
  onReady?(api: EditorApi | null): void
  /** Модуль «Біблійні посилання» увімкнено */
  bible?: boolean
  onCaretBible?(ref: Ref | null): void
  /** Спільний сейф «лише читання» */
  readOnly?: boolean
  /** Назви нотаток для підказок після «[[» */
  names?: string[]
  /** ![[Файл]] у тексті: що показати (малюнок, фото чи уривок нотатки) */
  embed?(name: string): Promise<Embed | null>
  /** Клік по схемі (![[….excalidraw]]) у тексті: редагувати її на місці. Без цього — відкриває файл. */
  onEditDrawing?(name: string): void
  /** Пункт «Схема» в меню «/»: створити малюнок прямо в нотатці */
  onNewDrawing?(): void
  /** спільний сейф: редактор уміє приєднатися до кімнати наживо (сама кімната — в live) */
  collab?: boolean
  live?: LiveRoom | null
  /** Модуль «Глосарій»: терміни, які підсвітити, з поясненнями */
  glossary?: Term[]
}

/** Кольори виділення. Пишемо в тексті як <mark style="background:…"> — Obsidian показує це так само. */
export const HL_COLORS = [
  { id: 'yellow', name: 'Жовтий', css: '#FDE04766' },
  { id: 'green', name: 'Зелений', css: '#4ADE8055' },
  { id: 'blue', name: 'Блакитний', css: '#60A5FA55' },
  { id: 'pink', name: 'Рожевий', css: '#F472B655' },
  { id: 'orange', name: 'Помаранчевий', css: '#FB923C66' },
  { id: 'purple', name: 'Фіолетовий', css: '#C084FC55' },
]
/** Кольори самого тексту. Пишемо як <span style="color:…"> — Obsidian показує це так само. Середні тони, щоб читалися і на світлій, і на темній темі. */
export const FG_COLORS = [
  { id: 'red', name: 'Червоний', css: '#E5484D' },
  { id: 'orange', name: 'Помаранчевий', css: '#F76B15' },
  { id: 'green', name: 'Зелений', css: '#30A46C' },
  { id: 'blue', name: 'Синій', css: '#3E8EF7' },
  { id: 'purple', name: 'Фіолетовий', css: '#9B5DE5' },
  { id: 'pink', name: 'Рожевий', css: '#D6409F' },
  { id: 'gray', name: 'Сірий', css: '#8B8D98' },
]
type Paint = 'bg' | 'fg'
const MARK_OPEN = /^<mark\b([^>]*)>$/i
const SPAN_OPEN = /^<span\b([^>]*)>$/i
const markColor = (attrs: string) => /background(?:-color)?\s*:\s*([^;"']+)/i.exec(attrs)?.[1].trim() ?? HL_COLORS[0].css
const textColor = (attrs: string) => /(?<![-\w])color\s*:\s*([^;"']+)/i.exec(attrs)?.[1].trim() ?? null
/** Пари <mark …>…</mark> (фон) і <span style="color:…">…</span> (колір тексту) усередині одного блоку: позиції тегів у документі. */
function markPairs(parent: PMNode, start: number) {
  const out: { open: number; close: number; css: string; kind: Paint }[] = []
  const marks: { open: number; css: string }[] = []
  const spans: { open: number; css: string | null }[] = []
  parent.forEach((child, offset) => {
    if (child.type.name !== 'html') return
    const v = String(child.attrs.value).trim()
    const at = start + offset
    let m: RegExpExecArray | null
    if ((m = MARK_OPEN.exec(v))) marks.push({ open: at, css: markColor(m[1]) })
    else if (/^<\/mark>$/i.test(v)) {
      const o = marks.pop()
      if (o) out.push({ ...o, close: at, kind: 'bg' })
    } else if ((m = SPAN_OPEN.exec(v))) spans.push({ open: at, css: textColor(m[1]) })
    else if (/^<\/span>$/i.test(v)) {
      const o = spans.pop()
      if (o?.css) out.push({ open: o.open, css: o.css, close: at, kind: 'fg' })
    }
  })
  return out
}
// Світлий суцільний колір (з чужої нотатки) на темній темі «з'їдає» текст — тоді текст робимо темним
function hlStyle(css: string) {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(css.trim())
  if (!m) return `background:${css}`
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16))
  const alpha = m[2] ? parseInt(m[2], 16) / 255 : 1
  return alpha > 0.8 && 0.299 * r + 0.587 * g + 0.114 * b > 150 ? `background:${css};color:#1b1b1b` : `background:${css}`
}
const hlKey = new PluginKey<DecorationSet>('bedrock-highlight')
function highlights(doc: PMNode) {
  const out: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      for (const p of markPairs(node, pos + 1)) {
        out.push(Decoration.inline(p.open + 1, p.close, p.kind === 'fg' ? { class: 'fg', style: `color:${p.css}` } : { class: 'hl', style: hlStyle(p.css) }))
        out.push(Decoration.node(p.open, p.open + 1, { class: 'hl-tag' }), Decoration.node(p.close, p.close + 1, { class: 'hl-tag' }))
      }
      return
    }
    // ==текст== (виділення в Obsidian) — жовте
    if (!node.isText || !node.text?.includes('==')) return
    for (const m of node.text.matchAll(/==([^=\n]+?)==/g)) {
      const at = pos + m.index!
      out.push(Decoration.inline(at + 2, at + m[0].length - 2, { class: 'hl', style: `background:${HL_COLORS[0].css}` }))
      out.push(Decoration.inline(at, at + 2, { class: 'hl-eq' }), Decoration.inline(at + m[0].length - 2, at + m[0].length, { class: 'hl-eq' }))
    }
  })
  return DecorationSet.create(doc, out)
}

export type Embed = { url: string; audio?: boolean } | { text: string }
const EMBED = /!\[\[([^\]\n]+?)\]\]/g
type Ac = { q: string; x: number; y: number; sel: number; list: string[] }

function suggest(names: string[], q: string) {
  const n = q.toLowerCase()
  const starts: string[] = []
  const has: string[] = []
  for (const x of names) {
    const l = x.toLowerCase()
    if (l.startsWith(n)) starts.push(x)
    else if (l.includes(n)) has.push(x)
    if (starts.length >= 8) break
  }
  return [...starts, ...has].slice(0, 8)
}

/** Команди для панелі форматування (на телефоні — над клавіатурою). */
export type EditorApi = {
  bold(): void
  italic(): void
  heading(): void
  bullet(): void
  /** Перемкнути «завдання» (з ensure — лише зробити завданням, якщо ще ні). */
  task(ensure?: boolean): void
  quote(): void
  /** Вставити текст у місце курсора; back — на скільки символів повернути курсор (для [[|]]). */
  type(text: string, back?: number): void
  /** Дописати в кінець поточного абзацу (для нагадування). */
  append(text: string): void
  image(path: string): void
  /** Вставити блок markdown після поточного абзацу (напр. цитату вірша). */
  block(md: string): void
  focus(): void
  /** Вставити ![[name]] окремим рядком і порожній рядок під ним — курсор там, щоб писати далі */
  embedBlock(name: string): void
  /** Прибрати #тег із тексту: окремий — повністю, посеред речення — лише «#» */
  removeTag(tag: string): void
  /** Перемалювати вбудований ![[…]] після того, як файл змінився */
  refreshEmbed(name: string): void
}

const WIKI = /\[\[([^\]\n]+?)\]\]/g

const PEN_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>'

const NO_TERMS: Term[] = []

// Підсвічуємо [[посилання]] через CSS Highlight API — без втручання в DOM редактора.
function highlightLinks(root: HTMLElement, bible: boolean, gloss: Matcher | null = null) {
  const hl = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights
  const H = (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight
  if (!hl || !H) return
  const ranges: Range[] = []
  const refs: Range[] = []
  const terms: Range[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = n.textContent ?? ''
    if (bible)
      for (const f of findRefs(text)) {
        const r = new Range()
        r.setStart(n, f.index)
        r.setEnd(n, f.index + f.length)
        refs.push(r)
      }
    if (gloss)
      for (const h of gloss(text)) {
        const r = new Range()
        r.setStart(n, h.index)
        r.setEnd(n, h.index + h.length)
        terms.push(r)
      }
    if (!text.includes('[[')) continue
    for (const m of text.matchAll(WIKI)) {
      const r = new Range()
      r.setStart(n, m.index!)
      r.setEnd(n, m.index! + m[0].length)
      ranges.push(r)
    }
  }
  hl.set('wikilink', new H(...ranges))
  hl.set('bibleref', new H(...refs))
  hl.set('glossary', new H(...terms))
}

// Біблійне посилання, у якому стоїть курсор
function refAtCaret(root: HTMLElement): Ref | null {
  const sel = getSelection()
  const node = sel?.anchorNode
  if (!sel?.isCollapsed || !node || node.nodeType !== Node.TEXT_NODE || !root.contains(node)) return null
  for (const f of findRefs(node.textContent ?? '')) if (sel.anchorOffset >= f.index && sel.anchorOffset <= f.index + f.length) return f.ref
  return null
}

// Яке посилання під курсором миші?
function linkAt(x: number, y: number) {
  const doc = document as Document & { caretRangeFromPoint?(x: number, y: number): Range | null; caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null }
  let node: Node | null = null
  let offset = 0
  const pos = doc.caretPositionFromPoint?.(x, y)
  if (pos) ((node = pos.offsetNode), (offset = pos.offset))
  else {
    const r = doc.caretRangeFromPoint?.(x, y)
    if (r) ((node = r.startContainer), (offset = r.startOffset))
  }
  if (!node || node.nodeType !== Node.TEXT_NODE) return null
  for (const m of (node.textContent ?? '').matchAll(WIKI)) if (offset >= m.index! && offset <= m.index! + m[0].length) return linkTarget(m[1])
  return null
}

// Посилання, у якому стоїть курсор (для кнопки «Відкрити» — на телефоні Ctrl+клік немає).
function linkAtCaret(root: HTMLElement) {
  const sel = getSelection()
  const node = sel?.anchorNode
  if (!sel?.isCollapsed || !node || node.nodeType !== Node.TEXT_NODE || !root.contains(node)) return null
  for (const m of (node.textContent ?? '').matchAll(WIKI)) if (sel.anchorOffset > m.index! && sel.anchorOffset < m.index! + m[0].length) return linkTarget(m[1])
  return null
}

export function NoteEditor({ initial, onChange, onOpenLink, onCaretLink, onUpload, resolveUrl, onReady, bible = false, onCaretBible, readOnly = false, names = [], embed, onEditDrawing, onNewDrawing, collab: withCollab = false, live: room = null, glossary = NO_TERMS }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const gloss = useMemo(() => compile(glossary), [glossary])
  const cb = useRef({ onChange, onOpenLink, onCaretLink, onUpload, resolveUrl, onReady, bible, onCaretBible, readOnly, names, embed, onEditDrawing, onNewDrawing, gloss })
  cb.current = { onChange, onOpenLink, onCaretLink, onUpload, resolveUrl, onReady, bible, onCaretBible, readOnly, names, embed, onEditDrawing, onNewDrawing, gloss }
  const [ac, setAc] = useState<Ac | null>(null)
  const acRef = useRef<Ac | null>(null)
  acRef.current = ac
  const pick = useRef<(name: string) => void>(() => {})
  // модуль увімкнули чи роль змінилась — без перестворення редактора (щоб не загубити незбережене)
  const live = useRef<{ crepe: Crepe; ready: Promise<unknown> } | null>(null)
  const paintRef = useRef<(kind: Paint, css: string | null) => void>(() => {})
  const [tab, setTab] = useState<Paint>('bg')
  const levelRef = useRef<(n: number) => void>(() => {})
  const [hd, setHd] = useState<{ x: number; y: number; level: number } | null>(null)
  const [hl, setHl] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    const l = live.current
    if (!l) return
    void l.ready.then(() => l.crepe.setReadonly(readOnly))
  }, [readOnly])
  useEffect(() => {
    if (ref.current) highlightLinks(ref.current, bible, gloss)
    if (!bible) cb.current.onCaretBible?.(null)
  }, [bible, gloss])

  useEffect(() => {
    const root = ref.current!
    let timer = 0
    const rehighlight = () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => highlightLinks(root, cb.current.bible, cb.current.gloss), 120)
    }
    const stopTips = glossaryTips(root, () => cb.current.gloss)
    const upload = async (file: File) => (cb.current.onUpload ? cb.current.onUpload(file) : URL.createObjectURL(file))
    const crepe = new Crepe({
      root,
      defaultValue: initial,
      features: { [Crepe.Feature.AI]: false, [Crepe.Feature.TopBar]: false },
      featureConfigs: {
        [Crepe.Feature.Placeholder]: { text: 'Пишіть тут… або натисніть «/» для блоків', mode: 'block' },
        [Crepe.Feature.BlockEdit]: {
          textGroup: {
            label: 'Текст',
            text: { label: 'Звичайний текст' },
            h1: { label: 'Заголовок 1' },
            h2: { label: 'Заголовок 2' },
            h3: { label: 'Заголовок 3' },
            h4: { label: 'Заголовок 4' },
            h5: { label: 'Заголовок 5' },
            h6: { label: 'Заголовок 6' },
            quote: { label: 'Цитата' },
            divider: { label: 'Розділювач' },
          },
          listGroup: { label: 'Списки', bulletList: { label: 'Маркований' }, orderedList: { label: 'Нумерований' }, taskList: { label: 'Завдання' } },
          advancedGroup: { label: 'Інше', image: { label: 'Зображення' }, codeBlock: { label: 'Код' }, table: { label: 'Таблиця' }, math: { label: 'Формула' } },
          buildMenu: (b: { getGroup(k: string): { addItem(k: string, i: { label: string; icon: string; onRun(ctx: Ctx): void }): unknown } }) => {
            if (!cb.current.onNewDrawing) return
            b.getGroup('advanced').addItem('scheme', {
              label: 'Схема (малюнок)',
              icon: PEN_ICON,
              onRun: (ctx) => {
                // власні пункти меню самі не стирають набране після «/»
                const v = ctx.get(editorViewCtx)
                const { $from } = v.state.selection
                const i = $from.parent.textContent.slice(0, $from.parentOffset).lastIndexOf('/')
                if (i >= 0) v.dispatch(v.state.tr.delete($from.start() + i, $from.pos))
                cb.current.onNewDrawing?.()
              },
            })
          },
        } as never,
        [Crepe.Feature.ImageBlock]: {
          onUpload: upload,
          blockOnUpload: upload,
          inlineOnUpload: upload,
          proxyDomURL: (url: string) => cb.current.resolveUrl?.(url) ?? url,
          blockUploadButton: 'Вибрати фото',
          inlineUploadButton: 'Вибрати',
          blockUploadPlaceholderText: 'або вставте посилання',
          inlineUploadPlaceholderText: 'або вставте посилання',
          blockCaptionPlaceholderText: 'Підпис до зображення',
          blockConfirmButton: 'Готово',
          inlineConfirmButton: 'Готово',
        },
        [Crepe.Feature.Toolbar]: { boldLabel: 'Жирний', italicLabel: 'Курсив', strikethroughLabel: 'Закреслений', codeLabel: 'Код', linkLabel: 'Посилання', latexLabel: 'Формула' },
      },
    })
    // Списки через «-», як в Obsidian
    crepe.editor.config((ctx) => ctx.update(remarkStringifyOptionsCtx, (o) => ({ ...o, bullet: '-' as const })))
    // ![[Малюнок.excalidraw]] / ![[фото.jpg]] / ![[Нотатка]] — показуємо сам вміст під посиланням
    const shown = new Map<string, Embed | null | Promise<Embed | null>>()
    const vers = new Map<string, number>()
    const foldedEmbeds = new Set<string>()
    const widget = (name: string, raw: string, size: { w: number; h: number | null } | null) => (view: EditorView, getPos: () => number | undefined) => {
      const box = document.createElement('span')
      box.className = 'embed'
      box.contentEditable = 'false'
      // схему можна змінювати прямо тут, не виходячи з нотатки
      const drawing = isDrawing(name)
      const open = () => (drawing && cb.current.onEditDrawing ? cb.current.onEditDrawing(name) : cb.current.onOpenLink(name))
      box.title = drawing && cb.current.onEditDrawing ? 'Змінити схему' : `Відкрити «${name}»`
      box.onmousedown = (e) => (e.preventDefault(), open())
      const fill = (r: Embed | null) => {
        box.replaceChildren()
        box.classList.remove('folded')
        if (!r) {
          box.className = 'embed missing'
          box.textContent = `Не знайдено: ${name}`
        } else if ('url' in r && r.audio) {
          // голосовий запис: програвач, натискання не відкриває файл
          box.className = 'embed audio'
          box.onmousedown = (e) => e.stopPropagation()
          const a = document.createElement('audio')
          a.controls = true
          a.preload = 'metadata'
          a.src = r.url
          box.append(a)
        } else if ('url' in r) {
          box.className = drawing ? 'embed drawing-embed' : 'embed'
          box.onmousedown = (e) => (e.preventDefault(), open())
          const img = document.createElement('img')
          img.src = r.url
          img.alt = name
          if (size) {
            img.style.width = size.w + 'px'
            if (size.h) {
              img.style.aspectRatio = `${size.w}/${size.h}`
              img.style.objectFit = 'fill'
            }
          }
          const holder = document.createElement('span')
          holder.className = 'embed-pic'
          holder.append(img)
          // розмір міняємо за край чи кутик (Shift — зберігаючи пропорції): пишеться як ![[фото.png|300x200]] — Obsidian розуміє те саме
          for (const h of resizeHandles(() => img, () => (box.parentElement?.clientWidth ?? 900) || 900, (w, hgt) => {
            const end = getPos()
            if (end == null) return
            const from = end - (raw.length + 5)
            if (from < 0 || view.state.doc.textBetween(from, end) !== '![[' + raw + ']]') return
            const base = raw.split('|').filter((p, i) => i === 0 || !/^\d+(?:\s*x\s*\d+)?$/.test(p.trim())).join('|')
            view.dispatch(view.state.tr.insertText(`![[${base}|${w}x${hgt}]]`, from, end))
          })) holder.append(h)
          box.append(holder)
          // згортання: схему чи фото можна сховати в один рядок
          const fold = document.createElement('button')
          fold.type = 'button'
          fold.className = 'embed-fold'
          // друга, більша кнопка — зліва від блока (як стрілки заголовків), щоб легко влучати
          const side = document.createElement('button')
          side.type = 'button'
          side.className = 'embed-side'
          const sync = () => {
            const f = foldedEmbeds.has(name)
            box.classList.toggle('folded', f)
            for (const b of [fold, side]) {
              b.title = f ? 'Показати' : 'Згорнути'
              b.setAttribute('aria-label', b.title)
              b.setAttribute('aria-expanded', String(!f))
            }
          }
          const chev = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>'
          fold.innerHTML = chev + '<span></span>'
          side.innerHTML = chev
          ;(fold.lastElementChild as HTMLElement).textContent = drawing ? 'Схема · ' + name.replace(/\.excalidraw(\.md)?$/i, '') : name
          for (const b of [fold, side]) {
            b.onmousedown = (e) => (e.preventDefault(), e.stopPropagation())
            b.onclick = (e) => {
              e.preventDefault()
              e.stopPropagation()
              if (foldedEmbeds.has(name)) foldedEmbeds.delete(name)
              else foldedEmbeds.add(name)
              sync()
            }
          }
          box.prepend(side, fold)
          sync()
        } else {
          const b = document.createElement('b')
          b.textContent = name
          const t = document.createElement('span')
          t.textContent = r.text
          box.className = drawing ? 'embed note drawing-embed' : 'embed note'
          box.append(b, t)
        }
      }
      const hit = shown.get(name)
      if (hit !== undefined && !(hit instanceof Promise)) fill(hit)
      else {
        box.className = 'embed loading'
        const p = hit ?? (cb.current.embed?.(name) ?? Promise.resolve(null)).catch(() => null)
        shown.set(name, p)
        void p.then((r) => (shown.set(name, r), fill(r)))
      }
      return box
    }
    const embeds = (doc: PMNode) => {
      const out: Decoration[] = []
      doc.descendants((node, pos) => {
        if (!node.isText || !node.text?.includes('![[')) return
        for (const m of node.text.matchAll(EMBED)) {
          const name = linkTarget(m[1])
          const wm = /\|\s*(\d{2,4})(?:\s*x\s*(\d{2,4}))?\s*$/.exec(m[1])
          const size = wm ? { w: Number(wm[1]), h: wm[2] ? Number(wm[2]) : null } : null
          if (isDrawing(name)) out.push(Decoration.inline(pos + m.index!, pos + m.index! + m[0].length, { class: 'embed-src' }))
          out.push(Decoration.widget(pos + m.index! + m[0].length, widget(name, m[1], size), { key: 'embed:' + name + ':' + (vers.get(name) ?? 0) + ':' + (size ? size.w + 'x' + (size.h ?? '') : ''), side: 1 }))
        }
      })
      return DecorationSet.create(doc, out)
    }
    const key = new PluginKey<DecorationSet>('bedrock-embeds')
    crepe.editor.use(
      $prose(
        () =>
          new Plugin<DecorationSet>({
            key,
            state: { init: (_, st) => embeds(st.doc), apply: (tr, old) => (tr.docChanged || tr.getMeta(key) ? embeds(tr.doc) : old) },
            props: { decorations: (st) => key.getState(st) },
          }),
      ),
    )
    // згортання заголовків, цитат і зображень
    crepe.editor.use($prose(() => foldPlugin((n) => n || 'Зображення')))
    const room = () => Math.round(Math.min(window.visualViewport?.height ?? innerHeight, document.querySelector('.doc')?.clientHeight ?? innerHeight) * 0.38)
    // Пишеш у кінці — рядок із курсором тримається вище за нижню третину екрана, а не тулиться до нижнього краю
    // (де його затуляє нижня панель чи клавіатура); разом із запасом під текстом (.doc) можна гортати до самого верху
    crepe.editor.use(
      $prose(
        () =>
          new Plugin({
            key: new PluginKey('bedrock-scroll-room'),
            props: {
              // поріг і відступ однакові: щойно рядок зайшов у нижні 38 % — підсуваємо так, щоб він став на їхню межу
              get scrollThreshold() {
                return { top: 0, bottom: room(), left: 0, right: 0 }
              },
              get scrollMargin() {
                return { top: 90, bottom: room(), left: 0, right: 0 }
              },
            },
          }),
      ),
    )
    crepe.editor.use(
      $prose(
        () =>
          new Plugin<DecorationSet>({
            key: hlKey,
            state: { init: (_, st) => highlights(st.doc), apply: (tr, old) => (tr.docChanged ? highlights(tr.doc) : old) },
            props: { decorations: (st) => hlKey.getState(st) },
          }),
      ),
    )
    // Backspace на початку заголовка робить його звичайним рядком із «###» — як в Obsidian: решітки можна редагувати, а пробіл після них знову дає заголовок
    crepe.editor.use(
      $prose(
        () =>
          new Plugin({
            key: new PluginKey('bedrock-heading-back'),
            props: {
              handleKeyDown(v, e) {
                if (e.key !== 'Backspace' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return false
                const { selection } = v.state
                const { $from } = selection
                const para = v.state.schema.nodes.paragraph
                if (!selection.empty || $from.parent.type.name !== 'heading' || $from.parentOffset !== 0 || !para) return false
                const level = Number($from.parent.attrs.level) || 1
                const tr = v.state.tr.setNodeMarkup($from.before(), para).insertText('#'.repeat(level) + ' ', $from.pos)
                v.dispatch(tr.scrollIntoView())
                return true
              },
            },
          }),
      ),
    )
    if (withCollab) crepe.editor.use(collab)
    crepe.on((l) =>
      l.markdownUpdated((_, md, prev) => {
        if (md !== prev) cb.current.onChange(unescapeWiki(md))
        rehighlight()
      }),
    )
    const run = (fn: Parameters<typeof crepe.editor.action>[0]) => {
      try {
        crepe.editor.action(fn)
      } catch (e) {
        console.error(e)
      }
    }
    const view = () => crepe.editor.ctx.get(editorViewCtx)
    // найближчий пункт списку довкола курсора
    const listItem = () => {
      const { $from } = view().state.selection
      for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === 'list_item') return { pos: $from.before(d), node: $from.node(d) }
      return null
    }
    const setLevel = (n: number) => run((ctx) => (n < 1 ? callCommand(turnIntoTextCommand.key)(ctx) : callCommand(wrapInHeadingCommand.key, Math.min(6, n))(ctx)))
    levelRef.current = setLevel
    const api: EditorApi = {
      bold: () => run(callCommand(toggleStrongCommand.key)),
      italic: () => run(callCommand(toggleEmphasisCommand.key)),
      // кожен дотик: звичайний → H1 → H2 → H3 → звичайний
      heading: () => {
        const p = view().state.selection.$from.parent
        setLevel(p.type.name === 'heading' ? (Number(p.attrs.level) >= 3 ? 0 : Number(p.attrs.level) + 1) : 1)
      },
      bullet: () => run(callCommand(wrapInBulletListCommand.key)),
      quote: () => run(callCommand(wrapInBlockquoteCommand.key)),
      task: (ensure = false) =>
        run((ctx) => {
          if (!listItem()) callCommand(wrapInBulletListCommand.key)(ctx)
          const li = listItem()
          if (!li || (ensure && li.node.attrs.checked != null)) return
          const v = view()
          v.dispatch(v.state.tr.setNodeMarkup(li.pos, undefined, { ...li.node.attrs, checked: li.node.attrs.checked == null ? false : null }))
        }),
      type: (text, back = 0) => {
        const v = view()
        const tr = v.state.tr.insertText(text)
        if (back) tr.setSelection(TextSelection.create(tr.doc, tr.selection.from - back))
        v.dispatch(tr)
        v.focus()
      },
      append: (text) => {
        const v = view()
        const end = v.state.selection.$from.end()
        const tr = v.state.tr.insertText(text, end)
        tr.setSelection(TextSelection.create(tr.doc, end + text.length))
        v.dispatch(tr)
      },
      image: (path) => run(insert(`![](${path.replace(/[ ()]/g, encodeURIComponent)})`)),
      block: (md) => {
        const v = view()
        const end = v.state.selection.$from.end()
        v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, end)))
        run(insert(md))
      },
      focus: () => view().focus(),
      embedBlock: (name) => {
        const v = view()
        const { state } = v
        const { $from } = state.selection
        const para = state.schema.nodes.paragraph
        const at = $from.depth >= 1 ? ($from.parent.content.size === 0 && $from.depth === 1 ? [$from.before(1), $from.after(1)] : [$from.after(1), $from.after(1)]) : [state.doc.content.size, state.doc.content.size]
        const first = para.create(null, state.schema.text(`![[${name}]]`))
        const tr = state.tr.replaceWith(at[0], at[1], [first, para.create()])
        tr.setSelection(TextSelection.near(tr.doc.resolve(at[0] + first.nodeSize + 1)))
        v.dispatch(tr.scrollIntoView())
      },
      removeTag: (tag) => {
        const v = view()
        const re = new RegExp(`(^|\\s)#${tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_/-])`, 'giu')
        const cuts: [number, number][] = []
        v.state.doc.descendants((node, pos) => {
          if (node.type.spec.code) return false
          if (!node.isTextblock) return true
          const text = node.textBetween(0, node.content.size, '\n', '\ufffc')
          const onlyTags = !text.replace(/#[\p{L}\p{N}_/-]+/gu, '').replace(/[\s,;.|·\ufffc]/g, '')
          for (const m of text.matchAll(re)) {
            const hash = pos + 1 + m.index! + m[1].length
            let end = m.index! + m[0].length
            // тег на початку рядка забираємо разом із пробілом після нього — інакше лишиться відступ
            if (!m[1]) while (text[end] === ' ') end++
            cuts.push(onlyTags ? [hash - m[1].length, pos + 1 + end] : [hash, hash + 1])
          }
          return false
        })
        if (!cuts.length) return
        const tr = v.state.tr
        for (const [a, b] of cuts.reverse()) tr.delete(a, b)
        v.dispatch(tr)
      },
      refreshEmbed: (name) => {
        shown.delete(name)
        vers.set(name, (vers.get(name) ?? 0) + 1)
        view().dispatch(view().state.tr.setMeta(key, 'refresh'))
      },
    }
    // Підказки назв після «[[»
    const findAc = () => {
      if (cb.current.readOnly || !cb.current.names.length) return setAc(null)
      let v
      try {
        v = view()
      } catch {
        return
      }
      const sel = v.state.selection
      if (!sel.empty || !v.hasFocus()) return setAc(null)
      const $f = sel.$from
      const before = $f.parent.textBetween(Math.max(0, $f.parentOffset - 80), $f.parentOffset, undefined, '\ufffc')
      const m = /\[\[([^\][\n|#]*)$/.exec(before)
      if (!m) return setAc(null)
      const list = suggest(cb.current.names, m[1])
      if (!list.length) return setAc(null)
      const c = v.coordsAtPos(sel.from)
      setAc((old) => ({ q: m[1], x: c.left, y: c.bottom, sel: old && old.q === m[1] ? Math.min(old.sel, list.length - 1) : 0, list }))
    }
    pick.current = (name: string) => {
      const v = view()
      const a = acRef.current
      if (!a) return
      const from = v.state.selection.from
      const $f = v.state.selection.$from
      const after = $f.parent.textBetween($f.parentOffset, Math.min($f.parent.content.size, $f.parentOffset + 2), undefined, '\ufffc')
      const closed = after === ']]'
      const tr = v.state.tr.insertText(closed ? name : name + ']]', from - a.q.length, from)
      tr.setSelection(TextSelection.create(tr.doc, from - a.q.length + name.length + 2))
      v.dispatch(tr)
      v.focus()
      setAc(null)
    }
    const acKeys = (e: KeyboardEvent) => {
      const a = acRef.current
      if (!a) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        e.stopPropagation()
        const d = e.key === 'ArrowDown' ? 1 : -1
        setAc({ ...a, sel: (a.sel + d + a.list.length) % a.list.length })
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        e.stopPropagation()
        pick.current(a.list[a.sel])
      } else if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setAc(null)
      }
    }
    const acLater = () => setTimeout(findAc, 150)
    root.addEventListener('keydown', acKeys, true)
    root.addEventListener('keyup', findAc)
    root.addEventListener('input', findAc)
    root.addEventListener('focusout', acLater)

    let alive = true
    const ready = crepe.create().then(() => (cb.current.readOnly && crepe.setReadonly(true), rehighlight(), alive && cb.current.onReady?.(api)))
    live.current = { crepe, ready }

    const click = (e: MouseEvent) => {
      const middle = e.button === 1
      if (!(e.ctrlKey || e.metaKey || middle)) return
      const name = linkAt(e.clientX, e.clientY)
      if (name) {
        e.preventDefault()
        cb.current.onOpenLink(name, middle)
      }
    }
    const hover = (e: MouseEvent) => root.classList.toggle('link-hover', (e.ctrlKey || e.metaKey) && !!linkAt(e.clientX, e.clientY))
    // Колір: обгортаємо виділене в <mark style="background:…"> (фон) або <span style="color:…"> (текст); той самий колір знімає, інший — міняє
    const paint = (kind: Paint, css: string | null) => {
      const v = view()
      const { from, to, $from } = v.state.selection
      if (from === to || !$from.sameParent(v.state.selection.$to) || !$from.parent.isTextblock) return
      const html = v.state.schema.nodes.html
      if (!html) return
      const mark = (value: string) => html.create({ value })
      const [open, close] = kind === 'bg' ? [(c: string) => `<mark style="background:${c}">`, '</mark>'] : [(c: string) => `<span style="color:${c}">`, '</span>']
      const around = markPairs($from.parent, $from.start()).find((p) => p.kind === kind && p.open < from && p.close >= to)
      let tr = v.state.tr
      if (around) {
        if (css && around.css !== css) tr = tr.setNodeMarkup(around.open, undefined, { value: open(css) })
        else tr = tr.delete(around.close, around.close + 1).delete(around.open, around.open + 1)
      } else if (css) {
        tr = tr.insert(to, mark(close)).insert(from, mark(open(css)))
      }
      v.dispatch(tr)
      v.focus()
    }
    paintRef.current = paint
    let caret: string | null = null
    let caretRef: string | null = null
    const onSel = () => {
      try {
        const { from, to, $from, $to } = view().state.selection
        const ok = !cb.current.readOnly && from !== to && $from.sameParent($to) && $from.parent.isTextblock
        const c = ok ? view().coordsAtPos(to) : null
        setHl(c ? { x: c.left, y: c.bottom } : null)
        // курсор у заголовку — поруч маленька панель «H3 − +», щоб міняти рівень без решіток
        const par = $from.parent
        const dom = par.type.name === 'heading' && !ok && !cb.current.readOnly ? (view().nodeDOM($from.before()) as HTMLElement | null) : null
        const r = dom?.getBoundingClientRect?.()
        setHd(r ? { x: r.right, y: r.top, level: Number(par.attrs.level) || 1 } : null)
      } catch {
        setHl(null)
      }
      const name = linkAtCaret(root)
      if (name !== caret) cb.current.onCaretLink?.((caret = name))
      const ref = cb.current.bible ? refAtCaret(root) : null
      if (ref?.label !== caretRef) (caretRef = ref?.label ?? null), cb.current.onCaretBible?.(ref)
    }
    root.addEventListener('mousedown', click, true)
    root.addEventListener('mousemove', hover)
    document.addEventListener('selectionchange', onSel)
    return () => {
      clearTimeout(timer)
      stopTips()
      document.removeEventListener('selectionchange', onSel)
      cb.current.onCaretLink?.(null)
      cb.current.onCaretBible?.(null)
      alive = false
      cb.current.onReady?.(null)
      root.removeEventListener('mousedown', click, true)
      root.removeEventListener('keydown', acKeys, true)
      root.removeEventListener('keyup', findAc)
      root.removeEventListener('input', findAc)
      root.removeEventListener('focusout', acLater)
      for (const r of shown.values()) if (r && !(r instanceof Promise) && 'url' in r && r.url.startsWith('blob:')) URL.revokeObjectURL(r.url)
      root.removeEventListener('mousemove', hover)
      live.current = null
      ready.then(() => crepe.destroy())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Кімната наживо: приєднуємось, коли редактор готовий; поки приєднуємось — лише перегляд
  useEffect(() => {
    const l = live.current
    if (!l || !room || !withCollab) return
    let on = true
    let connected = false
    void l.ready.then(async () => {
      if (!on) return
      l.crepe.setReadonly(true)
      const mode = await room.join()
      if (!on) return
      if (mode)
        l.crepe.editor.action((ctx) => {
          const svc = ctx.get(collabServiceCtx).bindDoc(room.doc).setAwareness(room.awareness)
          if (mode === 'seed') svc.applyTemplate(l.crepe.getMarkdown(), () => true)
          svc.connect()
          connected = true
        })
      l.crepe.setReadonly(cb.current.readOnly)
    })
    return () => {
      on = false
      if (connected) {
        try {
          l.crepe.editor.action((ctx) => ctx.get(collabServiceCtx).disconnect())
        } catch {
          /* редактор уже знищено */
        }
      }
    }
  }, [room, withCollab])

  return (
    <>
      <div className="editor" ref={ref} />
      {hl && (
        <div className="hl-pal" style={{ left: Math.max(8, Math.min(hl.x - 20, innerWidth - 272)), top: hl.y + 8 }} role="toolbar" aria-label="Колір тексту" onMouseDown={(e) => e.preventDefault()}>
          <div className="hl-tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'bg'} className={tab === 'bg' ? 'on' : ''} onClick={() => setTab('bg')}>
              Фон
            </button>
            <button role="tab" aria-selected={tab === 'fg'} className={tab === 'fg' ? 'on' : ''} onClick={() => setTab('fg')}>
              Текст
            </button>
          </div>
          <div className="hl-dots">
            {(tab === 'bg' ? HL_COLORS : FG_COLORS).map((c) => (
              <button key={c.id} title={c.name} aria-label={c.name} className={tab === 'fg' ? 'fg-dot' : ''} style={tab === 'fg' ? { color: c.css } : { background: c.css }} onClick={() => paintRef.current(tab, c.css)}>
                {tab === 'fg' ? 'А' : ''}
              </button>
            ))}
            <button className="none" title="Зняти колір" aria-label="Зняти колір" onClick={() => paintRef.current(tab, null)}>
              ×
            </button>
          </div>
        </div>
      )}
      {hd && (
        <div className="hd-pal" style={{ left: Math.max(8, Math.min(hd.x - 112, innerWidth - 120)), top: Math.max(8, hd.y - 32) }} role="toolbar" aria-label="Рівень заголовка" onMouseDown={(e) => e.preventDefault()}>
          <button aria-label="Менший заголовок" disabled={hd.level >= 6} onClick={() => levelRef.current(hd.level + 1)}>
            −
          </button>
          <b>H{hd.level}</b>
          <button aria-label="Більший заголовок" disabled={hd.level <= 1} onClick={() => levelRef.current(hd.level - 1)}>
            +
          </button>
          <button className="txt" aria-label="Звичайний текст" title="Звичайний текст" onClick={() => levelRef.current(0)}>
            Аа
          </button>
        </div>
      )}
      {ac && (
        <ul className="ac" style={{ left: Math.max(8, Math.min(ac.x, innerWidth - 268)), top: ac.y + 6 }} role="listbox" onMouseDown={(e) => e.preventDefault()}>
          {ac.list.map((n, i) => (
            <li key={n} role="option" aria-selected={i === ac.sel} className={i === ac.sel ? 'on' : ''} onMouseEnter={() => setAc({ ...ac, sel: i })} onClick={() => pick.current(n)}>
              {n}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
