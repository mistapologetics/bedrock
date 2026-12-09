// Свої пристрої напряму: парування, сигналізація й з'єднання WebRTC.
//
// Сервер МІСТ (api/bedrock/peer) лише пересилає короткі повідомлення між пристроями одного акаунта й каже, хто онлайн.
// Довіра до сервера не потрібна:
//  - парування (один раз): код із 6 символів лише знаходить другий пристрій; справжня перевірка — звірка 6 цифр на обох екранах
//    (обмін відкритими ключами з «зобов'язанням» — сервер, що підмінив ключі, не може підібрати збіжні цифри), після чого
//    кожен пристрій підписує протокол своїм закритим ключем, що не виходить з браузера;
//  - далі кожне з'єднання автоматичне: опис з'єднання (SDP, у ньому відбиток сертифіката DTLS) підписується ключем пристрою,
//    а отримувач перевіряє підпис за збереженим ключем пари. Сервер не може ні підмінити, ні підслухати канал.
import { useSyncExternalStore } from 'react'
import { api, getToken, SyncError } from './sync'
import { Channel, type Provider } from './transfer'
import { addPeer, deviceName, getSelf, listPeers, removePeer, sha, sign, verify, type PeerRec } from './peerKeys'

export type Pairing =
  | { step: 'code'; code: string; exp: number }
  | { step: 'joining' }
  | { step: 'verify'; sas: string; peerName: string; confirmed: boolean }
  | { step: 'done'; peerName: string }
  | { step: 'fail'; msg: string }

export type PeerSnap = {
  self: { id: string; name: string } | null
  peers: PeerRec[]
  /** парні пристрої, що зараз у мережі */
  online: string[]
  /** з ними відкрито канал */
  linked: string[]
  connecting: string[]
  pairing: Pairing | null
  /** передачею керує інша вкладка цього браузера */
  follower: boolean
  error: string | null
}

let snap: PeerSnap = { self: null, peers: [], online: [], linked: [], connecting: [], pairing: null, follower: false, error: null }
const subs = new Set<() => void>()
const emit = (patch: Partial<PeerSnap> = {}) => {
  snap = { ...snap, ...patch, linked: [...links].filter(([, l]) => l.ch?.open).map(([id]) => id), connecting: [...links].filter(([, l]) => !l.ch?.open).map(([id]) => id) }
  subs.forEach((f) => f())
}
export const peerSnap = () => snap
export const subscribePeer = (f: () => void) => (subs.add(f), () => void subs.delete(f))
export const usePeer = () => useSyncExternalStore(subscribePeer, peerSnap)

const sleep = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms))
const rid = () => [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, '0')).join('')

// ---------- Що віддаємо (визначає fetcher) ----------

let provider: Provider = async () => ({ ok: false, m: 'Сейф не відкрито.' })
export const setProvider = (p: Provider) => void (provider = p)

// ---------- Запуск ----------

let enabled = false
let loopOn = false
let wakeLoop: (() => void) | null = null
let genInit = 0

/** Увімкнути/вимкнути (залежно від того, чи виконано вхід). Сам цикл працює, лише коли є парні пристрої або триває парування. */
export function enablePeer(on: boolean) {
  enabled = on
  if (on) void start()
  else {
    stopAll()
    emit({ error: null })
  }
}

async function start() {
  const gen = ++genInit
  const self = await getSelf()
  if (gen !== genInit || !enabled) return
  emit({ self: { id: self.id, name: deviceName() }, peers: await listPeers() })
  if (loopOn) return wakeLoop?.()
  // одна вкладка на браузер веде передачу (інакше вони б «крали» повідомлення одна в одної)
  const locks = (navigator as Navigator & { locks?: LockManager }).locks
  if (!locks) return void runLoop()
  locks.request('bedrock-peer', { ifAvailable: true }, async (lock) => {
    if (!lock) {
      emit({ follower: true })
      setTimeout(() => enabled && void start(), 5000)
      return
    }
    emit({ follower: false })
    await runLoop()
  })
}

const needLoop = () => enabled && !!getToken() && (snap.peers.length > 0 || snap.pairing?.step === 'code' || snap.pairing?.step === 'joining' || snap.pairing?.step === 'verify')

