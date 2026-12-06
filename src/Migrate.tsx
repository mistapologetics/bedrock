// Перенесення сейфу між браузером і папкою на диску (в обидва боки). Копіюємо, нічого не видаляючи в старому.
import { useEffect, useRef, useState } from 'react'
import { FolderOutput, Globe, HardDrive } from 'lucide-react'
import { canOpenFolders, newIdbVault, pickFolder, type Vault } from './vault'
import { getLink, saveLink } from './sync'
import { Sheet } from './ui'

type Props = {
  vault: Vault
  onClose: () => void
  /** новий сейф готовий — відкрити його */
  onMoved: (to: Vault, info: { copied: number; skipped: number; failed: number }) => void
  say: (text: string) => void
}

const TEXT = /\.(md|markdown|txt|canvas|excalidraw|json|csv)$/i

/** Скопіювати все з одного сховища в інше. Файли, що вже є в місці призначення, не перезаписуються. */
export async function copyVault(from: Vault, to: Vault, onProgress: (done: number, total: number, name: string) => void, signal: AbortSignal) {
  const all = (await from.listAll()).sort((a, b) => a.path.length - b.path.length)
  const r = { copied: 0, skipped: 0, failed: 0 }
  let done = 0
  for (const e of all) {
    if (signal.aborted) throw new DOMException('Скасовано', 'AbortError')
    onProgress(done++, all.length, e.path.split('/').pop() ?? e.path)
    try {
      if (e.dir) await to.mkdir(e.path)
      else if (await to.exists(e.path)) r.skipped++
      else {
        if (TEXT.test(e.path)) await to.write(e.path, await from.read(e.path))
        else await to.writeBlob(e.path, await from.readBlob(e.path))
        r.copied++
      }
    } catch {
      r.failed++
    }
  }
  onProgress(all.length, all.length, '')
  return r
}

export function MigrateSheet({ vault, onClose, onMoved, say }: Props) {
  const [busy, setBusy] = useState<{ done: number; total: number; name: string } | null>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const toFolder = vault.kind === 'idb'

  const go = async () => {
    let to: Vault
    try {
      to = toFolder ? await pickFolder() : await newIdbVault(vault.name)
    } catch {
      return // вікно вибору папки закрили
    }
    const ctl = (abort.current = new AbortController())
    setBusy({ done: 0, total: 0, name: '' })
    try {
      const r = await copyVault(vault, to, (done, total, name) => setBusy({ done, total, name }), ctl.signal)
      // та сама хмарна прив'язка: вміст однаковий, тож повторно нічого не завантажуватиметься
      const link = await getLink(vault.name)
      if (link && !(await getLink(to.name))) await saveLink(to.name, structuredClone(link))
      onMoved(to, r)
    } catch (e) {
      if ((e as Error).name === 'AbortError') say('Перенесення скасовано — те, що встигло скопіюватися, лишилося в новому місці')
      else say('Не вдалося перенести: ' + ((e as Error).message || 'невідома помилка'))
    } finally {
      abort.current = null
      setBusy(null)
    }
  }

  const pct = busy?.total ? Math.round((busy.done / busy.total) * 100) : null
  return (
    <Sheet onClose={onClose} title="Перенести сейф">
      <div className="sheet-body import">
        <p className="hint">
          Зараз «{vault.name}» зберігається {toFolder ? 'у браузері' : 'у папці на диску'}. Бедрок скопіює всі нотатки, малюнки, вкладення та налаштування
          {toFolder ? ' у папку, яку ви виберете' : ' у нове сховище браузера'}. Старий сейф лишиться як є — видалите його самі, коли переконаєтесь, що все на місці.
        </p>
        <ul className="import-how">
          <li>Файли, які вже є в місці призначення, не перезаписуються.</li>
          <li>Якщо сейф підключений до хмари, нове місце підключиться до тієї самої копії — нічого не завантажуватиметься двічі.</li>
          {toFolder && <li>Виберіть порожню папку (або нову) — так найзручніше.</li>}
        </ul>
        {busy ? (
          <div className="import-run" role="status" aria-live="polite">
            <div className={`plan-bar ${pct === null ? 'busy' : ''}`}>
              <i style={pct === null ? undefined : { width: `${pct}%` }} />
            </div>
            <p className="faint small">
              {busy.total ? `Копіюю ${busy.done} з ${busy.total}` : 'Готуюсь…'}
              {busy.name ? ` · ${busy.name}` : ''}
            </p>
            <button className="btn ghost" onClick={() => abort.current?.abort()}>
              Скасувати
            </button>
          </div>
        ) : toFolder && !canOpenFolders() ? (
          <p className="hint">Цей браузер не вміє відкривати папки на диску. Відкрийте Бедрок у Chrome або Edge — там перенесення стане доступним.</p>
        ) : (
          <button className="btn primary big wide" onClick={() => void go()}>
            {toFolder ? <HardDrive size={18} /> : <Globe size={18} />}
            {toFolder ? 'Перенести у папку на диску…' : 'Скопіювати в браузер'}
          </button>
        )}
        <p className="faint small">
          <FolderOutput size={13} style={{ verticalAlign: '-2px' }} /> Щоб повернутися назад, відкрийте цей самий екран у новому сейфі.
        </p>
      </div>
    </Sheet>
  )
}
