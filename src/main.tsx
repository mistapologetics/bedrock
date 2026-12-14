import { createRoot } from 'react-dom/client'
import '@fontsource-variable/manrope'
import '@fontsource-variable/literata'
import '@fontsource-variable/inter/wght.css'
import '@fontsource/pt-sans/latin-400.css'
import '@fontsource/pt-sans/latin-700.css'
import '@fontsource/pt-sans/cyrillic-400.css'
import '@fontsource/pt-sans/cyrillic-700.css'
import { applyLook } from './look'
applyLook()
// зима починається й минає, поки застосунок відкритий
document.addEventListener('visibilitychange', () => !document.hidden && applyLook())
setInterval(applyLook, 3_600_000)
import App from './App'
import './styles.css'
import './themes.css'
import './winter.css'

// Шрифти для малювання беремо з власного сервера, а не з інтернету
;(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = '/'

createRoot(document.getElementById('root')!).render(<App />)

// Сторінка дуже старої версії не знайшла свою частину (її вже прибрано) — тоді перезавантажитись, але не частіше раза на хвилину
addEventListener('vite:preloadError', () => {
  if (Date.now() - Number(sessionStorage.getItem('bedrock.reloaded') ?? 0) < 60_000) return
  sessionStorage.setItem('bedrock.reloaded', String(Date.now()))
  location.reload()
})

// Робота без інтернету: service worker кешує весь застосунок (лише у зібраній версії).
// Оновлення не перезавантажує екран: нова версія тихо завантажується й запрацює з наступного відкриття
// (стара сторінка тим часом працює далі зі свого кешу).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const sw = navigator.serviceWorker
  let had = !!sw.controller
  let updated = false
  sw.register('/sw.js', { updateViaCache: 'none' }).then((reg) => {
    const apply = (w: ServiceWorker) => w.postMessage('update')
    if (reg.waiting && sw.controller) apply(reg.waiting)
    reg.addEventListener('updatefound', () => {
      const w = reg.installing
      w?.addEventListener('statechange', () => w.state === 'installed' && sw.controller && apply(w))
    })
    // Перевіряти оновлення щогодини й коли повертаються на вкладку
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000)
    document.addEventListener('visibilitychange', () => !document.hidden && reg.update().catch(() => {}))
  })
  sw.addEventListener('controllerchange', () => {
    if (had) updated = true
    had = true
  })
  // Вкладка, яку пів години не бачили, оновиться непомітно
  let away = 0
  document.addEventListener('visibilitychange', () => {
    clearTimeout(away)
    if (document.hidden && updated) away = window.setTimeout(() => document.hidden && location.reload(), 30 * 60 * 1000)
  })
}
