// Тихий снігопад зимової теми: одне полотно за вмістом (у нотатці — рідший і блідіший). Повільно, ~30 кадрів на секунду;
// у прихованій вкладці браузер сам зупиняє, а з «менше руху» в системі — не запускається.

type Flake = { x: number; y: number; r: number; speed: number; sway: number; phase: number }

let canvas: HTMLCanvasElement | null = null
let flakes: Flake[] = []
let frame = 0
let last = 0
let color = ''
let colorAge = 0
let writing = false
let calm = 0 // 0 — звичайний снігопад, 1 — тихий (відкрита нотатка чи дошка)

const flake = (y: number): Flake => {
  const r = 1 + Math.random() * 2.2
  return { x: Math.random() * innerWidth, y, r, speed: 9 + r * 8 + Math.random() * 5, sway: 5 + Math.random() * 14, phase: Math.random() * Math.PI * 2 }
}

function resize() {
  if (!canvas) return
  const dpr = Math.min(devicePixelRatio || 1, 2)
  canvas.width = innerWidth * dpr
  canvas.height = innerHeight * dpr
  canvas.getContext('2d')!.setTransform(dpr, 0, 0, dpr, 0, 0)
  // пластівців — за площею екрана; наявні лишаються, щоб нічого не стрибало
  const want = Math.min(140, Math.round((innerWidth * innerHeight) / 11000))
  while (flakes.length < want) flakes.push(flake(Math.random() * innerHeight))
  flakes.length = want
}

function draw(now: number) {
  if (!canvas) return
  frame = requestAnimationFrame(draw)
  if (now - last < 32) return
  const dt = Math.min(now - last, 100) / 1000
  last = now
  // колір залежить від світлої чи темної теми — перечитуємо раз на секунду
  if (--colorAge <= 0) {
    color = getComputedStyle(document.documentElement).getPropertyValue('--snow').trim() || '#fff'
    writing = !!document.querySelector('.main .doc-head, .main .canvas, .main .gallery')
    colorAge = 30
  }
  const g = canvas.getContext('2d')!
  g.clearRect(0, 0, innerWidth, innerHeight)
  g.fillStyle = color
  calm += (Number(writing) - calm) * Math.min(1, dt * 3)
  for (const [i, f] of flakes.entries()) {
    f.y += f.speed * dt
    f.phase += dt * 0.7
    if (f.y > innerHeight + 4) Object.assign(f, flake(-4))
    // коли пишуть, лишається кожна четверта сніжинка, і та бліда
    g.globalAlpha = (0.35 + f.r * 0.18) * (1 - calm * (i % 4 ? 1 : 0.55))
    g.beginPath()
    g.arc(f.x + Math.sin(f.phase) * f.sway, f.y, f.r, 0, Math.PI * 2)
    g.fill()
  }
}

export function setSnow(on: boolean) {
  if (on && !canvas && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    canvas = document.createElement('canvas')
    canvas.className = 'snow'
    canvas.setAttribute('aria-hidden', 'true')
    document.body.append(canvas)
    addEventListener('resize', resize)
    resize()
    colorAge = 0
    last = performance.now()
    frame = requestAnimationFrame(draw)
  } else if (!on && canvas) {
    cancelAnimationFrame(frame)
    removeEventListener('resize', resize)
    canvas.remove()
    canvas = null
    flakes = []
  }
}
