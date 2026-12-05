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
    const offer = (sw: ServiceWorker) => {
      const bar = document.createElement('div')
      bar.className = 'update-toast'
      bar.innerHTML = '<span>Доступна нова версія Бедрока</span><button>Оновити</button>'
      bar.querySelector('button')!.onclick = () => sw.postMessage('update')
      document.body.append(bar)
    }
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting)
    reg.addEventListener('updatefound', () => {
      const sw = reg.installing
      sw?.addEventListener('statechange', () => sw.state === 'installed' && navigator.serviceWorker.controller && offer(sw))
    })
    // Перевіряти оновлення щогодини, якщо вкладка довго відкрита
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000)
  })
  // Перезавантажуємо лише при заміні старої версії новою, а не під час першого відкриття
  let had = !!navigator.serviceWorker.controller
  let reloaded = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (had && !reloaded) (reloaded = true), location.reload()
    had = true
  })
}
