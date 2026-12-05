import { useEffect, useState } from 'react'
import { Cloud, CloudOff, LogOut, Monitor, RefreshCw, Smartphone, Unlink } from 'lucide-react'
import { createVault, listDevices, listVaults, loginUrl, revokeDevice, type Account, type CloudVault, type Device, type Link } from './sync'
import { Modal } from './ui'

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'error' | 'offline'

type Props = {
  localName: string
  account: Account | null
  signedIn: boolean
  link: Link | null
  status: SyncStatus
  error: string | null
  onLink(v: CloudVault): void
  onUnlink(): void
  onSignOut(): void
  onSyncNow(): void
  onClose(): void
}

export const STATUS_TEXT: Record<SyncStatus, string> = {
  off: 'Синхронізацію вимкнено',
  idle: 'Синхронізовано',
  syncing: 'Синхронізую…',
  error: 'Помилка синхронізації',
  offline: 'Немає інтернету — синхронізую, щойно з’явиться',
}

const files = (n: number) => {
  const d = n % 10, h = n % 100
  return `${n} ${d === 1 && h !== 11 ? 'файл' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'файли' : 'файлів'}`
}

const mb = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} КБ` : `${(b / 1024 / 1024).toFixed(b < 10 * 1024 * 1024 ? 1 : 0).replace('.', ',')} МБ`)

const ago = (t?: number) => {
  if (!t) return 'ще не було'
  const s = Math.round((Date.now() - t) / 1000)
  if (s < 10) return 'щойно'
  if (s < 60) return `${s} с тому`
  if (s < 3600) return `${Math.round(s / 60)} хв тому`
  return new Date(t).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function SyncPanel(p: Props) {
  const [vaults, setVaults] = useState<CloudVault[] | null>(null)
  const [pick, setPick] = useState<number | 'new'>('new')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [, tick] = useState(0)

  useEffect(() => {
    if (!p.signedIn || p.link) return
    listVaults()
      .then((list) => {
        setVaults(list)
        const same = list.find((v) => v.name === p.localName)
        setPick(same ? same.id : 'new')
      })
      .catch((e) => setErr(e.message))
  }, [p.signedIn, p.link, p.localName])

  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 15_000)
    return () => clearInterval(t)
  }, [])

  const connect = async () => {
    setBusy(true)
    setErr(null)
    try {
      p.onLink(pick === 'new' ? await createVault(p.localName) : vaults!.find((v) => v.id === pick)!)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal onClose={p.onClose}>
      <div className="sync">
        <div className="sync-head">
          <span className={`sync-orb ${p.status}`}>{p.status === 'off' ? <CloudOff size={20} /> : <Cloud size={20} />}</span>
          <div>
            <h3>Синхронізація</h3>
            <p className="muted small">Нотатки однакові на всіх ваших пристроях — через акаунт МІСТ.</p>
          </div>
        </div>

        {!p.signedIn ? (
          <>
            <ul className="sync-points">
              <li>Працює й без інтернету: зміни підтягнуться, щойно з’явиться зв’язок.</li>
              <li>Якщо одну нотатку змінили на двох пристроях — збережуться обидві версії.</li>
              <li>Нотатки бачите тільки ви.</li>
            </ul>
            <a className="btn primary big" href={loginUrl()}>
              Увійти через МІСТ
            </a>
          </>
        ) : !p.link ? (
          <>
            <p>
              Ви увійшли як <b>{p.account?.name ?? '…'}</b>. З яким сейфом у хмарі пов’язати «{p.localName}»?
            </p>
            {vaults === null && !err ? (
              <p className="muted">Завантажую…</p>
            ) : (
              <div className="sync-vaults">
                <label className={`sync-vault ${pick === 'new' ? 'on' : ''}`}>
                  <input type="radio" checked={pick === 'new'} onChange={() => setPick('new')} />
                  <span>
                    <b>Новий сейф «{p.localName}»</b>
                    <span className="small muted">Ваші нотатки з цього пристрою підуть у хмару</span>
                  </span>
                </label>
                {vaults?.map((v) => (
                  <label key={v.id} className={`sync-vault ${pick === v.id ? 'on' : ''}`}>
                    <input type="radio" checked={pick === v.id} onChange={() => setPick(v.id)} />
                    <span>
                      <b>{v.name}</b>
                      <span className="small muted">
                        {files(v.files)} · змінено {new Date(v.updatedAt).toLocaleDateString('uk-UA')}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {pick !== 'new' && <p className="small muted">Нотатки з хмари з’являться тут, а ваші — підуть у хмару. Якщо однакові назви з різним текстом — збережуться обидві версії.</p>}
            <div className="row">
              <button className="btn ghost" onClick={p.onSignOut}>
                Вийти
              </button>
              <button className="btn primary" disabled={busy || vaults === null} onClick={connect}>
                Підключити
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="sync-card">
              <div>
                <span className="small muted">Акаунт</span>
                <b>{p.account?.name ?? '…'}</b>
              </div>
              <div>
                <span className="small muted">Сейф у хмарі</span>
                <b>{p.link.vaultName}</b>
              </div>
              <div>
                <span className="small muted">Стан</span>
                <b className={`sync-state ${p.status}`}>{STATUS_TEXT[p.status]}</b>
              </div>
              <div>
                <span className="small muted">Востаннє</span>
                <b>{ago(p.link.lastSync)}</b>
              </div>
            </div>
            {p.account?.usage && (
              <div className="sync-usage" title="Скільки місця займають ваші нотатки в хмарі МІСТ">
                <div>
                  <i style={{ width: `${Math.max(1, Math.min(100, (p.account.usage.bytes / p.account.usage.limit) * 100))}%` }} />
                </div>
                <span className="small muted">
                  У хмарі: {mb(p.account.usage.bytes)} з {mb(p.account.usage.limit)}
                </span>
              </div>
            )}
            {p.error && p.status === 'error' && <p className="sync-error">{p.error}</p>}
            <Devices onSignOut={p.onSignOut} />
            <div className="sync-actions">
              <button className="btn primary" disabled={p.status === 'syncing'} onClick={p.onSyncNow}>
                <RefreshCw size={15} className={p.status === 'syncing' ? 'spin' : ''} /> Синхронізувати зараз
              </button>
              <button className="btn ghost" onClick={() => confirm('Від’єднати цей сейф від хмари? Нотатки лишаться і тут, і в хмарі.') && p.onUnlink()}>
                <Unlink size={15} /> Від’єднати
              </button>
              <button className="btn ghost" onClick={p.onSignOut}>
                <LogOut size={15} /> Вийти
              </button>
            </div>
          </>
        )}
        {err && <p className="sync-error">{err}</p>}
      </div>
    </Modal>
  )
}

// Пристрої, на яких виконано вхід (кожен має свій ключ). Чужий чи загублений — «Від’єднати».
function Devices({ onSignOut }: { onSignOut(): void }) {
  const [list, setList] = useState<Device[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const load = () =>
    listDevices()
      .then(setList)
      .catch((e) => setErr(e.message))
  useEffect(() => void load(), [])
  const drop = async (d: Device) => {
    if (d.current) return confirm('Вийти на цьому пристрої? Нотатки лишаться тут, але синхронізація зупиниться.') && onSignOut()
    if (!confirm(`Від’єднати «${d.device}»? Там знадобиться увійти знову, щоб синхронізувати.`)) return
    try {
      await revokeDevice(d.id)
      await load()
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  if (!list) return err ? <p className="sync-error">{err}</p> : null
  return (
    <div className="devices">
      <h4>Пристрої · {list.length}</h4>
      {list.map((d) => {
        const phone = /android|iphone|ipad|mobile|телефон/i.test(d.device)
        return (
          <div key={d.id} className={`device ${d.current ? 'current' : ''}`}>
            {phone ? <Smartphone size={18} /> : <Monitor size={18} />}
            <span className="grow">
              <b>{d.device}</b>
              <small>{d.current ? 'цей пристрій' : d.lastUsed ? `був ${ago(new Date(d.lastUsed).getTime())}` : `підключено ${new Date(d.createdAt).toLocaleDateString('uk-UA')}`}</small>
            </span>
            <button className="btn ghost small" onClick={() => drop(d)}>
              {d.current ? 'Вийти' : 'Від’єднати'}
            </button>
          </div>
        )
      })}
      {err && <p className="sync-error">{err}</p>}
    </div>
  )
}
