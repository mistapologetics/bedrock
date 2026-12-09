import { useEffect, useState } from 'react'
import { Cloud, CloudOff, ImageDown, KeyRound, Lock, LogOut, Monitor, RefreshCw, Smartphone, Unlink, Users } from 'lucide-react'
import { createVault, listDevices, listVaults, loginUrl, revokeDevice, type Account, type CloudVault, type Device, type Link } from './sync'
import { Modal } from './ui'
import { P2pSection } from './P2pSection'
import type { Entry } from './vault'
import { ChangePassword, EncryptSetup, ROLE_TEXT, Sharing, Unlock } from './Share'
import { saveMaster, type VaultKeys } from './crypto'
import type { Role } from './sync'

export type SyncStatus = 'off' | 'idle' | 'syncing' | 'error' | 'offline' | 'locked'

type Props = {
  localName: string
  account: Account | null
  signedIn: boolean
  link: Link | null
  status: SyncStatus
  error: string | null
  onLink(v: CloudVault): void
  onUnlink(): void
  /** Чи віддавати в хмару картинки й файли (інакше — лише нотатки) */
  onTextOnly(on: boolean): void
  onSignOut(): void
  onSyncNow(): void
  onClose(): void
  /** Для зашифрованого сейфу: чи є ключ на цьому пристрої */
  hasKey: boolean
  onUnlocked(): void
  onRole(r: Role): void
  /** Зашифрувати вже під'єднаний сейф: новий зашифрований сейф у хмарі замість старого */
  onEncrypt(keys: VaultKeys, master: Uint8Array): Promise<void>
  /** Відкрити «Стиснути зображення» (звільнити місце в хмарі) */
  onCompress(): void
  /** Дерево сейфу — для «Забрати всі вкладення» */
  tree: Entry[]
}