async function runLoop() {
  if (loopOn) return
  loopOn = true
  let fails = 0
  try {
    while (enabled) {
      if (!needLoop()) {
        await new Promise<void>((ok) => (wakeLoop = ok))
        wakeLoop = null
        continue
      }
      try {
        const self = await getSelf()
        const r = await api<{ msgs: Msg[]; online: { device: string; name: string }[] }>('/api/bedrock/peer', { method: 'POST', body: { op: 'poll', device: self.id, name: deviceName(), wait: 20 } })
        fails = 0
        const ids = new Set(snap.peers.map((p) => p.id))
        const names = new Map(r.online.map((o) => [o.device, o.name]))
        const online = r.online.map((o) => o.device).filter((id) => ids.has(id))
        const changed = online.join() !== snap.online.join()
        if (changed || snap.error) emit({ online, error: null })
        for (const m of r.msgs) void onMessage(m, names).catch(() => {})
        if (changed) onlineChanged.forEach((f) => f(online))
      } catch (e) {
        if (e instanceof SyncError && e.kind === 'auth') {
          enabled = false
          break
        }
        fails++
        if (snap.online.length) emit({ online: [] })
        await sleep(Math.min(30_000, 1500 * 2 ** Math.min(fails, 5)))
      }
    }
  } finally {
    loopOn = false
  }
}

const onlineChanged = new Set<(online: string[]) => void>()
/** Список парних пристроїв онлайн змінився (або підтверджено). */
export const onPeersOnline = (f: (online: string[]) => void) => (onlineChanged.add(f), () => void onlineChanged.delete(f))

function stopAll() {
  genInit++
  for (const l of links.values()) l.ch?.close(), l.pc?.close()
  links.clear()
  pair = null
  wakeLoop?.()
}

window.addEventListener('pagehide', () => {
  if (!enabled || !loopOn || !snap.self) return
  void api('/api/bedrock/peer', { method: 'POST', body: { op: 'bye', device: snap.self.id }, keepalive: true }).catch(() => {})
})

async function send(to: string, kind: string, body: unknown) {
  const self = await getSelf()
  const r = await api<{ delivered: boolean }>('/api/bedrock/peer', { method: 'POST', body: { op: 'send', device: self.id, name: deviceName(), to, kind, body } })
  return r.delivered
}

type Msg = { id: number; from: string; name: string; kind: string; body: Record<string, unknown>; at: number }

async function onMessage(m: Msg, names: Map<string, string>) {
  const b = m.body ?? {}
  switch (m.kind) {
    case 'offer':
      return onOffer(m)
    case 'answer':
      return onAnswer(m)
    case 'unpair':
      return onUnpair(m)
    case 'pair1':
    case 'pair2':
    case 'pair3':
    case 'pair-ok':
    case 'pair-no':
      return onPair(m, names.get(m.from) ?? m.name)
  }
  void b
}

// ---------- Парування ----------

type PairCtx = {
  role: 'host' | 'join'
  peer: string
  peerName: string
  nonce: string
  commit?: string // отримане «зобов'язання» (у господаря)
  theirPub?: string
  theirNonce?: string
  transcript?: string
  mine: boolean
  theirOk: boolean
  theirSig?: string
}
let pair: PairCtx | null = null
let pairTimer = 0

const sasOf = async (t: string) => {
  const h = await sha('sas\n' + t)
  const n = parseInt(h.slice(0, 8), 16) % 1_000_000
  const s = String(n).padStart(6, '0')
  return `${s.slice(0, 3)} ${s.slice(3)}`
}

function pairFail(msg: string) {
  clearTimeout(pairTimer)
  pair = null
  emit({ pairing: { step: 'fail', msg } })
}

/** Перший пристрій: показати код. */
export async function pairHost() {
  await ensureReady()
  const self = await getSelf()
  pair = null
  try {
    const r = await api<{ code: string; ttl: number }>('/api/bedrock/peer', { method: 'POST', body: { op: 'pair-open', device: self.id, name: deviceName() } })
    emit({ pairing: { step: 'code', code: r.code, exp: Date.now() + r.ttl * 1000 } })
    wakeLoop?.()
    void start()
    clearTimeout(pairTimer)
    pairTimer = window.setTimeout(() => snap.pairing?.step === 'code' && pairFail('Код застарів. Створіть новий.'), r.ttl * 1000)
  } catch (e) {
    pairFail((e as Error).message)
  }
}

