import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createProject } from '../../domain/projectFactory'
import { migrateProject } from '../../domain/projectMigration'
import type { AuthApi } from '../account/authApi'
import { AuthStoreProvider } from '../../stores/authStoreContext'
import type { ChipLineage, GalleryApi, GalleryChipDetail } from './galleryApi'
import { ServerUnreachableError } from './galleryApi'
import type { GalleryComment, ReactionsApi } from './reactionsApi'
import { GalleryDetailPage } from './GalleryDetailPage'

vi.mock('../../three/Chip3DViewer', () => ({
  default: ({ model }: { model: { pieces: unknown[]; scene3d?: unknown } }) => (
    <div>
      <div data-testid="mock-viewer">pieces:{model.pieces.length}</div>
      <div data-testid="mock-viewer-scene3d">{JSON.stringify(model.scene3d ?? null)}</div>
    </div>
  ),
}))

const project = {
  ...createProject('Ada Chip', 'project-1', 1_000),
  spec: {
    brand: 'ADA',
    series: 'PUBLIC',
    generation: 'Gallery',
    process: '2nm public lithography',
    cores: 64,
    bandwidth: '2.2 TB/s',
    features: ['Gallery visible', 'Poster backed'],
    description: 'A public gallery chip detail.',
  },
}

const detail: GalleryChipDetail = {
  id: 'pub1',
  slug: 'ada-chip-deadbeef',
  title: 'Ada Chip',
  ownerDisplayName: 'Ada',
  dieImageUrl: 'data:image/png;base64,AAAA',
  posterImageUrl: 'data:image/png;base64,BBBB',
  version: 2,
  updatedAt: 2_000,
  publishedAt: 2_000,
  likeCount: 0,
  commentCount: 0,
  likedByMe: false,
  project,
}

function fakeApi(overrides: Partial<GalleryApi> = {}): GalleryApi {
  return {
    list: vi.fn(),
    featured: vi.fn().mockResolvedValue([]),
    get: vi.fn().mockResolvedValue(detail),
    getLineage: vi.fn().mockResolvedValue({ ancestors: [], children: [], childCount: 0 }),
    ...overrides,
  }
}

function fakeAuthApi(): AuthApi {
  return {
    me: vi.fn().mockResolvedValue(null),
    serverConfig: vi.fn().mockResolvedValue({ accessMode: 'open' }),
    signup: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(),
    updateDisplayName: vi.fn(),
    changePassword: vi.fn(),
    deleteAccount: vi.fn(),
    verifyEmail: vi.fn(),
    forgotPassword: vi.fn(),
    resetPassword: vi.fn(),
    setHandle: vi.fn(),
  }
}

function fakeReactions(): ReactionsApi {
  return {
    like: vi.fn(),
    unlike: vi.fn(),
    listComments: vi.fn().mockResolvedValue([]),
    createComment: vi.fn(),
    deleteComment: vi.fn(),
    reportChip: vi.fn(),
  }
}

function renderDetail(
  api: GalleryApi,
  slug = 'ada-chip-deadbeef',
  onRemix?: (
    project: GalleryChipDetail['project'],
    origin: { chipId: string; slug: string; title: string },
  ) => void,
) {
  return render(
    <AuthStoreProvider api={fakeAuthApi()}>
      <MemoryRouter initialEntries={[`/gallery/${slug}`]}>
        <Routes>
          <Route
            path="/gallery/:slug"
            element={<GalleryDetailPage api={api} reactions={fakeReactions()} onRemix={onRemix} />}
          />
        </Routes>
      </MemoryRouter>
    </AuthStoreProvider>,
  )
}

function GalleryRouteHarness({ api, reactions }: { api: GalleryApi; reactions: ReactionsApi }) {
  const navigate = useNavigate()
  return (
    <>
      <button type="button" onClick={() => navigate('/gallery/grace-chip-deadbeef')}>
        Open Grace
      </button>
      <Routes>
        <Route
          path="/gallery/:slug"
          element={<GalleryDetailPage api={api} reactions={reactions} />}
        />
      </Routes>
    </>
  )
}

