import { useEffect, useRef, useState } from 'react'
import { collab, collabServiceCtx } from '@milkdown/plugin-collab'
import type { LiveRoom } from './live'
import { Crepe } from '@milkdown/crepe'
import { editorViewCtx, remarkStringifyOptionsCtx } from '@milkdown/kit/core'
import { $prose, callCommand, insert } from '@milkdown/kit/utils'
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import type { Node as PMNode } from '@milkdown/kit/prose/model'
import { toggleEmphasisCommand, toggleStrongCommand, turnIntoTextCommand, wrapInBlockquoteCommand, wrapInBulletListCommand, wrapInHeadingCommand } from '@milkdown/kit/preset/commonmark'
import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/frame.css'
import { linkTarget, unescapeWiki } from './md'
import { findRefs, type Ref } from './bible'

type Props = {
  initial: string
  onChange(md: string): void
  onOpenLink(name: string): void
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
  /** спільний сейф: редактор уміє приєднатися до кімнати наживо (сама кімната — в live) */
  collab?: boolean
  live?: LiveRoom | null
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
}

const WIKI = /\[\[([^\]\n]+?)\]\]/g

// Підсвічуємо [[посилання]] через CSS Highlight API — без втручання в DOM редактора.
function highlightLinks(root: HTMLElement, bible: boolean) {
  const hl = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights
  const H = (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight
  if (!hl || !H) return
  const ranges: Range[] = []
  const refs: Range[] = []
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

export function NoteEditor({ initial, onChange, onOpenLink, onCaretLink, onUpload, resolveUrl, onReady, bible = false, onCaretBible, readOnly = false, names = [], embed, collab: withCollab = false, live: room = null }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const cb = useRef({ onChange, onOpenLink, onCaretLink, onUpload, resolveUrl, onReady, bible, onCaretBible, readOnly, names, embed })
  cb.current = { onChange, onOpenLink, onCaretLink, onUpload, resolveUrl, onReady, bible, onCaretBible, readOnly, names, embed }
  const [ac, setAc] = useState<Ac | null>(null)
  const acRef = useRef<Ac | null>(null)
  acRef.current = ac
  const pick = useRef<(name: string) => void>(() => {})
  // модуль увімкнули чи роль змінилась — без перестворення редактора (щоб не загубити незбережене)
  const live = useRef<{ crepe: Crepe; ready: Promise<unknown> } | null>(null)
  useEffect(() => {
    const l = live.current
    if (!l) return
    void l.ready.then(() => l.crepe.setReadonly(readOnly))
  }, [readOnly])
  useEffect(() => {
    if (ref.current) highlightLinks(ref.current, bible)
    if (!bible) cb.current.onCaretBible?.(null)
  }, [bible])

  useEffect(() => {
    const root = ref.current!
    let timer = 0
    const rehighlight = () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => highlightLinks(root, cb.current.bible), 120)
    }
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
    const widget = (name: string) => () => {
      const box = document.createElement('span')
      box.className = 'embed'
      box.contentEditable = 'false'
      box.title = `Відкрити «${name}»`
      box.onmousedown = (e) => (e.preventDefault(), cb.current.onOpenLink(name))
      const fill = (r: Embed | null) => {
        box.replaceChildren()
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
          box.className = 'embed'
          box.onmousedown = (e) => (e.preventDefault(), cb.current.onOpenLink(name))
          const img = document.createElement('img')
          img.src = r.url
          img.alt = name
          box.append(img)
        } else {
          const b = document.createElement('b')
          b.textContent = name
          const t = document.createElement('span')
          t.textContent = r.text
          box.className = 'embed note'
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
          out.push(Decoration.widget(pos + m.index! + m[0].length, widget(name), { key: 'embed:' + name, side: 1 }))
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
            state: { init: (_, st) => embeds(st.doc), apply: (tr, old) => (tr.docChanged ? embeds(tr.doc) : old) },
            props: { decorations: (st) => key.getState(st) },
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
    const api: EditorApi = {
      bold: () => run(callCommand(toggleStrongCommand.key)),
      italic: () => run(callCommand(toggleEmphasisCommand.key)),
      heading: () => run((ctx) => (view().state.selection.$from.parent.type.name === 'heading' ? callCommand(turnIntoTextCommand.key)(ctx) : callCommand(wrapInHeadingCommand.key, 2)(ctx))),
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
      if (!(e.ctrlKey || e.metaKey)) return
      const name = linkAt(e.clientX, e.clientY)
      if (name) {
        e.preventDefault()
        cb.current.onOpenLink(name)
      }
    }
    const hover = (e: MouseEvent) => root.classList.toggle('link-hover', (e.ctrlKey || e.metaKey) && !!linkAt(e.clientX, e.clientY))
    let caret: string | null = null
    let caretRef: string | null = null
    const onSel = () => {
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
