// Друга нотатка поруч (розділений екран на широкому екрані): свій редактор і своє збереження.
import type { Term } from './glossary'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, X } from 'lucide-react'
import { NoteEditor, type Embed } from './NoteEditor'
import { splitFrontmatter, stem } from './md'
import { mineralOf, mineralStyle } from './strata'
import type { Vault } from './vault'

type Props = {
  vault: Vault
  path: string
  /** зростає, коли файл змінився ззовні (синхронізація) — перечитати */
  rev: number
  names: string[]
  embed(name: string): Promise<Embed | null>
  bible: boolean
  glossary?: Term[]
  readOnly: boolean
  resolveUrl(url: string): Promise<string> | string
  onOpenLink(name: string, asNew?: boolean): void
  onSave(path: string, text: string): Promise<void>
  onSwap(): void
  onClose(): void
}

export function Pane(p: Props) {
  const [text, setText] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(0)
  const fm = useRef('')
  const pending = useRef<{ path: string; data: string } | null>(null)
  const timer = useRef(0)
  const save = useRef(p.onSave)
  save.current = p.onSave

  const flush = () => {
    clearTimeout(timer.current)
    const x = pending.current
    pending.current = null
    if (x) void save.current(x.path, x.data)
  }

  useEffect(() => {
    let live = true
    flush()
    p.vault
      .read(p.path)
      .catch(() => '')
      .then((t) => {
        if (!live) return
        fm.current = splitFrontmatter(t).raw
        setText(splitFrontmatter(t).body)
        setLoaded((x) => x + 1)
      })
    return () => {
      live = false
      flush()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.path, p.rev, p.vault])

  return (
    <aside className="pane2" style={mineralStyle(mineralOf(p.path))} aria-label={`Поруч: ${stem(p.path)}`}>
      <header className="pane2-bar">
        <i className="pane2-dot" />
        <b>{stem(p.path)}</b>
        <span className="grow" />
        <button className="icon" title="Поміняти місцями" onClick={() => (flush(), p.onSwap())}>
          <ArrowLeftRight size={17} />
        </button>
        <button className="icon" title="Закрити поруч" onClick={() => (flush(), p.onClose())}>
          <X size={18} />
        </button>
      </header>
      <div className="pane2-doc">
        {text !== null && (
          <NoteEditor
            key={p.path + ':' + loaded}
            initial={text}
            onChange={(md) => {
              pending.current = { path: p.path, data: fm.current + md }
              clearTimeout(timer.current)
              timer.current = window.setTimeout(flush, 600)
            }}
            onOpenLink={p.onOpenLink}
            resolveUrl={p.resolveUrl}
            bible={p.bible}
            glossary={p.glossary}
            readOnly={p.readOnly}
            names={p.names}
            embed={p.embed}
          />
        )}
      </div>
    </aside>
  )
}
