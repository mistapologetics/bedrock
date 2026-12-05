// Малюнок .excalidraw → картинка SVG (для показу всередині нотатки). Модуль важкий — вантажиться лише за потреби.
import { exportToSvg } from '@excalidraw/excalidraw'

export async function drawingSvg(json: string, dark: boolean) {
  const d = JSON.parse(json || '{}')
  const svg = await exportToSvg({
    elements: (d.elements ?? []).filter((e: { isDeleted?: boolean }) => !e.isDeleted),
    appState: { ...(d.appState ?? {}), exportBackground: false, exportWithDarkMode: dark },
    files: d.files ?? {},
    exportPadding: 12,
  })
  return URL.createObjectURL(new Blob([svg.outerHTML], { type: 'image/svg+xml' }))
}
