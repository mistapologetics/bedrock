import { useMemo, useRef } from 'react'
import { Excalidraw, serializeAsJSON } from '@excalidraw/excalidraw'
import '@excalidraw/excalidraw/index.css'

type Props = { initial: string; dark: boolean; onChange(json: string): void }

// Полотно для малювання. Файл .excalidraw — це JSON, сумісний з excalidraw.com і Obsidian.
export default function DrawingView({ initial, dark, onChange }: Props) {
  const seen = useRef<string | null>(null)
  const data = useMemo(() => {
    try {
      const d = JSON.parse(initial || '{}')
      return { elements: d.elements ?? [], files: d.files ?? {}, appState: { viewBackgroundColor: d.appState?.viewBackgroundColor ?? '#ffffff' } }
    } catch {
      return { elements: [], files: {}, appState: {} }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="drawing-host">
      <Excalidraw
        initialData={data}
        langCode="uk-UA"
        theme={dark ? 'dark' : 'light'}
        onChange={(elements, appState, files) => {
          // onChange спрацьовує й від руху миші — зберігаємо лише справжні зміни малюнка
          const key = elements.map((e) => e.id + ':' + e.version).join(',') + '|' + Object.keys(files).join(',') + '|' + appState.viewBackgroundColor
          if (seen.current === null) seen.current = key
          if (key === seen.current) return
          seen.current = key
          onChange(serializeAsJSON(elements, appState, files, 'local'))
        }}
      />
    </div>
  )
}
