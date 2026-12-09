// Публікація нотатки на окрему сторінку МІСТ і перемикач сповіщень з сервера.
import { useEffect, useState } from 'react'
import { BellRing, Check, Copy, ExternalLink, Globe, Lock, Trash2 } from 'lucide-react'
import { Sheet } from './ui'
import { disablePush, enablePush, publishNote, pushEnabled, pushSupported, slugOf, unpublishNote } from './cloud'
import { splitFrontmatter, stem, stringifyFrontmatter } from './md'

export const PUBLISHED_PROP = 'опубліковано'
export const COVER_PROP = 'обкладинка'
const COVERS = ['світанок', 'океан', 'ліс', 'ніч', 'папір', 'слива']

/** Текст для сторінки: без службової властивості з адресою. */
function pageText(text: string) {
  const { props, body, raw } = splitFrontmatter(text)
  if (!raw) return text
  const rest = props.filter((p) => p.key !== PUBLISHED_PROP)
  return (rest.length ? stringifyFrontmatter(rest) + '\n' : '') + body.replace(/^\n+/, '')
}

type Props = {
  path: string
  read(): Promise<string>
  signedIn: boolean
  encrypted: boolean
  onSignIn(): void
  /** записати адресу у властивості нотатки ('' — прибрати) */
  onUrl(url: string): Promise<void>
  /** записати обкладинку ('' — прибрати) */
  onCover?(value: string): Promise<void>
  onClose(): void
}

export function PublishSheet(p: Props) {
  const [url, setUrl] = useState<string | null>(null)
  const [cover, setCover] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    void p.read().then((t) => {
      const props = splitFrontmatter(t).props
      setUrl(props.find((x) => x.key === PUBLISHED_PROP)?.value.trim() || '')
      setCover(props.find((x) => x.key === COVER_PROP)?.value.trim() || '')
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.path])

  const run = async (job: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await job()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не вдалося.')
    } finally {
      setBusy(false)
    }
  }
  const publish = () =>
    run(async () => {
      const text = await p.read()
      const r = await publishNote(stem(p.path), pageText(text), (url && slugOf(url)) || undefined)
      if (r.url !== url) await p.onUrl(r.url)
      setUrl(r.url)
    })
  const unpublish = () =>
    run(async () => {
      const slug = url && slugOf(url)
      if (slug) await unpublishNote(slug)
      await p.onUrl('')
      setUrl('')
    })
  const copy = () => void navigator.clipboard?.writeText(url ?? '').then(() => (setCopied(true), setTimeout(() => setCopied(false), 1500)))

  return (
    <Sheet onClose={p.onClose} title="Опублікувати">
      <div className="sheet-body publish">
        {!p.signedIn ? (
          <>
            <p className="hint">Щоб поділитися нотаткою як сторінкою, увійдіть через МІСТ.</p>
            <button className="btn primary" onClick={p.onSignIn}>
              Увійти
            </button>
          </>
        ) : url === null ? (
          <p className="hint">…</p>
        ) : (
          <>
            {url ? (
              <div className="pub-link">
                <Globe size={17} />
                <a href={url} target="_blank" rel="noreferrer">
                  {url.replace(/^https?:\/\//, '')}
                </a>
                <button className="icon" title="Копіювати посилання" onClick={copy}>
                  {copied ? <Check size={17} /> : <Copy size={17} />}
                </button>
                <a className="icon" href={url} target="_blank" rel="noreferrer" title="Відкрити">
                  <ExternalLink size={17} />
                </a>
              </div>
            ) : (
              <p className="hint">«{stem(p.path)}» стане окремою сторінкою. Її побачить кожен, хто має посилання; у пошуковиках вона не з’явиться.</p>
            )}
            {p.encrypted && (
              <p className="pub-warn">
                <Lock size={15} /> Сейф зашифровано, але опублікована сторінка — ні: її текст збережеться на сервері відкритим.
              </p>
            )}
            {p.onCover && (
              <>
                <div className="create-label">Обкладинка сторінки</div>
                <div className="chips">
                  {COVERS.map((c) => (
                    <button key={c} className={`chip ${cover === c ? 'on' : ''}`} onClick={() => void p.onCover!(cover === c ? '' : c).then(() => setCover(cover === c ? '' : c))}>
                      {c}
                    </button>
                  ))}
                </div>
                <input className="input" placeholder="або адреса картинки https://…" defaultValue={/^https:/.test(cover) ? cover : ''} onBlur={(e) => { const v = e.target.value.trim(); if (v !== (/^https:/.test(cover) ? cover : '') && (!v || /^https:\/\//.test(v))) void p.onCover!(v).then(() => setCover(v)) }} />
              </>
            )}
            <p className="hint small">Зміни в нотатці самі не потрапляють на сторінку — натисніть «Оновити сторінку». Посилання [[…]] працюють, якщо ті нотатки теж опубліковані; вкладені фото й малюнки поки не показуються.</p>
            {error && <p className="error">{error}</p>}
            <div className="row-btns">
              <button className="btn primary" disabled={busy} onClick={publish}>
                <Globe size={17} /> {url ? 'Оновити сторінку' : 'Опублікувати'}
              </button>
              {url && (
                <button className="btn" disabled={busy} onClick={unpublish}>
                  <Trash2 size={17} /> Зняти з публікації
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </Sheet>
  )
}

/** Перемикач «нагадувати, навіть коли Бедрок закрито». */
export function PushToggle({ available, onChange }: { available: boolean; onChange?(on: boolean): void }) {
  const [on, setOn] = useState(pushEnabled)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!pushSupported()) return null
  if (!available) return <p className="hint small">Щоб нагадування приходили, навіть коли Бедрок закрито, увімкніть синхронізацію сейфу з МІСТ.</p>
  const toggle = async () => {
    setBusy(true)
    setError('')
    if (on) {
      await disablePush()
      setOn(false)
      onChange?.(false)
    } else {
      const e = await enablePush()
      if (e) setError(e)
      else (setOn(true), onChange?.(true))
    }
    setBusy(false)
  }
  return (
    <div className="push-toggle">
      <label>
        <input type="checkbox" checked={on} disabled={busy} onChange={toggle} />
        <BellRing size={16} /> Нагадувати, навіть коли Бедрок закрито
      </label>
      {error && <p className="error">{error}</p>}
    </div>
  )
}
