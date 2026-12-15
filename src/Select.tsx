// Спільне для вибору кількох (навігатор і головна): прапорець, панель дій, довге торкання.
import { useRef } from 'react'
import { Check, FolderInput, Trash2, X } from 'lucide-react'

export function SelBox({ on, name, onClick, className = '' }: { on: boolean; name: string; onClick(): void; className?: string }) {
  return (
    <button className={`nsel ${on ? 'on' : ''} ${className}`} role="checkbox" aria-checked={on} aria-label={`Вибрати «${name}»`} onClick={onClick}>
      {on && <Check size={13} strokeWidth={3} />}
    </button>
  )
}

export function SelectionBar({ count, onMove, onDelete, onCancel, className = '' }: { count: number; onMove(): void; onDelete(): void; onCancel(): void; className?: string }) {
  return (
    <div className={`nsel-bar ${className}`} role="toolbar" aria-label="Дії з вибраним">
      <div className="nsel-top">
        <b className="nsel-count">{count ? `Вибрано ${count}` : 'Торкніться, щоб вибрати'}</b>
        <button className="icon" aria-label="Скасувати вибір" title="Скасувати (Esc)" onClick={onCancel}>
          <X size={17} />
        </button>
      </div>
      <div className="nsel-acts">
        <button disabled={!count} onClick={onMove}>
          <FolderInput size={16} /> Перемістити
        </button>
        <button className="danger" disabled={!count} onClick={onDelete}>
          <Trash2 size={16} /> У кошик
        </button>
      </div>
    </div>
  )
}

/** Довге торкання (телефон) вибирає елемент; `fired` каже, що наступний клік треба проковтнути. */
export function usePress(onLong: (path: string) => void) {
  const fired = useRef(false)
  const st = useRef<{ t: number; x: number; y: number } | null>(null)
  const stop = () => (clearTimeout(st.current?.t), (st.current = null))
  const bind = (path: string) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') return
      fired.current = false
      clearTimeout(st.current?.t)
      st.current = {
        x: e.clientX,
        y: e.clientY,
        t: window.setTimeout(() => {
          fired.current = true
          navigator.vibrate?.(12)
          onLong(path)
        }, 480),
      }
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = st.current
      if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) stop()
    },
    onPointerUp: stop,
    onPointerCancel: stop,
  })
  return { fired, bind }
}
