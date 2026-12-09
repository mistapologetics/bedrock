// Резервна копія: увесь сейф одним .zip і нагадування робити її раз на тиждень.
import { useEffect, useState } from 'react'
import { DatabaseBackup } from 'lucide-react'
import { exportZip, measure } from '../exporter'
import type { ToolCtx } from './registry'

export const backupKey = (vault: string) => `bedrock.backup:${vault}`
const GB = 1024 ** 3
const size = (n: number) => (n >= GB ? `${(n / GB).toFixed(1)} ГБ` : `${Math.max(1, Math.round(n / 1024 ** 2))} МБ`)
const ago = (t: number) => {
  const d = Math.floor((Date.now() - t) / 86400_000)
  return d < 1 ? 'сьогодні' : d === 1 ? 'вчора' : `${d} дн. тому`
}

export default function Backup(c: ToolCtx) {
  const [notesOnly, setNotesOnly] = useState(false)
  const [info, setInfo] = useState<{ count: number; bytes: number } | null>(null)
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null)
  const [last, setLast] = useState(() => Number(localStorage.getItem(backupKey(c.vault.name))) || 0)

  useEffect(() => {
    setInfo(null)
    void measure(c.vault, notesOnly).then(setInfo)
  }, [c.vault, notesOnly])

  const run = async () => {
    setBusy({ done: 0, total: info?.count ?? 0 })
    try {
      await exportZip(c.vault, { notesOnly, onProgress: (done, total) => setBusy({ done, total }) })
      const now = Date.now()
      localStorage.setItem(backupKey(c.vault.name), String(now))
      setLast(now)
      c.say('Копію збережено')
    } catch (e) {
      if ((e as Error).name !== 'AbortError') c.say('Не вдалося зберегти копію: ' + ((e as Error).message || 'помилка'))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="tool backup">
      <p className="hint">Усе, що ви пишете, лежить на вашому пристрої. Резервна копія — це один файл .zip, який можна покласти на флешку чи в інше сховище й відкрити в будь-якій програмі.</p>
      <p>
        Остання копія: <b>{last ? ago(last) : 'ще не було'}</b>
        {last > 0 && Date.now() - last > 7 * 86400_000 && <span className="warn"> — час оновити</span>}
      </p>
      <label className="check">
        <input type="checkbox" checked={notesOnly} onChange={(e) => setNotesOnly(e.target.checked)} />
        <span>Лише нотатки <span className="faint small">— без картинок, PDF і звуку (набагато менше)</span></span>
      </label>
      <p className="faint small">{info ? `${info.count} файлів, ≈ ${size(info.bytes)}` : 'Рахую…'}</p>
      {info && info.bytes > 1.5 * GB && !(window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker && <p className="warn">Цей браузер збирає архів у пам'яті — для такого розміру оберіть «Лише нотатки» або скористайтеся Chrome чи Edge.</p>}
      {busy ? (
        <div className="import-run" role="status">
          <div className="plan-bar"><i style={{ width: `${busy.total ? Math.round((busy.done / busy.total) * 100) : 0}%` }} /></div>
          <p className="faint small">Пакую: {busy.done} з {busy.total}</p>
        </div>
      ) : (
        <button className="btn primary big wide" disabled={!info?.count} onClick={() => void run()}>
          <DatabaseBackup size={18} /> Зберегти копію
        </button>
      )}
    </div>
  )
}
