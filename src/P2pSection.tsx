import { useEffect, useState } from 'react'
import { Cloud, Download, Link2, Monitor, Smartphone, Unlink } from 'lucide-react'
import { buildState, onBuild, onRemote, remoteDevices } from './catalog'
import { fetchAll, stopFetch, useFetch } from './fetcher'
import { forgetPeer, pairCancel, pairConfirm, pairHost, pairJoin, usePeer } from './peer'
import type { Entry } from './vault'

const mb = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} КБ` : `${(b / 1024 / 1024).toFixed(b < 10 * 1024 * 1024 ? 1 : 0).replace('.', ',')} МБ`)
const isPhone = (n: string) => /android|iphone|ipad|mobile/i.test(n)
const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent)

/**
 * «Вкладення між вашими пристроями»: парування (один раз), каталог і «Забрати всі вкладення».
 * Показується для сейфу в режимі «Лише нотатки».
 */
export function P2pSection({ tree }: { tree: Entry[] }) {
  const p = usePeer()
  const f = useFetch()
  const [build, setBuild] = useState(buildState())
  const [, bump] = useState(0)
  const [mode, setMode] = useState<null | 'choose' | 'enter'>(null)
  const [code, setCode] = useState('')
  const [left, setLeft] = useState(0)
  useEffect(() => onBuild(setBuild), [])
  useEffect(() => onRemote(() => bump((x) => x + 1)), [])
  const pairing = p.pairing
  useEffect(() => {
    if (pairing?.step !== 'code') return
    const t = setInterval(() => setLeft(Math.max(0, Math.round((pairing.exp - Date.now()) / 1000))), 1000)
    setLeft(Math.max(0, Math.round((pairing.exp - Date.now()) / 1000)))
    return () => clearInterval(t)
  }, [pairing])
  const sources = remoteDevices()
  const onlinePeers = p.peers.filter((x) => p.online.includes(x.id))
  const idle = !pairing

  return (
    <div className="p2p">
      <h4>Вкладення між пристроями</h4>
      <p className="small muted">Картинки й файли не йдуть у хмару: коли потрібні, їх забирають напряму з іншого вашого пристрою. Сервер лише з’єднує пристрої й нічого не зберігає.</p>

      {p.follower && <p className="small muted">Передачею керує інша вкладка Бедрока — закрийте її, щоб керувати тут.</p>}

      {p.peers.length > 0 && (
        <div className="devices p2p-list">
          {p.peers.map((d) => {
            const on = p.online.includes(d.id)
            return (
              <div key={d.id} className="device">
                {isPhone(d.name) ? <Smartphone size={18} /> : <Monitor size={18} />}
                <span className="grow">
                  <b>{d.name}</b>
                  <small className={on ? 'on' : ''}>{on ? (p.linked.includes(d.id) ? 'в мережі · з’єднано' : 'в мережі') : 'не в мережі'}</small>
                </span>
                <button className="btn ghost small" onClick={() => confirm(`Забути «${d.name}»? Передача вкладень із ним припиниться.`) && void forgetPeer(d.id)}>
                  <Unlink size={14} /> Забути
                </button>
              </div>
            )
          })}
        </div>
      )}

      {idle && mode === null && (
        <button className="btn ghost p2p-add" onClick={() => setMode('choose')}>
          <Link2 size={15} /> {p.peers.length ? 'Додати ще пристрій' : 'Додати пристрій'}
        </button>
      )}
      {idle && mode === 'choose' && (
        <div className="p2p-box">
          <p className="small">Код потрібен лише цього першого разу — далі пристрої з’єднуються самі. На другому пристрої відкрийте цей самий розділ.</p>
          <div className="row">
            <button className="btn primary" onClick={() => (setMode(null), void pairHost())}>
              Показати код
            </button>
            <button className="btn" onClick={() => setMode('enter')}>
              Ввести код
            </button>
            <button className="btn ghost" onClick={() => setMode(null)}>
              Скасувати
            </button>
          </div>
        </div>
      )}
      {idle && mode === 'enter' && (
        <form
          className="p2p-box"
          onSubmit={(e) => {
            e.preventDefault()
            if (code.length >= 6) (setMode(null), void pairJoin(code), setCode(''))
          }}
        >
          <label className="small muted" htmlFor="p2p-code">
            Код з іншого пристрою
          </label>
          <input id="p2p-code" className="p2p-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} autoFocus autoCapitalize="characters" autoComplete="off" spellCheck={false} inputMode="text" placeholder="ABC234" />
          <div className="row">
            <button className="btn primary" type="submit" disabled={code.length < 6}>
              З’єднати
            </button>
            <button type="button" className="btn ghost" onClick={() => setMode(null)}>
              Скасувати
            </button>
          </div>
        </form>
      )}

      {pairing?.step === 'code' && (
        <div className="p2p-box">
          <p className="small">Введіть цей код на другому пристрої (розділ «Синхронізація» → «Вкладення між пристроями» → «Ввести код»):</p>
          <div className="p2p-bigcode" aria-live="polite">
            {pairing.code}
          </div>
          <p className="small muted">Чекаю на другий пристрій… діє ще {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</p>
          <button className="btn ghost" onClick={() => void pairCancel()}>
            Скасувати
          </button>
        </div>
      )}
      {pairing?.step === 'joining' && (
        <div className="p2p-box">
          <p className="small muted">З’єднуюсь…</p>
          <button className="btn ghost" onClick={() => void pairCancel()}>
            Скасувати
          </button>
        </div>
      )}
      {pairing?.step === 'verify' && (
        <div className="p2p-box">
          <p className="small">
            Перевірте, що на обох пристроях (<b>{pairing.peerName}</b>) однакові цифри. Це захищає від підміни — навіть сервер не зможе втрутитись.
          </p>
          <div className="p2p-bigcode" aria-live="polite">
            {pairing.sas}
          </div>
          {pairing.confirmed ? (
            <p className="small muted">Чекаю підтвердження з іншого пристрою…</p>
          ) : (
            <div className="row">
              <button className="btn primary" onClick={() => void pairConfirm(true)}>
                Збігаються
              </button>
              <button className="btn ghost" onClick={() => void pairConfirm(false)}>
                Не збігаються
              </button>
            </div>
          )}
        </div>
      )}
      {pairing?.step === 'done' && (
        <div className="p2p-box ok">
          <p className="small">
            Готово: «{pairing.peerName}» під’єднано. Далі пристрої з’єднуватимуться самі.
          </p>
          <button className="btn ghost" onClick={() => void pairCancel()}>
            Закрити
          </button>
        </div>
      )}
      {pairing?.step === 'fail' && (
        <div className="p2p-box">
          <p className="sync-error">{pairing.msg}</p>
          <button className="btn ghost" onClick={() => void pairCancel()}>
            Закрити
          </button>
        </div>
      )}

      {build.running && (
        <p className="small muted">
          Готую каталог вкладень цього пристрою: {build.done} з {build.total}…
        </p>
      )}
      {sources.length > 0 && (
        <p className="small muted">
          <Cloud size={13} className="badge-ico" /> Каталог на інших пристроях: {sources.map((d) => `${d.name} — ${d.count}`).join(', ')}
        </p>
      )}

      {p.peers.length > 0 && (
        <div className="p2p-get">
          {f.running ? (
            <>
              <div className="p2p-bar">
                <i style={{ width: `${Math.max(2, Math.min(100, f.bytesTotal ? (f.bytes / f.bytesTotal) * 100 : (f.done / Math.max(1, f.total)) * 100))}%` }} />
              </div>
              <p className="small muted">
                {f.done} з {f.total} · {mb(f.bytes)} з {mb(f.bytesTotal)}
                {f.speed > 0 && ` · ${mb(f.speed)}/с`}
              </p>
              {f.msg && <p className="small muted">{f.msg}</p>}
              {iOS && <p className="small">Тримайте екран увімкненим і Бедрок відкритим — iPhone зупиняє передачу, коли екран гасне. Після обриву вона продовжиться сама.</p>}
              <button className="btn ghost" onClick={stopFetch}>
                Зупинити
              </button>
            </>
          ) : (
            <>
              <button className="btn" disabled={!f.missing || !onlinePeers.length} onClick={() => void fetchAll(tree)}>
                <Download size={15} /> Забрати всі вкладення{f.missing ? ` (${f.missing})` : ''}
              </button>
              <p className="small muted">
                {f.msg ? f.msg : !f.missing ? 'Усі відомі вкладення вже тут.' : onlinePeers.length ? 'Потрібні нотатки забираються самі, щойно ви їх відкриваєте.' : 'Інший пристрій зараз не в мережі — відкрийте Бедрок на ньому.'}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  )
}
