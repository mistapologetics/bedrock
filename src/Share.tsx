// Спільні сейфи (учасники, запрошення) і шифрування (пароль, код відновлення) — частини вікна синхронізації.
import { useEffect, useState } from 'react'
import { Check, Copy, KeyRound, Link2, Lock, LogOut, Share2, UserMinus, Users } from 'lucide-react'
import { acceptInvite, createInvite, listMembers, listVaults, previewInvite, removeMember, revokeInvites, setMemberRole, updateKeys, type Member, type Role } from './sync'
import { createKeys, loadMaster, rewrapKeys, unlockKeys, type VaultKeys } from './crypto'
import { Sheet } from './ui'

export const ROLE_TEXT: Record<Role, string> = { owner: 'власник', edit: 'може редагувати', read: 'лише читає' }

// ---------- Новий зашифрований сейф: пароль → код відновлення ----------

export function EncryptSetup({ onReady, onCancel }: { onReady(r: { keys: VaultKeys; master: Uint8Array }): void; onCancel(): void }) {
  const [pass, setPass] = useState('')
  const [again, setAgain] = useState('')
  const [made, setMade] = useState<{ keys: VaultKeys; master: Uint8Array; recovery: string } | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const weak = pass.length > 0 && pass.length < 10
  const differ = again.length > 0 && again !== pass

  if (made)
    return (
      <div className="enc-box">
        <h4>
          <KeyRound size={16} /> Код відновлення
        </h4>
        <p className="small">Якщо забудете пароль, відкрити сейф можна лише цим кодом. Ми його не зберігаємо й не зможемо нагадати. Запишіть на папері або в менеджері паролів.</p>
        <code className="recovery">{made.recovery}</code>
        <button className="btn ghost small" onClick={() => void navigator.clipboard?.writeText(made.recovery)}>
          <Copy size={14} /> Копіювати
        </button>
        <label className="check">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> Я зберіг код відновлення
        </label>
        <div className="row">
          <button className="btn ghost" onClick={onCancel}>
            Скасувати
          </button>
          <button className="btn primary" disabled={!saved} onClick={() => onReady(made)}>
            <Lock size={15} /> Створити зашифрований сейф
          </button>
        </div>
      </div>
    )

  return (
    <form
      className="enc-box"
      onSubmit={async (e) => {
        e.preventDefault()
        if (weak || differ || !pass) return
        setBusy(true)
        setMade(await createKeys(pass))
        setBusy(false)
      }}
    >
      <h4>
        <Lock size={16} /> Пароль шифрування
      </h4>
      <p className="small">Його знатимете лише ви — не пароль від МІСТ. Вміст нотаток шифрується на пристрої; сервер бачить лише назви файлів і розмір.</p>
      <input type="password" autoComplete="new-password" placeholder="Пароль (від 10 знаків)" value={pass} onChange={(e) => setPass(e.target.value)} autoFocus />
      <input type="password" autoComplete="new-password" placeholder="Ще раз" value={again} onChange={(e) => setAgain(e.target.value)} />
      {weak && <p className="sync-error">Задовгий пароль надійніший — хоча б 10 знаків.</p>}
      {differ && <p className="sync-error">Паролі не збігаються.</p>}
      <div className="row">
        <button type="button" className="btn ghost" onClick={onCancel}>
          Без шифрування
        </button>
        <button className="btn primary" disabled={busy || !pass || weak || again !== pass}>
          {busy ? 'Готую ключі…' : 'Далі'}
        </button>
      </div>
    </form>
  )
}

// ---------- Змінити пароль шифрування ----------

