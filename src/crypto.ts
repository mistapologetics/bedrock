// Шифрування сейфу на пристрої. Сервер МІСТ отримує лише зашифровані файли й «загорнутий» ключ, з яким без
// пароля (або ключа відновлення) нічого не зробити.
//
//  - Ключ сейфу: 64 випадкові байти = ключ AES-GCM (32) + ключ HMAC (32).
//  - Пароль → PBKDF2-SHA256 (600 000 повторів) → ключ, яким загорнуто ключ сейфу. Так само — ключ відновлення.
//  - Файл: iv = HMAC(текст)[0..12], далі AES-GCM. Однаковий текст дає однаковий шифр — тому синхронізація може
//    порівнювати відбитки, не розшифровуючи (сервер дізнається лише, що два файли однакові).
//  - Назви файлів і папок НЕ шифруються (сервер їх бачить), вміст — так.
import { createStore, del, get, set } from 'idb-keyval'

export type VaultKeys = { v: 1; salt: string; iter: number; pass: string; recSalt: string; recovery: string }
const ITER = 600_000
const REC_ITER = 150_000
const PREFIX = 'enc1:'
const enc = new TextEncoder()
const dec = new TextDecoder()

const b64 = (b: Uint8Array) => {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0))
const rnd = (n: number) => crypto.getRandomValues(new Uint8Array(n))
const buf = (u: Uint8Array) => u as Uint8Array<ArrayBuffer>
const join2 = (a: Uint8Array, b: Uint8Array) => {
  const out = new Uint8Array(a.length + b.length)
  out.set(a)
  out.set(b, a.length)
  return out
}

async function kek(secret: string, salt: Uint8Array, iter: number) {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret.normalize('NFKC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: buf(salt), iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}
async function wrap(master: Uint8Array, key: CryptoKey) {
  const iv = rnd(12)
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, buf(master)))
  return b64(join2(iv, ct))
}
async function unwrap(wrapped: string, key: CryptoKey) {
  const all = unb64(wrapped)
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, key, all.slice(12)))
}

// Ключ відновлення: 24 знаки без схожих літер, групами по 4 (його треба записати й зберегти)
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const recoveryCode = () => [...rnd(24)].map((b) => ABC[b % ABC.length]).join('').replace(/(.{4})(?=.)/g, '$1-')
const normRecovery = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Створити ключі нового зашифрованого сейфу. Повертає дані для сервера, ключ сейфу й код відновлення. */
export async function createKeys(password: string) {
  const master = rnd(64)
  const salt = rnd(16)
  const recSalt = rnd(16)
  const recovery = recoveryCode()
  const keys: VaultKeys = {
    v: 1,
    salt: b64(salt),
    iter: ITER,
    pass: await wrap(master, await kek(password, salt, ITER)),
    recSalt: b64(recSalt),
    recovery: await wrap(master, await kek(normRecovery(recovery), recSalt, REC_ITER)),
  }
  return { keys, master, recovery }
}

/** Новий пароль для того самого ключа сейфу (код відновлення лишається той самий). */
export async function rewrapKeys(keys: VaultKeys, master: Uint8Array, password: string): Promise<VaultKeys> {
  const salt = rnd(16)
  return { ...keys, salt: b64(salt), iter: ITER, pass: await wrap(master, await kek(password, salt, ITER)) }
}

/** Відкрити сейф паролем або кодом відновлення. Помилка — якщо не підходить. */
export async function unlockKeys(keys: VaultKeys, secret: string) {
  try {
    return await unwrap(keys.pass, await kek(secret, unb64(keys.salt), keys.iter))
  } catch {
    /* може, це код відновлення */
  }
  try {
    return await unwrap(keys.recovery, await kek(normRecovery(secret), unb64(keys.recSalt), REC_ITER))
  } catch {
    throw new Error('Пароль або код відновлення не підходить.')
  }
}

// Ключі розблокованих сейфів лишаються на цьому пристрої (щоб не вводити пароль щоразу)
const store = createStore('bedrock-keys', 'keys')
export const saveMaster = (vaultId: number, master: Uint8Array) => set(vaultId, master, store)
export const loadMaster = (vaultId: number) => get<Uint8Array>(vaultId, store)
export const forgetMaster = (vaultId: number) => del(vaultId, store)

/** Перетворювач «текст ↔ шифр» для синхронізації. */
export async function codecFor(master: Uint8Array) {
  const aes = await crypto.subtle.importKey('raw', buf(master.slice(0, 32)), 'AES-GCM', false, ['encrypt', 'decrypt'])
  const mac = await crypto.subtle.importKey('raw', buf(master.slice(32, 64)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return {
    async enc(text: string) {
      if (!text) return text
      const data = enc.encode(text)
      const iv = new Uint8Array(await crypto.subtle.sign('HMAC', mac, data)).slice(0, 12)
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aes, data))
      return PREFIX + b64(join2(iv, ct))
    },
    async dec(wire: string) {
      if (!wire.startsWith(PREFIX)) return wire
      const all = unb64(wire.slice(PREFIX.length))
      try {
        return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, aes, all.slice(12)))
      } catch {
        throw new Error('Не вдалося розшифрувати файл — можливо, інший ключ.')
      }
    },
  }
}
export type Codec = Awaited<ReturnType<typeof codecFor>>
