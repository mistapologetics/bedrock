// Картка з біблійним текстом — коли курсор стоїть у біблійному посиланні.
import { useEffect, useState } from 'react'
import { BookOpen, Copy, Quote, X } from 'lucide-react'
import { refTitle, TRANSLATIONS, verses, type Ref, type TranslationId } from './bible'

export function BibleCard({ refv, tr, onTr, onInsert, onClose, onOpen }: { refv: Ref; tr: TranslationId; onTr(t: TranslationId): void; onInsert(md: string): void; onClose(): void; onOpen?(): void }) {
  const [state, setState] = useState<{ list?: { verse: number; text: string }[]; err?: string }>({})
  useEffect(() => {
    let live = true
    setState({})
    verses(tr, refv)
      .then((list) => live && setState({ list }))
      .catch((e) => live && setState({ err: (e as Error).message }))
    return () => void (live = false)
  }, [tr, refv])
  const title = refTitle(refv, state.list)
  const name = TRANSLATIONS.find((t) => t.id === tr)?.name ?? tr
  const plain = state.list?.map((v) => (state.list!.length > 1 ? `${v.verse} ` : '') + v.text).join(' ') ?? ''
  const keep = (e: React.SyntheticEvent) => e.preventDefault() // не забирати курсор із тексту
  return (
    <div className="bible-card" onMouseDown={keep} onPointerDown={keep}>
      <header>
        <BookOpen size={15} />
        <b>{title}</b>
        <div className="seg mini">
          {TRANSLATIONS.map((t) => (
            <button key={t.id} className={t.id === tr ? 'on' : ''} title={t.full} onClick={() => onTr(t.id)}>
              {t.name}
            </button>
          ))}
        </div>
        <button className="icon" aria-label="Закрити" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <div className="bible-text">
        {state.err ? (
          <p className="faint">{state.err}</p>
        ) : !state.list ? (
          <p className="faint">Завантажую…</p>
        ) : (
          state.list.map((v) => (
            <p key={v.verse}>
              <sup>{v.verse}</sup> {v.text}
            </p>
          ))
        )}
      </div>
      {state.list && (
        <footer>
          <button onClick={() => onInsert(`> ${plain}\n> — ${title} (${name})`)}>
            <Quote size={14} /> Вставити цитатою
          </button>
          <button onClick={() => void navigator.clipboard?.writeText(`${plain} (${title}, ${name})`)}>
            <Copy size={14} /> Копіювати
          </button>
          {onOpen && (
            <button onClick={onOpen}>
              <BookOpen size={14} /> Відкрити розділ
            </button>
          )}
        </footer>
      )}
    </div>
  )
}
