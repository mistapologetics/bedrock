// «Вигляд»: кольорова тема, шрифт і розмір нотаток. Кожен варіант показано самим шрифтом — одразу видно, який читається краще.
import { useState } from 'react'
import { Check } from 'lucide-react'
import { FONTS, SIZES, activeSkin, getFont, getSize, setFont, setSize, setSkin, setWinter, visibleSkins, winterSeason, type FontId, type SizeId, type SkinId } from './look'

export function Look() {
  const [font, setF] = useState<FontId>(getFont)
  const [size, setS] = useState<SizeId>(getSize)
  const [winter, setW] = useState(() => activeSkin() === 'winter')
  const [skin, setK] = useState<SkinId>(activeSkin)
  const px = SIZES.find((s) => s.id === size)!.px
  return (
    <div className="sheet-body look">
      <p className="hint">Тема, шрифт і розмір — лише на цьому пристрої. Змінюється одразу, нічого перезавантажувати не треба. Світлий чи темний варіант теми — у меню «Ще».</p>
      <h4 className="look-h">Тема</h4>
      <div className="skin-grid">
        {visibleSkins().map((k) => (
          <button
            key={k.id || 'def'}
            className={`skin ${skin === k.id ? 'on' : ''}`}
            onClick={() => (setSkin(k.id), setK(activeSkin()), setW(activeSkin() === 'winter'))}
            aria-pressed={skin === k.id}
          >
            <span className="skin-sw">
              <i style={{ background: k.c[0] }} />
              <i style={{ background: k.c[1] }} />
              <i style={{ background: k.c[2] }} />
            </span>
            <b>
              {k.name} {skin === k.id && <Check size={14} />}
            </b>
            <span className="faint small">{k.note}</span>
          </button>
        ))}
      </div>
      {winterSeason() !== null && (
        <>
          <h4 className="look-h">Зимова тема зі снігом</h4>
          <div className="seg">
            {[true, false].map((on) => (
              <button key={String(on)} className={winter === on ? 'on' : ''} onClick={() => (setWinter(on), setW(on))}>
                {on ? 'Увімкнена' : 'Вимкнена'}
              </button>
            ))}
          </div>
          <p className="hint">Діє до кінця лютого, потім вимкнеться сама.</p>
        </>
      )}
      <h4 className="look-h">Розмір тексту</h4>
      <div className="seg">
        {SIZES.map((s) => (
          <button key={s.id} className={size === s.id ? 'on' : ''} onClick={() => (setSize(s.id), setS(s.id))}>
            {s.name}
          </button>
        ))}
      </div>
      <h4 className="look-h">Шрифт нотаток</h4>
      <div className="look-fonts">
        {FONTS.map((f) => (
          <button key={f.id} className={`look-font ${font === f.id ? 'on' : ''}`} onClick={() => (setFont(f.id), setF(f.id))} aria-pressed={font === f.id}>
            <span className="look-sample" style={{ fontFamily: f.stack, fontSize: Math.min(px, 20) }}>
              Благодать і правда — Grace and truth 123
            </span>
            <span className="look-name">
              <b>{f.name}</b> <span className="faint small">— {f.note}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
