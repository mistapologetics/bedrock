// Модуль «Теми»: кілька кольорових оформлень замість однієї світлої й темної. Кожна має світлий і темний варіант
// (перемикаються, як і раніше, у «Ще» → тема).
import { useState } from 'react'
import { Check } from 'lucide-react'
import { activeSkin, setSkin, visibleSkins, type SkinId } from '../look'

export default function Themes() {
  const [skin, setS] = useState<SkinId>(activeSkin)
  return (
    <div className="skins">
      <p className="hint">Оберіть оформлення. Світлий чи темний варіант береться з вашого вибору теми («Ще» → тема).</p>
      <div className="skin-grid">
        {visibleSkins().map((k) => (
          <button key={k.id || 'def'} className={`skin ${skin === k.id ? 'on' : ''}`} onClick={() => (setSkin(k.id), setS(activeSkin()))} aria-pressed={skin === k.id}>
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
    </div>
  )
}
