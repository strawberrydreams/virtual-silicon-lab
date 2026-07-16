import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createProject } from '../../domain/projectFactory'
import type { Project } from '../../domain/project'
import { createEditorStore } from '../../stores/editorStore'
import { useAutosave } from './useAutosave'

function Harness({ persist }: { persist: (project: Project) => void }) {
  const store = createEditorStore(createProject('Chip'))
  useAutosave(store, persist, 60_000)
  return (
    <button
      onClick={() => {
        const spec = store.getState().project.spec
        store.getState().setSpec({ ...spec, brand: 'Changed' })
      }}
    >
      change
    </button>
  )
}

afterEach(() => vi.useRealTimers())

describe('useAutosave', () => {
  it('flushes a pending save on pagehide', () => {
    vi.useFakeTimers()
    const persist = vi.fn()
    const view = render(<Harness persist={persist} />)

    view.getByRole('button', { name: 'change' }).click()
    window.dispatchEvent(new Event('pagehide'))

    expect(persist).toHaveBeenCalledTimes(1)
    view.unmount()
  })
})