describe('GalleryDetailPage', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('opens an interactive 3D showcase from the gallery detail page', async () => {
    vi.stubGlobal('WebGLRenderingContext', class WebGLRenderingContext {})
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
    const user = userEvent.setup()
    renderDetail(fakeApi())

    await user.click(await screen.findByRole('button', { name: 'View in 3D' }))

    expect(await screen.findByRole('dialog', { name: 'Ada Chip 3D showcase' })).toBeInTheDocument()
    expect(await screen.findByTestId('mock-viewer')).toBeInTheDocument()
  })

  it('auto-opens the 3D showcase from a share view target query', async () => {
    vi.stubGlobal('WebGLRenderingContext', class WebGLRenderingContext {})
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)

    renderDetail(fakeApi(), 'ada-chip-deadbeef?view=3d')

    expect(await screen.findByRole('dialog', { name: 'Ada Chip 3D showcase' })).toBeInTheDocument()
    expect(await screen.findByTestId('mock-viewer')).toBeInTheDocument()
  })

  it('passes the published scene3d snapshot into gallery 3D view', async () => {
    vi.stubGlobal('WebGLRenderingContext', class WebGLRenderingContext {})
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
    const authoredProject = {
      ...project,
      scene3d: {
        camera: { azimuthRadians: 0.4, elevationRadians: 0.5, zoom: 0.6, fov: 48 },
        lighting: { preset: 'dramatic' as const, intensity: 1.35 },
        environment: {
          topColor: '#101a33',
          bottomColor: '#060816',
          exposure: 1.25,
          bloom: { threshold: 0.4, strength: 1.4, radius: 0.7 },
        },
        animation: {
          turntable: { enabled: false, periodSeconds: 24 },
          glow: { enabled: true, periodSeconds: 5, min: 0.7, max: 1.35 },
        },
      },
    }
    renderDetail(
      fakeApi({ get: vi.fn().mockResolvedValue({ ...detail, project: authoredProject }) }),
    )

    await userEvent.click(await screen.findByRole('button', { name: 'View in 3D' }))

    expect(await screen.findByTestId('mock-viewer-scene3d')).toHaveTextContent(
      JSON.stringify(migrateProject(authoredProject).scene3d),
    )
  })

  it('keeps the static poster and hides 3D when the snapshot exceeds the piece budget', async () => {
    vi.stubGlobal('WebGLRenderingContext', class WebGLRenderingContext {})
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
    const heavyProject = createProject('Heavy Chip', 'heavy-project', 1_000)
    heavyProject.blocks = Array.from({ length: 399 }, (_, index) => ({
      id: `block-${index}`,
      type: 'CPU' as const,
      category: 'real' as const,
      x: index % 20,
      y: Math.floor(index / 20),
      w: 1,
      h: 1,
      rotation: 0,
      zIndex: index,
    }))
    renderDetail(
      fakeApi({
        get: vi.fn().mockResolvedValue({ ...detail, title: 'Heavy Chip', project: heavyProject }),
      }),
    )

    expect(await screen.findByRole('img', { name: 'Heavy Chip poster' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'View in 3D' })).not.toBeInTheDocument()
  })

  it('renders poster, owner, version, and fake spec fields', async () => {
    renderDetail(fakeApi())

    expect(await screen.findByRole('heading', { name: 'Ada Chip' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Ada Chip poster' })).toHaveAttribute(
      'src',
      detail.posterImageUrl,
    )
    expect(screen.getByText('Published by Ada')).toBeInTheDocument()
    expect(screen.getByText('Version 2')).toBeInTheDocument()
    expect(screen.getByText('ADA PUBLIC')).toBeInTheDocument()
    expect(screen.getByText('2nm public lithography')).toBeInTheDocument()
    expect(screen.getByText('Gallery visible')).toBeInTheDocument()
  })

  it('renders not found when the slug is missing or private', async () => {
    renderDetail(fakeApi({ get: vi.fn().mockResolvedValue(null) }), 'missing')

    expect(await screen.findByText('Published chip not found')).toBeInTheDocument()
  })

  it('renders an offline state when the share server is unreachable', async () => {
    renderDetail(fakeApi({ get: vi.fn().mockRejectedValue(new ServerUnreachableError()) }))

    expect(await screen.findByText(/share server is offline/i)).toBeInTheDocument()
    expect(screen.getByText(/local editing is unaffected/i)).toBeInTheDocument()
  })

  it('passes the loaded chip origin when remixing into local projects', async () => {
    const onRemix = vi.fn()
    renderDetail(fakeApi(), 'ada-chip-deadbeef', onRemix)

    await userEvent.click(await screen.findByRole('button', { name: /remix into my projects/i }))

    expect(onRemix).toHaveBeenCalledWith(detail.project, {
      chipId: detail.id,
      slug: detail.slug,
      title: detail.title,
    })
  })

  it('renders ancestor and child lineage nodes when present', async () => {
    const lineage: ChipLineage = {
      ancestors: [
        { slug: 'parent', title: 'Parent Chip', ownerDisplayName: 'Ada', posterImageUrl: '/p.png' },
      ],
      children: [
        { slug: 'kid', title: 'Kid Chip', ownerDisplayName: 'Grace', posterImageUrl: '/k.png' },
      ],
      childCount: 1,
    }
    renderDetail(fakeApi({ getLineage: vi.fn().mockResolvedValue(lineage) }))

    expect(await screen.findByText('Parent Chip')).toBeInTheDocument()
    expect(screen.getByText('Kid Chip')).toBeInTheDocument()
    expect(screen.getByText('1 remix of this chip')).toBeInTheDocument()
  })

  it('shows a private-ancestor placeholder for hidden lineage nodes', async () => {
    renderDetail(
      fakeApi({
        getLineage: vi
          .fn()
          .mockResolvedValue({ ancestors: [{ hidden: true }], children: [], childCount: 0 }),
      }),
    )

    expect(await screen.findByText(/private chip/i)).toBeInTheDocument()
  })

  it('does not show the remix button while loading or offline', async () => {
    renderDetail(fakeApi({ get: vi.fn().mockRejectedValue(new ServerUnreachableError()) }))

    await screen.findByText(/share server is offline/i)
    expect(
      screen.queryByRole('button', { name: /remix into my projects/i }),
    ).not.toBeInTheDocument()
  })

  it('clears stale comments when navigating between gallery details', async () => {
    const secondDetail: GalleryChipDetail = {
      ...detail,
      id: 'pub2',
      slug: 'grace-chip-deadbeef',
      title: 'Grace Chip',
      project: createProject('Grace Chip', 'project-2', 2_000),
    }
    const api = fakeApi({
      get: vi.fn((slug: string) =>
        Promise.resolve(slug === 'grace-chip-deadbeef' ? secondDetail : detail),
      ),
    })
    const reactions = fakeReactions()
    reactions.listComments = vi.fn((chipId: string) => {
      if (chipId === 'pub1') {
        return Promise.resolve([
          {
            id: 'comment-1',
            publishedChipId: 'pub1',
            authorUserId: 'u1',
            authorDisplayName: 'Ada',
            body: 'old chip comment',
            createdAt: 1_000,
          },
        ])
      }
      return new Promise<GalleryComment[]>(() => undefined)
    })
    render(
      <AuthStoreProvider api={fakeAuthApi()}>
        <MemoryRouter initialEntries={['/gallery/ada-chip-deadbeef']}>
          <GalleryRouteHarness api={api} reactions={reactions} />
        </MemoryRouter>
      </AuthStoreProvider>,
    )

    expect(await screen.findByText('old chip comment')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Open Grace' }))

    expect(await screen.findByRole('heading', { name: 'Grace Chip' })).toBeInTheDocument()
    expect(screen.queryByText('old chip comment')).not.toBeInTheDocument()
  })
})