export const STATUS_TEXT: Record<SyncStatus, string> = {
  off: 'Синхронізацію вимкнено',
  idle: 'Синхронізовано',
  syncing: 'Синхронізую…',
  error: 'Помилка синхронізації',
  offline: 'Немає інтернету — синхронізую, щойно з’явиться',
  locked: 'Потрібен пароль шифрування',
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
  const [encrypt, setEncrypt] = useState(false)
  const [setup, setSetup] = useState(false)
  const [changing, setChanging] = useState(false)
  const [encrypting, setEncrypting] = useState(false)
  const [solo, setSolo] = useState(false) // у сейфі лише ми — тоді його можна зашифрувати

  // зашифрований сейф уже пов'язано, але ключа на цьому пристрої немає — потрібні дані ключа з хмари
  const needKey = !!p.link?.encrypted && !p.hasKey
  useEffect(() => {
    if (needKey && !vaults) listVaults().then(setVaults, (e) => setErr(e.message))
  }, [needKey, vaults])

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
      if (pick === 'new' && encrypt) return setSetup(true)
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
              <li>Нотатки бачите тільки ви — або ті, кого ви запросите до спільного сейфу.</li>
              <li>За бажанням — шифрування на пристрої: навіть сервер не бачитиме тексту.</li>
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
                      <b>
                        {v.encrypted && <Lock size={13} className="badge-ico" />}
                        {v.role && v.role !== 'owner' && <Users size={13} className="badge-ico" />}
                        {v.name}
                      </b>
                      <span className="small muted">
                        {v.role && v.role !== 'owner' ? `спільний від ${v.ownerName ?? '…'} · ви ${ROLE_TEXT[v.role]} · ` : v.members ? `спільний · учасників: ${v.members} · ` : ''}
                        {files(v.files)} · змінено {new Date(v.updatedAt).toLocaleDateString('uk-UA')}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            )}
            {pick === 'new' && !setup && (
              <label className="check">
                <input type="checkbox" checked={encrypt} onChange={(e) => setEncrypt(e.target.checked)} />
                <span>
                  <Lock size={13} /> Зашифрувати на пристрої <span className="muted small">— сервер не бачитиме тексту; без пароля чи коду відновлення нотатки з хмари не повернути</span>
                </span>
              </label>
            )}
            {setup && (
              <EncryptSetup
                onCancel={() => (setSetup(false), setEncrypt(false))}
                onReady={async ({ keys, master }) => {
                  setBusy(true)
                  try {
                    const cv = await createVault(p.localName, keys)
                    await saveMaster(cv.id, master)
                    p.onLink(cv)
                  } catch (e) {
                    setErr((e as Error).message)
                  } finally {
                    setBusy(false)
                  }
                }}
              />
            )}
            {(() => {
              const cv = pick !== 'new' ? vaults?.find((v) => v.id === pick) : undefined
              return cv?.encrypted && cv.keys ? <Unlock keys={cv.keys} name={cv.name} onUnlock={async (master) => (await saveMaster(cv.id, master), p.onLink(cv))} /> : null
            })()}
            {pick !== 'new' && <p className="small muted">Нотатки з хмари з’являться тут, а ваші — підуть у хмару. Якщо однакові назви з різним текстом — збережуться обидві версії.</p>}
            <div className="row">
              <button className="btn ghost" onClick={p.onSignOut}>
                Вийти
              </button>
              <button className="btn primary" hidden={setup || !!vaults?.find((v) => v.id === pick)?.encrypted} disabled={busy || vaults === null} onClick={connect}>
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
                <button className="link-btn small" onClick={p.onCompress}>
                  <ImageDown size={13} /> Стиснути зображення, щоб звільнити місце
                </button>
              </div>
            )}
            {p.error && p.status === 'error' && <p className="sync-error">{p.error}</p>}
            {needKey &&
              (() => {
                const cv = vaults?.find((v) => v.id === p.link!.vaultId)
                return cv?.keys ? <Unlock keys={cv.keys} name={cv.name} onUnlock={async (master) => (await saveMaster(cv.id, master), p.onUnlocked())} /> : <p className="muted small">Завантажую дані шифрування…</p>
              })()}
            {p.link.encrypted && !needKey && (
              <p className="small muted enc-note">
                <Lock size={13} /> Сейф зашифровано на пристрої: сервер бачить лише назви файлів.
                {p.link.role !== 'read' && p.link.role !== 'edit' && !changing && (
                  <button className="link-btn" onClick={() => setChanging(true)}>
                    Змінити пароль
                  </button>
                )}
              </p>
            )}
            {p.link.role !== 'read' && (
              <label className="check">
                <input type="checkbox" checked={!!p.link.textOnly} onChange={(e) => p.onTextOnly(e.target.checked)} />
                <span>
                  Лише нотатки — картинки й файли не віддавати в хмару
                  <span className="faint small"> — вони лишаються на цьому пристрої (для великих архівів і щоб не займати місце на сервері). Уже синхронізовані не чіпаємо.</span>
                </span>
              </label>
            )}
            {p.link.textOnly && <P2pSection tree={p.tree} />}
            {changing && <ChangePassword vaultId={p.link.vaultId} onDone={() => setChanging(false)} />}
            {!p.link.encrypted && solo && !encrypting && (
              <button className="link-btn enc-start" onClick={() => setEncrypting(true)}>
                <KeyRound size={13} /> Зашифрувати цей сейф на пристрої…
              </button>
            )}
            {encrypting && (
              <>
                <p className="small muted">У хмарі з’явиться зашифрований сейф із тими самими нотатками, а незашифровану копію буде видалено з сервера. На інших пристроях сейф треба буде під’єднати заново.</p>
                <EncryptSetup
                  onCancel={() => setEncrypting(false)}
                  onReady={async ({ keys, master }) => {
                    setBusy(true)
                    setErr(null)
                    try {
                      await p.onEncrypt(keys, master)
                      setEncrypting(false)
                    } catch (e) {
                      setErr((e as Error).message)
                    } finally {
                      setBusy(false)
                    }
                  }}
                />
                {busy && <p className="muted small">Шифрую й переношу нотатки…</p>}
              </>
            )}
            <Sharing vaultId={p.link.vaultId} encrypted={p.link.encrypted} onRole={p.onRole} onLeft={p.onUnlink} onMembers={(n, owner) => setSolo(owner && n <= 1)} />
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
