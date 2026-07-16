import { useEffect } from 'react'
import { resolveShortcut, type ShortcutCommand } from './shortcuts'

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
}

export function useEditorShortcuts(handlers: Record<ShortcutCommand, () => void>) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (isEditableTarget(event.target)) return
      const command = resolveShortcut(event)
      if (command === null) return
      event.preventDefault()
      handlers[command]()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handlers])
}
