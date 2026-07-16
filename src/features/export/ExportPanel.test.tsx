import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { createHeroChip } from '../../domain/heroChip'
import { createHeroSetProject } from '../../visual/heroSetCatalog'
import { ExportPanel } from './ExportPanel'

const { exportState } = vi.hoisted(() => ({ exportState: { throwOnCapture: false } }))

vi.mock('./DieExportStage', async () => {
  const React = await import('react')
  return {
    DieExportStage: React.forwardRef((_, ref) => {
      React.useImperativeHandle(ref, () => ({
        toDataURL: () => {
          if (exportState.throwOnCapture) throw new DOMException('Tainted', 'SecurityError')
          return 'data:image/png;base64,YQ=='
        },
      }))
      return <div data-testid="die-stage" />
    }),
  }
})

vi.mock('./PosterExportStage', async () => {
  const React = await import('react')
  return {
    PosterExportStage: React.forwardRef(({ format = 'press-hero' }: { format?: string }, _ref) => (
      <div data-testid="poster-stage" data-format={format} />
    )),
  }
})

describe('ExportPanel', () => {
  it('shows a useful error when canvas capture fails', async () => {
    exportState.throwOnCapture = true
    render(<ExportPanel project={createHeroChip('aurora', 1)} />)

    await userEvent.click(screen.getByRole('button', { name: 'Download Die PNG' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not be exported/i)
    exportState.throwOnCapture = false
  })

  it('selects a poster format without mounting an export stage', async () => {
    render(<ExportPanel project={createHeroChip('aurora', 1)} />)

    expect(screen.getByRole('button', { name: 'Press Hero' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Product Closeup' }))

    expect(screen.getByRole('button', { name: 'Product Closeup' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.queryByTestId('poster-stage')).not.toBeInTheDocument()
  })

  it('resets the poster format to the new project default when the project changes', async () => {
    const { rerender } = render(<ExportPanel project={createHeroChip('aurora', 1)} />)
    await userEvent.click(screen.getByRole('button', { name: 'Product Closeup' }))
    expect(screen.queryByTestId('poster-stage')).not.toBeInTheDocument()

    rerender(<ExportPanel project={createHeroSetProject('panther-scale', 'panther', 100)} />)
    expect(screen.queryByTestId('poster-stage')).not.toBeInTheDocument()
  })

  it('starts hero set projects on their catalog poster format', () => {
    render(<ExportPanel project={createHeroSetProject('panther-scale', 'panther', 100)} />)

    expect(screen.getByRole('button', { name: 'Architecture Slide' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.queryByTestId('poster-stage')).not.toBeInTheDocument()
  })
})