/** Другий пристрій: ввести код. */
export async function pairJoin(code: string) {
  await ensureReady()
  const self = await getSelf()
  emit({ pairing: { step: 'joining' } })
  wakeLoop?.()
  void start()
  try {
    const r = await api<{ host: { device: string; name: string } }>('/api/bedrock/peer', { method: 'POST', body: { op: 'pair-join', device: self.id, name: deviceName(), code } })
    const nonce = rid()
    pair = { role: 'join', peer: r.host.device, peerName: r.host.name, nonce, mine: false, theirOk: false }
    if (!(await send(r.host.device, 'pair1', { pub: self.pub, commit: await sha('n\n' + nonce) }))) return pairFail('Інший пристрій не відповідає.')
    clearTimeout(pairTimer)
    pairTimer = window.setTimeout(() => snap.pairing?.step !== 'done' && pairFail('Не дочекалися відповіді іншого пристрою.'), 120_000)
  } catch (e) {
    pairFail((e as Error).message)
  }
}

export async function pairCancel() {
  const p = pair
  clearTimeout(pairTimer)
  pair = null
  emit({ pairing: null })
  const self = await getSelf()
  api('/api/bedrock/peer', { method: 'POST', body: { op: 'pair-close', device: self.id } }).catch(() => {})
  if (p) send(p.peer, 'pair-no', {}).catch(() => {})
}

/** Людина звірила цифри на обох екранах. */
export async function pairConfirm(same: boolean) {
  const p = pair
  if (!p?.transcript) return
  if (!same) {
    send(p.peer, 'pair-no', {}).catch(() => {})
    return pairFail('Цифри не збіглися — пару не створено. Хтось міг втрутитися, спробуйте ще раз.')
  }
  p.mine = true
  // спершу показуємо «чекаю» — інший пристрій міг уже підтвердити, і відповідь прийде ще до завершення відправки
  emit({ pairing: { step: 'verify', sas: (snap.pairing as { sas: string }).sas, peerName: p.peerName, confirmed: true } })
  await send(p.peer, 'pair-ok', { sig: await sign(p.transcript) }).catch(() => {})
  await finishPair()
}

async function finishPair() {
  const p = pair
  if (!p || !p.mine || !p.theirOk || !p.theirPub || !p.transcript || !p.theirSig) return
  if (!(await verify(p.theirPub, p.transcript, p.theirSig))) return pairFail('Підпис іншого пристрою не пройшов перевірку.')
  clearTimeout(pairTimer)
  const rec: PeerRec = { id: p.peer, name: p.peerName, pub: p.theirPub, at: Date.now() }
  await addPeer(rec)
  pair = null
  emit({ peers: await listPeers(), pairing: { step: 'done', peerName: p.peerName } })
  wakeLoop?.()
}

async function onPair(m: Msg, name: string) {
  const b = m.body as { pub?: string; commit?: string; nonce?: string; sig?: string }
  const self = await getSelf()
  if (m.kind === 'pair-no') {
    if (pair && pair.peer === m.from) pairFail('Іншій пристрій скасував парування.')
    return
  }
  if (m.kind === 'pair1') {
    // господар: приходить відкритий ключ і «зобов'язання» на випадкове число
    if (snap.pairing?.step !== 'code' || typeof b.pub !== 'string' || typeof b.commit !== 'string' || b.pub.length > 200) return
    const nonce = rid()
    pair = { role: 'host', peer: m.from, peerName: name, nonce, commit: b.commit, theirPub: b.pub, mine: false, theirOk: false }
    emit({ pairing: { step: 'joining' } })
    await send(m.from, 'pair2', { pub: self.pub, nonce })
    return
  }
  if (!pair || pair.peer !== m.from) return
  if (m.kind === 'pair2' && pair.role === 'join') {
    if (typeof b.pub !== 'string' || typeof b.nonce !== 'string' || b.pub.length > 200 || b.nonce.length > 64 || pair.theirPub) return
    pair.theirPub = b.pub
    pair.theirNonce = b.nonce
    pair.transcript = `bdr-pair\n${self.id}\n${pair.peer}\n${self.pub}\n${b.pub}\n${pair.nonce}\n${b.nonce}` // приєднується, господар
    await send(m.from, 'pair3', { nonce: pair.nonce })
    emit({ pairing: { step: 'verify', sas: await sasOf(pair.transcript), peerName: pair.peerName, confirmed: false } })
    return
  }
  if (m.kind === 'pair3' && pair.role === 'host') {
    if (typeof b.nonce !== 'string' || b.nonce.length > 64 || pair.transcript) return
    if ((await sha('n\n' + b.nonce)) !== pair.commit) return pairFail('Обмін ключами не пройшов перевірку.')
    pair.theirNonce = b.nonce
    pair.transcript = `bdr-pair\n${pair.peer}\n${self.id}\n${pair.theirPub}\n${self.pub}\n${b.nonce}\n${pair.nonce}`
    emit({ pairing: { step: 'verify', sas: await sasOf(pair.transcript), peerName: pair.peerName, confirmed: false } })
    return
  }
  if (m.kind === 'pair-ok') {
    if (typeof b.sig !== 'string' || b.sig.length > 200) return
    pair.theirOk = true
    pair.theirSig = b.sig
    await finishPair()
  }
}

