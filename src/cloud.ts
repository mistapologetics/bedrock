// Хмарні дрібниці поверх МІСТ: сповіщення-нагадування (push) і публікація нотатки на сторінку.
import { api } from './sync'
import type { Task } from './tasks'
import { stem } from './md'

// ---------- Нагадування ----------

/** Короткий стабільний ключ нагадування (той самий тег у сповіщенні — щоб не було двох однакових). */
export function reminderKey(vaultName: string, t: Task) {
  const s = `${vaultName}|${t.path}|${t.text}|${t.date} ${t.time ?? ''}`
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193)
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 13)
  }
  return 'r' + (a >>> 0).toString(36) + (b >>> 0).toString(36)
}

const PUSH_KEY = 'bedrock.push'
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
export const pushEnabled = () => pushSupported() && localStorage.getItem(PUSH_KEY) === '1' && Notification.permission === 'granted'

const b64ToBytes = (s: string) => {
  const raw = atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

function deviceName() {
  const ua = navigator.userAgent
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'пристрій'
  const br = /Firefox\//.test(ua) ? 'Firefox' : /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  return br ? `${br} · ${os}` : os
}

/** Увімкнути сповіщення з сервера на цьому пристрої. Повертає текст помилки або null. */
export async function enablePush(): Promise<string | null> {
  if (!pushSupported()) return 'Цей браузер не вміє отримувати сповіщення.'
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) return 'Сповіщення працюють у встановленій або відкритій з сайту версії Бедрока.'
  if ((await Notification.requestPermission()) !== 'granted') return 'Сповіщення заборонено в налаштуваннях браузера.'
  try {
    const { publicKey } = await api<{ publicKey: string }>('/api/bedrock/push')
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) }))
    await api('/api/bedrock/push', { method: 'POST', body: { subscription: sub.toJSON(), device: deviceName() } })
    localStorage.setItem(PUSH_KEY, '1')
    return null
  } catch (e) {
    return e instanceof Error ? e.message : 'Не вдалося увімкнути сповіщення.'
  }
}

export async function disablePush() {
  localStorage.removeItem(PUSH_KEY)
  const sub = await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription()
  if (!sub) return
  await api('/api/bedrock/push', { method: 'DELETE', body: { endpoint: sub.endpoint } }).catch(() => {})
  await sub.unsubscribe().catch(() => {})
}

/**
 * Передати серверу найближчі нагадування з часом. У зашифрованому сейфі — лише час і загальний текст:
 * сервер не повинен бачити, що написано в нотатках.
 */
export async function uploadReminders(vaultId: number, vaultName: string, tasks: Task[], encrypted: boolean) {
  const now = Date.now()
  const items = tasks
    .filter((t) => !t.done && t.time && t.due > now)
    .slice(0, 300)
    .map((t) => ({
      key: reminderKey(vaultName, t),
      at: t.due,
      title: encrypted ? 'Нагадування з Бедрока' : t.text,
      body: encrypted ? t.time : `${t.time} · ${stem(t.path)}`,
      path: encrypted ? '' : t.path,
    }))
  await api('/api/bedrock/reminders', { method: 'PUT', body: { vault: vaultId, items } })
}

// ---------- Публікація ----------

export type Published = { slug: string; url: string }

export const publishNote = (title: string, markdown: string, slug?: string) =>
  api<Published>('/api/bedrock/pages', { method: 'POST', body: { title, markdown, slug } }).then((r) => ({ slug: r.slug, url: r.url }))

export const unpublishNote = (slug: string) => api('/api/bedrock/pages', { method: 'DELETE', body: { slug } })

/** slug із збереженої адреси («…/b/abc123») */
export const slugOf = (url: string) => /\/b\/([a-z0-9-]{6,40})\/?$/.exec(url.trim())?.[1] ?? null
