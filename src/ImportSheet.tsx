// Вікно імпорту нотаток: вибір архіву (.zip, .rar) чи файлів, хід роботи й кнопка «Скасувати».
import { useEffect, useRef, useState } from 'react'
import { FileInput, ImageDown } from 'lucide-react'
import type { Vault } from './vault'
import type { ImportResult, PackChoice, Progress, ScanInfo } from './importer'
import { Sheet } from './ui'

type Props = {
  vault: Vault
  onClose: () => void
  /** перечитати сейф (з'явилися нові файли) */
  reload: () => Promise<void>
  onDone: (r: ImportResult) => void
  say: (text: string) => void
}

const mb = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} ГБ` : `${Math.max(1, Math.round(n / 1024 ** 2))} МБ`)

export function ImportSheet({ vault, onClose, reload, onDone, say }: Props) {
  const [busy, setBusy] = useState<Progress | null>(null)
  // запитання «Стиснути картинки?» — імпорт чекає на відповідь
  const [ask, setAsk] = useState<ScanInfo | null>(null)
  const answer = useRef<((c: PackChoice) => void) | null>(null)
  const abort = useRef<AbortController | null>(null)
  // закрили вікно посеред імпорту — зупиняємо його (інакше воркер і запис тривали б невидимо)
  useEffect(
    () => () => {
      abort.current?.abort()
      answer.current?.(null)
    },
    [],
  )
  const reply = (c: PackChoice) => {
    const f = answer.current
    answer.current = null
    setAsk(null)
    f?.(c)
  }

  const start = async (picked: File[]) => {
    if (!picked.length) return
    const ctl = (abort.current = new AbortController())
    const total = picked.reduce((a, f) => a + f.size, 0)
    setBusy({ text: `Відкриваю ${picked.length > 1 ? `${picked.length} файли` : `«${picked[0].name}»`} (${mb(total)})…` })
    try {
      const { importFiles } = await import('./importer')
      const r = await importFiles(vault, picked, {
        signal: ctl.signal,
        onProgress: setBusy,
        decide: (info) =>
          new Promise<PackChoice>((res) => {
            answer.current = res
            setAsk(info)
          }),
      })
      await reload()
      onClose()
      onDone(r)
      const parts = [`нотаток — ${r.notes}`]
      if (r.other) parts.push(`інших файлів — ${r.other}`)
      if (r.packed) parts.push(`стиснуто картинок — ${r.packed}, зекономлено ${mb(r.saved)}`)
      if (r.skipped) parts.push(`пропущено — ${r.skipped}`)
      if (r.ignored) parts.push(`службових не чіпав — ${r.ignored}`)
      say(`Імпортовано в «${r.folder}»: ${parts.join(', ')}`)
    } catch (x) {
      await reload().catch(() => {})
      if ((x as Error).name === 'AbortError') say('Імпорт скасовано — те, що встигло записатися, лишилося в новій папці')
      else say('Не вдалося імпортувати: ' + ((x as Error).message || 'невідома помилка'))
    } finally {
      abort.current = null
      setBusy(null)
    }
  }

  const pct = busy?.total ? Math.min(100, Math.round(((busy.done ?? 0) / busy.total) * 100)) : null
  return (
    <Sheet onClose={onClose} title="Імпорт нотаток">
      <div className="sheet-body import">
        {!ask && <p className="hint">Виберіть архів або файли — Бедрок сам розпізнає, звідки вони. Усе потрапить в окрему папку, ваші нотатки не зміняться.</p>}
        {!ask && <ul className="import-how">
          <li>
            <b>Notion</b> — Settings → Export all workspace content → формат <i>Markdown & CSV</i>. Виберіть отриманий .zip.
          </li>
          <li>
            <b>Google Keep</b> — takeout.google.com → лише «Keep» → завантажте .zip.
          </li>
          <li>
            <b>Obsidian, Bear, Joplin, інші</b> — .zip чи .rar з .md-файлами або кілька .md/.txt. Службове (.obsidian, .git, venv, node_modules) пропускається, а великі архіви читаються частинами. (Папку Obsidian можна й просто відкрити як сейф.)
          </li>
        </ul>}
        {ask ? (
          <PackAsk info={ask} onAnswer={reply} />
        ) : busy ? (
          <div className="import-run" role="status" aria-live="polite">
            <div className={`plan-bar ${pct === null ? 'busy' : ''}`}>
              <i style={pct === null ? undefined : { width: `${pct}%` }} />
            </div>
            <p className="faint small">
              {busy.text}
              {busy.total ? ` · ${busy.done ?? 0} з ${busy.total}` : ''}
            </p>
            <button className="btn ghost" onClick={() => abort.current?.abort()}>
              Скасувати
            </button>
          </div>
        ) : (
          <label className="btn primary big wide">
            <FileInput size={18} /> Вибрати .zip, .rar або файли
            <input
              type="file"
              hidden
              multiple
              accept=".zip,.rar,.md,.txt,.markdown,application/zip,application/vnd.rar,application/x-rar-compressed"
              onChange={(e) => {
                const picked = [...(e.target.files ?? [])]
                e.target.value = ''
                void start(picked)
              }}
            />
          </label>
        )}
      </div>
    </Sheet>
  )
}

const plural = (n: number, one: string, few: string, many: string) => {
  const d = n % 10
  const h = n % 100
  return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many
}
const when = (sec: number) => (sec < 90 ? 'близько хвилини' : sec < 3600 ? `≈ ${Math.round(sec / 60)} хв` : `≈ ${(sec / 3600).toFixed(1)} год`)

/** «Стиснути картинки?» — з оцінкою, скільки вийде і скільки це забере часу. */
function PackAsk({ info, onAnswer }: { info: ScanInfo; onAnswer: (c: PackChoice) => void }) {
  const times = info.imageBytes / Math.max(1, info.packedBytes)
  const rest = info.bytes - info.imageBytes
  const raw = info.bytes
  const packed = rest + info.packedBytes
  const tight = info.free !== null && raw > info.free * 0.9
  const fits = info.free === null || packed <= info.free * 0.9
  return (
    <div className="import-run">
      <p>
        В архіві <b>{info.images.toLocaleString('uk')}</b> {plural(info.images, 'картинка', 'картинки', 'картинок')} — <b>{mb(info.imageBytes)}</b> (разом з нотатками {mb(raw)}).
        Стиснуті у WebP вони займуть ≈ <b>{mb(info.packedBytes)}</b>
        {times >= 1.3 ? ` — у ${times >= 2.5 ? Math.round(times) : times.toFixed(1)} ${times >= 2.5 ? plural(Math.round(times), 'раз', 'рази', 'разів') : 'раза'} менше` : ''}. На око якість майже не змінюється, посилання в нотатках виправляться самі.
      </p>
      <p className="faint small">Це зробить ваш пристрій, без інтернету й без сервера: {when(info.seconds)}. Оригінали в сейф не потраплять — лише стиснуті копії.</p>
      {tight && (
        <p className={fits ? 'faint small' : 'error'}>
          {fits ? `Без стиснення в сховищі браузера (вільно ≈ ${mb(info.free!)}) було б тісно.` : `Навіть стиснуті вони не влізуть у сховище браузера (вільно ≈ ${mb(info.free!)}). Відкрийте сейф-папку на диску.`}
        </p>
      )}
      <div className="row-btns">
        <button className="btn primary" onClick={() => onAnswer('pack')}>
          <ImageDown size={16} /> Стиснути й імпортувати
        </button>
        <button className="btn ghost" onClick={() => onAnswer('keep')}>
          Як є ({mb(raw)})
        </button>
        <button className="btn ghost" onClick={() => onAnswer(null)}>
          Скасувати
        </button>
      </div>
    </div>
  )
}
