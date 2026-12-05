import { useEffect, useRef } from 'react'
import { Crepe } from '@milkdown/crepe'
import { editorViewCtx, remarkStringifyOptionsCtx } from '@milkdown/kit/core'
import { callCommand, insert } from '@milkdown/kit/utils'
import { TextSelection } from '@milkdown/kit/prose/state'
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

export function NoteEditor({ initial, onChange, onOpenLink, onCaretLink, onUpload, resolveUrl, onReady, bible = false, onCaretBible, readOnly = false }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const cb = useRef({ onChange, onOpenLink, onCaretLink, onUpload, resolveUrl, onReady, bible, onCaretBible, readOnly })
  cb.current = { onChange, onOpenLink, onCaretLink, onUpload, resolveUrl, onReady, bible, onCaretBible, readOnly }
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
      root.removeEventListener('mousemove', hover)
      live.current = null
      ready.then(() => crepe.destroy())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <div className="editor" ref={ref} />
}