// ---------- Парні пристрої ----------

export async function forgetPeer(id: string) {
  const self = await getSelf()
  const ts = Date.now()
  const sig = await sign(`bdr-unpair\n${self.id}\n${id}\n${ts}`)
  await send(id, 'unpair', { ts, sig }).catch(() => {})
  await removePeer(id)
  const l = links.get(id)
  l?.ch?.close()
  l?.pc?.close()
  links.delete(id)
  emit({ peers: await listPeers(), online: snap.online.filter((x) => x !== id) })
}

async function onUnpair(m: Msg) {
  const b = m.body as { ts?: number; sig?: string }
  const self = await getSelf()
  const rec = (await listPeers()).find((p) => p.id === m.from)
  if (!rec || typeof b.sig !== 'string' || typeof b.ts !== 'number' || Math.abs(Date.now() - b.ts) > 15 * 60_000) return
  if (!(await verify(rec.pub, `bdr-unpair\n${m.from}\n${self.id}\n${b.ts}`, b.sig))) return
  await removePeer(m.from)
  links.get(m.from)?.ch?.close()
  emit({ peers: await listPeers() })
}

async function ensureReady() {
  const self = await getSelf()
  if (!snap.self) emit({ self: { id: self.id, name: deviceName() }, peers: await listPeers() })
}

// ---------- З'єднання ----------

type Link = { ch?: Channel; pc?: RTCPeerConnection; initiator: boolean; ready: Promise<Channel>; sid: string; answer?: (sdp: string) => void; used: number }
const links = new Map<string, Link>()

function iceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }]
  // TURN (ретранслятор) — лише якщо людина сама його налаштувала; за замовчуванням вимкнено, бо навантажує сервер
  try {
    const t = JSON.parse(localStorage.getItem('bedrock.p2p.turn') ?? 'null') as RTCIceServer | null
    if (t?.urls) servers.push(t)
  } catch {
    /* ігноруємо */
  }
  return servers
}

const gathered = (pc: RTCPeerConnection, ms: number) =>
  new Promise<void>((ok) => {
    if (pc.iceGatheringState === 'complete') return ok()
    const done = () => (clearTimeout(t), pc.removeEventListener('icegatheringstatechange', ch), ok())
    const ch = () => pc.iceGatheringState === 'complete' && done()
    const t = setTimeout(done, ms)
    pc.addEventListener('icegatheringstatechange', ch)
  })

function adopt(id: string, link: Link, dc: RTCDataChannel) {
  return new Promise<Channel>((ok, bad) => {
    const fail = () => bad(new Error('Не вдалося з’єднатися з пристроєм.'))
    const t = setTimeout(fail, 20_000)
    const go = () => {
      clearTimeout(t)
      const ch = new Channel(dc, provider)
      link.ch = ch
      ch.onClose = () => {
        if (links.get(id) === link) links.delete(id)
        link.pc?.close()
        emit()
      }
      emit()
      ok(ch)
    }
    if (dc.readyState === 'open') go()
    else {
      dc.onopen = go
      dc.onerror = fail
      dc.onclose = fail
    }
  })
}

/** Відкритий канал до парного пристрою (створює його, якщо треба). Кидає помилку, якщо пристрій не відповідає. */
export function connectPeer(id: string): Promise<Channel> {
  const have = links.get(id)
  if (have?.ch?.open) return Promise.resolve(have.ch)
  if (have) return have.ready
  const link: Link = { initiator: true, sid: rid(), used: Date.now(), ready: null as never }
  links.set(id, link)
  const drop = () => {
    if (links.get(id) === link) links.delete(id)
    link.pc?.close()
    emit()
  }
  link.ready = (async () => {
    const rec = (await listPeers()).find((p) => p.id === id)
    if (!rec) throw new Error('Пристрій не під’єднано.')
    const self = await getSelf()
    const pc = (link.pc = new RTCPeerConnection({ iceServers: iceServers() }))
    const dc = pc.createDataChannel('att', { ordered: true })
    pc.onconnectionstatechange = () => (pc.connectionState === 'failed' || pc.connectionState === 'closed') && (link.ch?.close(), drop())
    await pc.setLocalDescription(await pc.createOffer())
    await gathered(pc, 4000)
    const sdp = pc.localDescription!.sdp
    const ts = Date.now()
    const sig = await sign(`bdr-offer\n${link.sid}\n${self.id}\n${id}\n${ts}\n${sdp}`)
    const answer = new Promise<string>((ok, bad) => {
      link.answer = ok
      setTimeout(() => bad(new Error('Пристрій не відповідає.')), 15_000)
    })
    if (!(await send(id, 'offer', { sid: link.sid, sdp, ts, sig }))) throw new Error('Пристрій не в мережі.')
    await pc.setRemoteDescription({ type: 'answer', sdp: await answer })
    return adopt(id, link, dc)
  })()
  link.ready.catch(drop)
  emit()
  return link.ready
}

