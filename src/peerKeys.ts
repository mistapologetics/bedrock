// Особистість пристрою й список «парних» пристроїв — усе лише на цьому пристрої (idb-keyval), сервер ключів не бачить.
// Пристрій має пару ключів ECDSA P-256: закритий ключ не виймається з браузера (non-extractable), відкритий знають парні пристрої.
// Усе, що ходить через сервер-сигналізатор, підписується — тож сервер може лише пересилати, а не підмінити.
import { createStore, del, get, set } from 'idb-keyval'

const kv = createStore('bedrock-peer', 'kv')

export type Self = { id: string; priv: CryptoKey; pub: string }
export type PeerRec = { id: string; name: string; pub: string; at: number }

const b64 = (u: Uint8Array) => {
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}
export const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const hex = (u: Uint8Array) => [...u].map((x) => x.toString(16).padStart(2, '0')).join('')
const te = new TextEncoder()
export const sha = async (s: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(s))))

export function deviceName() {
  const ua = navigator.userAgent
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'пристрій'
  const br = /Firefox\//.test(ua) ? 'Firefox' : /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  return br ? `${br} · ${os}` : os
}

let selfP: Promise<Self> | null = null
/** Ключі цього пристрою (створюються при першому зверненні). */
export function getSelf(): Promise<Self> {
  return (selfP ??= (async () => {
    const have = await get<Self>('self', kv)
    if (have) return have
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
    const pub = b64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)))
    const self: Self = { id: hex(crypto.getRandomValues(new Uint8Array(8))), priv: pair.privateKey, pub }
    await set('self', self, kv)
    return self
  })())
}

export async function sign(text: string) {
  const s = await getSelf()
  return b64(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, s.priv, te.encode(text))))
}

export async function verify(pub: string, text: string, sig: string) {
  try {
    const key = await crypto.subtle.importKey('raw', unb64(pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, unb64(sig), te.encode(text))
  } catch {
    return false
  }
}

export const listPeers = async () => (await get<PeerRec[]>('peers', kv)) ?? []
export async function addPeer(p: PeerRec) {
  const rest = (await listPeers()).filter((x) => x.id !== p.id)
  await set('peers', [...rest, p], kv)
}
export async function removePeer(id: string) {
  await set('peers', (await listPeers()).filter((x) => x.id !== id), kv)
}
export async function renamePeer(id: string, name: string) {
  await set('peers', (await listPeers()).map((x) => (x.id === id ? { ...x, name } : x)), kv)
}
export const clearPeers = () => del('peers', kv)
