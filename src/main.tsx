import { createRoot } from 'react-dom/client'
import '@fontsource-variable/manrope'
import '@fontsource-variable/literata'
import App from './App'
import './styles.css'

// Шрифти для малювання беремо з власного сервера, а не з інтернету
;(window as unknown as { EXCALIDRAW_ASSET_PATH: string }).EXCALIDRAW_ASSET_PATH = '/'

createRoot(document.getElementById('root')!).render(<App />)

// Робота без інтернету: service worker кешує весь застосунок (лише у зібраній версії).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((reg) => {
    // Нова версія ставиться сама: одразу, поки нічого не набрано; інакше — коли людина на кілька секунд перестала друкувати або сховала вкладку
    let typedAt = 0
    addEventListener('keydown', () => (typedAt = Date.now()), true)
    const offer = (sw: ServiceWorker) => {
      const apply = () => sw.postMessage('update')
      if (document.hidden || Date.now() - typedAt > 15_000) return apply()
      document.addEventListener('visibilitychange', () => document.hidden && apply(), { once: true })
      const t = setInterval(() => Date.now() - typedAt > 15_000 && (clearInterval(t), apply()), 5000)
    }
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting)
    reg.addEventListener('updatefound', () => {
      const sw = reg.installing
      sw?.addEventListener('statechange', () => sw.state === 'installed' && navigator.serviceWorker.controller && offer(sw))
    })
    // Перевіряти оновлення щогодини, якщо вкладка довго відкрита
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000)
    document.addEventListener('visibilitychange', () => !document.hidden && reg.update().catch(() => {}))
  })
  // Перезавантажуємо лише при заміні старої версії новою, а не під час першого відкриття
  let had = !!navigator.serviceWorker.controller
  let reloaded = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (had && !reloaded) (reloaded = true), location.reload()
    had = true
  })
}