const seen = new Set<string>()

async function onOffer(m: Msg) {
  const b = m.body as { sid?: string; sdp?: string; ts?: number; sig?: string }
  const self = await getSelf()
  const rec = (await listPeers()).find((p) => p.id === m.from)
  if (!rec || typeof b.sid !== 'string' || typeof b.sdp !== 'string' || typeof b.sig !== 'string' || typeof b.ts !== 'number') return
  if (b.sdp.length > 20_000 || Math.abs(Date.now() - b.ts) > 15 * 60_000 || seen.has(b.sid)) return
  if (!(await verify(rec.pub, `bdr-offer\n${b.sid}\n${m.from}\n${self.id}\n${b.ts}\n${b.sdp}`, b.sig))) return
  seen.add(b.sid)
  if (seen.size > 500) seen.clear()
  const mine = links.get(m.from)
  if (mine) {
    // обидва одночасно пішли назустріч: перемагає пристрій із меншим id
    if (mine.initiator && !mine.ch?.open && self.id < m.from) return
    mine.ch?.close()
    mine.pc?.close()
    links.delete(m.from)
  }
  const link: Link = { initiator: false, sid: b.sid, used: Date.now(), ready: null as never }
  const pc = (link.pc = new RTCPeerConnection({ iceServers: iceServers() }))
  const got = new Promise<RTCDataChannel>((ok, bad) => {
    pc.ondatachannel = (e) => ok(e.channel)
    setTimeout(() => bad(new Error('timeout')), 20_000)
  })
  pc.onconnectionstatechange = () => (pc.connectionState === 'failed' || pc.connectionState === 'closed') && (link.ch?.close(), links.get(m.from) === link && (links.delete(m.from), emit()))
  link.ready = got.then((dc) => adopt(m.from, link, dc))
  link.ready.catch(() => links.get(m.from) === link && (links.delete(m.from), pc.close(), emit()))
  links.set(m.from, link)
  await pc.setRemoteDescription({ type: 'offer', sdp: b.sdp })
  await pc.setLocalDescription(await pc.createAnswer())
  await gathered(pc, 4000)
  const sdp = pc.localDescription!.sdp
  const ts = Date.now()
  const sig = await sign(`bdr-answer\n${b.sid}\n${self.id}\n${m.from}\n${ts}\n${sdp}`)
  await send(m.from, 'answer', { sid: b.sid, sdp, ts, sig })
  emit()
}

async function onAnswer(m: Msg) {
  const b = m.body as { sid?: string; sdp?: string; ts?: number; sig?: string }
  const self = await getSelf()
  const link = links.get(m.from)
  const rec = (await listPeers()).find((p) => p.id === m.from)
  if (!link?.answer || !rec || b.sid !== link.sid || typeof b.sdp !== 'string' || typeof b.sig !== 'string' || typeof b.ts !== 'number') return
  if (b.sdp.length > 20_000 || Math.abs(Date.now() - b.ts) > 15 * 60_000) return
  if (!(await verify(rec.pub, `bdr-answer\n${b.sid}\n${m.from}\n${self.id}\n${b.ts}\n${b.sdp}`, b.sig))) return
  const f = link.answer
  link.answer = undefined
  f(b.sdp)
}

/** Позначити канал «зайнятим» — щоб він не закрився як бездіяльний. */
export const touchPeer = (id: string) => {
  const l = links.get(id)
  if (l) l.used = Date.now()
}

// бездіяльні канали (понад 2 хв без потреби) закриваємо — вони знову відкриються самі, коли знадобляться
setInterval(() => {
  for (const [id, l] of links) if (l.ch?.open && Date.now() - l.used > 120_000) (l.ch.close(), links.delete(id))
}, 30_000)

export const peerOnline = (id: string) => snap.online.includes(id)

/** Побудити цикл опитування (напр., після додавання пристрою). */
export const wakePeer = () => (void start(), wakeLoop?.())