export function ChangePassword({ vaultId, onDone }: { vaultId: number; onDone(): void }) {
  const [pass, setPass] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const weak = pass.length > 0 && pass.length < 10
  return (
    <form
      className="enc-box"
      onSubmit={async (e) => {
        e.preventDefault()
        if (weak || pass !== again) return
        setBusy(true)
        setErr(null)
        try {
          const master = await loadMaster(vaultId)
          const keys = (await listVaults()).find((v) => v.id === vaultId)?.keys
          if (!master || !keys) throw new Error('Спершу відкрийте сейф на цьому пристрої.')
          await updateKeys(vaultId, await rewrapKeys(keys, master, pass))
          onDone()
        } catch (x) {
          setErr((x as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      <h4>
        <KeyRound size={16} /> Новий пароль шифрування
      </h4>
      <p className="small">На інших пристроях, де сейф уже відкрито, нічого вводити не треба. Код відновлення лишається той самий.</p>
      <input type="password" autoComplete="new-password" placeholder="Новий пароль (від 10 знаків)" value={pass} onChange={(e) => setPass(e.target.value)} autoFocus />
      <input type="password" autoComplete="new-password" placeholder="Ще раз" value={again} onChange={(e) => setAgain(e.target.value)} />
      {weak && <p className="sync-error">Хоча б 10 знаків.</p>}
      {again && again !== pass && <p className="sync-error">Паролі не збігаються.</p>}
      {err && <p className="sync-error">{err}</p>}
      <div className="row">
        <button type="button" className="btn ghost" onClick={onDone}>
          Скасувати
        </button>
        <button className="btn primary" disabled={busy || !pass || weak || pass !== again}>
          {busy ? 'Зберігаю…' : 'Змінити пароль'}
        </button>
      </div>
    </form>
  )
}

// ---------- Розблокувати зашифрований сейф на цьому пристрої ----------

export function Unlock({ keys, name, onUnlock }: { keys: VaultKeys; name: string; onUnlock(master: Uint8Array): void }) {
  const [secret, setSecret] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="enc-box"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setErr(null)
        try {
          onUnlock(await unlockKeys(keys, secret))
        } catch (x) {
          setErr((x as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      <h4>
        <Lock size={16} /> «{name}» зашифровано
      </h4>
      <p className="small">Введіть пароль шифрування цього сейфу (або код відновлення). На цьому пристрої його більше не питатимемо.</p>
      <input type="password" autoComplete="current-password" placeholder="Пароль або код відновлення" value={secret} onChange={(e) => setSecret(e.target.value)} autoFocus />
      {err && <p className="sync-error">{err}</p>}
      <button className="btn primary" disabled={busy || !secret}>
        {busy ? 'Перевіряю…' : 'Відкрити'}
      </button>
    </form>
  )
}

// ---------- Учасники спільного сейфу ----------

export function Sharing({ vaultId, encrypted, onRole, onLeft, onMembers }: { vaultId: number; encrypted?: boolean; onRole(r: Role): void; onLeft(): void; onMembers?(count: number, owner: boolean): void }) {
  const [data, setData] = useState<{ role: Role; members: Member[]; invites: number } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [invite, setInvite] = useState<{ url: string; role: 'edit' | 'read' } | null>(null)
  const [newRole, setNewRole] = useState<'edit' | 'read'>('edit')
  const [copied, setCopied] = useState(false)
  const load = () =>
    listMembers(vaultId)
      .then((d) => (setData(d), onRole(d.role), onMembers?.(d.members.length, d.role === 'owner')))
      .catch((e) => setErr(e.message))
  useEffect(() => void load(), [vaultId]) // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (fn: () => Promise<unknown>) => {
    setErr(null)
    try {
      await fn()
      await load()
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  if (!data) return err ? <p className="sync-error">{err}</p> : null
  const owner = data.role === 'owner'
  const others = data.members.length > 1

  return (
    <div className="sharing">
      <h4>
        <Users size={14} /> Спільний доступ {others && `· ${data.members.length}`}
      </h4>
      {encrypted && owner && <p className="small muted">Зашифрований сейф не можна зробити спільним.</p>}
      {(others || !owner) &&
        data.members.map((m) => (
          <div key={m.user} className="member">
            <span className="avatar">{m.avatar ? <img src={m.avatar} alt="" /> : m.name.slice(0, 1)}</span>
            <span className="grow">
              <b>
                {m.name}
                {m.me && ' (ви)'}
              </b>
              {owner && m.role !== 'owner' ? (
                <select value={m.role} onChange={(e) => act(() => setMemberRole(vaultId, m.user, e.target.value as Role))} aria-label={`Роль: ${m.name}`}>
                  <option value="edit">може редагувати</option>
                  <option value="read">лише читає</option>
                </select>
              ) : (
                <small>{ROLE_TEXT[m.role]}</small>
              )}
            </span>
            {owner && m.role !== 'owner' && (
              <button className="icon" title="Вилучити зі сейфу" onClick={() => confirm(`Вилучити ${m.name} зі спільного сейфу?`) && act(() => removeMember(vaultId, m.user))}>
                <UserMinus size={16} />
              </button>
            )}
          </div>
        ))}
      {owner && !encrypted && (
        <div className="invite">
          {invite ? (
            <>
              <p className="small">Надішліть це посилання. Воно діє 7 днів; хто відкриє — увійде через МІСТ і {invite.role === 'edit' ? 'зможе редагувати' : 'зможе лише читати'}.</p>
              <code className="invite-url">{invite.url}</code>
              <div className="row">
                <button
                  className="btn ghost small"
                  onClick={() => {
                    void navigator.clipboard?.writeText(invite.url)
                    setCopied(true)
                  }}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? 'Скопійовано' : 'Копіювати'}
                </button>
                {'share' in navigator && (
                  <button className="btn ghost small" onClick={() => navigator.share({ title: 'Запрошення до сейфу Бедрока', url: invite.url }).catch(() => {})}>
                    <Share2 size={14} /> Надіслати
                  </button>
                )}
              </div>
            </>
          ) : (
            <div className="row">
              <select value={newRole} onChange={(e) => setNewRole(e.target.value as 'edit' | 'read')} aria-label="Що зможе запрошений">
                <option value="edit">може редагувати</option>
                <option value="read">лише читає</option>
              </select>
              <button className="btn ghost small" onClick={() => act(async () => setInvite({ ...(await createInvite(vaultId, newRole)), role: newRole }))}>
                <Link2 size={14} /> Запросити людину
              </button>
            </div>
          )}
          {data.invites > 0 && (
            <button className="link-btn" onClick={() => act(async () => (await revokeInvites(vaultId), setInvite(null)))}>
              Скасувати всі посилання-запрошення ({data.invites})
            </button>
          )}
        </div>
      )}
      {!owner && (
        <button
          className="btn ghost small"
          onClick={() =>
            confirm('Вийти зі спільного сейфу? Нотатки лишаться на цьому пристрої, але більше не синхронізуватимуться.') &&
            act(async () => {
              const me = data.members.find((m) => m.me)
              if (me) await removeMember(vaultId, me.user)
              onLeft()
            })
          }
        >
          <LogOut size={14} /> Вийти зі спільного сейфу
        </button>
      )}
      {err && <p className="sync-error">{err}</p>}
    </div>
  )
}

// ---------- Прийняти запрошення ----------

export function InviteSheet({
  code,
  signedIn,
  canFolder,
  onLogin,
  onJoined,
  onClose,
}: {
  code: string
  signedIn: boolean
  canFolder: boolean
  onLogin(): void
  onJoined(v: { id: number; name: string; role: Role }, where: 'browser' | 'folder'): void
  onClose(): void
}) {
  const [info, setInfo] = useState<{ vault: { id: number; name: string }; owner: string; role: Role; mine: boolean } | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (signedIn) previewInvite(code).then(setInfo, (e) => setErr(e.message))
  }, [code, signedIn])
  const join = async (where: 'browser' | 'folder') => {
    if (!info) return
    setBusy(true)
    try {
      const v = await acceptInvite(code)
      onJoined({ ...v, role: info.role }, where)
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Sheet onClose={onClose} title="Запрошення до сейфу">
      <div className="sheet-body invite-sheet">
        {!signedIn ? (
          <>
            <p>Вас запросили до спільного сейфу в Бедроку. Щоб приєднатися, увійдіть через акаунт МІСТ — запрошення не загубиться.</p>
            <button className="btn primary big" onClick={onLogin}>
              Увійти через МІСТ
            </button>
          </>
        ) : err ? (
          <p className="sync-error">{err}</p>
        ) : !info ? (
          <p className="muted">Перевіряю запрошення…</p>
        ) : info.mine ? (
          <p>Це ваш власний сейф «{info.vault.name}».</p>
        ) : (
          <>
            <p>
              <b>{info.owner}</b> запрошує вас до сейфу <b>«{info.vault.name}»</b> — ви {info.role === 'edit' ? 'зможете читати й редагувати нотатки' : 'зможете лише читати нотатки'}.
            </p>
            <p className="small muted">Сейф з’явиться на цьому пристрої окремо від ваших нотаток — нічого не змішається.</p>
            <button className="btn primary big" disabled={busy} onClick={() => join('browser')}>
              Приєднатися
            </button>
            {canFolder && (
              <button className="btn ghost" disabled={busy} onClick={() => join('folder')}>
                Приєднатися й зберігати в папці на диску…
              </button>
            )}
          </>
        )}
      </div>
    </Sheet>
  )
}
