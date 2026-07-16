import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom'
import type { Project, RemixOrigin } from '../domain/project'
import {
  AccountPage,
  ForgotPasswordPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from '../features/account/AccountPage'
import { AdminPage } from '../features/admin/AdminPage'
import { ContestDetailPage } from '../features/contests/ContestDetailPage'
import { ContestsPage } from '../features/contests/ContestsPage'
import { MobileEditor } from '../features/editor/MobileEditor'
import { EditorPage } from '../features/editor/EditorPage'
import { GalleryDetailPage } from '../features/gallery/GalleryDetailPage'
import { GalleryPage } from '../features/gallery/GalleryPage'
import { LandingPage } from '../features/landing/LandingPage'
import { ProfilePage } from '../features/profile/ProfilePage'
import { liveAiDraftApi } from '../features/projects/aiDraftApi'
import { ProjectDashboard } from '../features/projects/ProjectDashboard'
import { SyncStatusIndicator } from '../features/sync/SyncStatusIndicator'
import { SyncEngine } from '../features/sync/syncEngine'
import { liveSyncApi } from '../features/sync/syncApi'
import { createSyncStatusStore, type SyncStatusStore } from '../features/sync/syncStatusStore'
import { createSyncingRepository, type SyncAuthGate } from '../features/sync/syncingRepository'
import { createLocalStorageSyncTombstoneStore } from '../features/sync/syncTombstoneStore'
import { PRESET_CATALOG } from '../presets/presetCatalog'
import { AuthStoreProvider, useAuthStore } from '../stores/authStoreContext'
import {
  createDefaultRepository,
  ProjectStoreProvider,
  useProjectStore,
} from '../stores/projectStoreContext'
import { resolveHeroSetForProject } from '../visual/heroSetCatalog'
import {
  PAGE_THEME_NAMES,
  pageThemes,
  resolvePageTheme,
  type PageThemeName,
} from '../visual/pageThemes'
import { usePageTheme } from '../visual/pageThemeStore'
import { useIsMobile } from './useIsMobile'

function LandingRoute() {
  const store = useProjectStore()
  return (
    <LandingPage
      projectsCount={store.projects.length}
      presets={PRESET_CATALOG}
      createProject={store.create}
      remixPreset={store.remixPreset}
    />
  )
}

function DashboardRoute() {
  const store = useProjectStore()
  return (
    <ProjectDashboard
      projects={store.projects}
      presets={PRESET_CATALOG}
      createProject={store.create}
      createRandomProject={store.createRandom}
      remixPreset={store.remixPreset}
      generateAiChip={async (prompt) =>
        store.createFromAiDraft(await liveAiDraftApi.generateDraft(prompt))
      }
      duplicateProject={store.duplicate}
      removeProject={store.remove}
    />
  )
}

function EditorRoute() {
  const { projectId = '' } = useParams()
  const store = useProjectStore()
  const [, setPageTheme] = usePageTheme()
  const [project, setProject] = useState<Project | 'loading' | 'missing'>('loading')
  const [saveError, setSaveError] = useState<string | null>(null)
  const autoThemedProjectId = useRef<string | null>(null)
  const isMobile = useIsMobile()
  const saveProject = store.save
  const persistProject = useCallback(
    (nextProject: Project) => {
      void saveProject(nextProject)
        .then(() => setSaveError(null))
        .catch(() =>
          setSaveError('Project could not be saved. Check browser storage and try again.'),
        )
    },
    [saveProject],
  )

  // Reset to the loading state when the route's project id changes, derived during
  // render so the effect only owns the async load. `store` is the reactive store
  // state (a new ref on every autosave), so the fetch keys on the stable `store.get`
  // method to avoid re-fetching whenever the project list changes.
  const [loadedId, setLoadedId] = useState(projectId)
  if (loadedId !== projectId) {
    setLoadedId(projectId)
    setProject('loading')
  }

  const loadProject = store.get
  useEffect(() => {
    let active = true
    loadProject(projectId)
      .then((found) => active && setProject(found ?? 'missing'))
      .catch(() => active && setProject('missing'))
    return () => {
      active = false
    }
  }, [projectId, loadProject])

  useEffect(() => {
    if (project === 'loading' || project === 'missing') return
    // Opening a hero set switches the page theme once to its intended "fit".
    // We apply it at most once per project id so a manual switch afterward sticks
    // instead of snapping back on the next re-render.
    if (autoThemedProjectId.current === project.id) return
    autoThemedProjectId.current = project.id
    const heroSet = resolveHeroSetForProject(project)
    if (heroSet) setPageTheme(heroSet.pageTheme)
  }, [project, setPageTheme])

  if (project === 'loading') return <p className="p-8">Loading project...</p>

  if (project === 'missing') {
    return (
      <main className="min-h-screen bg-[#071015] p-8 text-[#d8f7ff]">
        <p className="text-xs uppercase tracking-[0.45em] text-cyan-300">
          Concept Fabrication Terminal
        </p>
        <h1 className="mt-4 text-2xl uppercase tracking-[0.18em]">Project not found</h1>
        <p className="mt-3 max-w-xl text-sm text-slate-400">
          This project may have been deleted, or the link is no longer valid.
        </p>
        <Link
          className="mt-6 inline-block border border-cyan-300 px-4 py-2 text-xs uppercase tracking-[0.18em]"
          to="/dashboard"
        >
          Back to Dashboard
        </Link>
      </main>
    )
  }

  if (isMobile)
    return (
      <>
        <MobileEditor key={project.id} project={project} persist={persistProject} />
        {saveError !== null ? <p role="alert">{saveError}</p> : null}
      </>
    )

  return (
    <>
      <EditorPage
        key={project.id}
        project={project}
        persist={persistProject}
        onSaveVariation={store.createFromAiDraft}
      />
      {saveError !== null ? <p role="alert">{saveError}</p> : null}
    </>
  )
}

function GalleryDetailRoute() {
  const store = useProjectStore()
  const navigate = useNavigate()
  const [, setPageTheme] = usePageTheme()
  const onProjectLoaded = useCallback(
    (project: Project) => {
      const heroSet = resolveHeroSetForProject(project)
      if (heroSet) setPageTheme(heroSet.pageTheme)
    },
    [setPageTheme],
  )
  const onRemix = useCallback(
    async (project: Project, origin: RemixOrigin) => {
      const remix = await store.remixImport(project, origin)
      navigate(`/editor/${remix.id}`)
    },
    [store, navigate],
  )
  return <GalleryDetailPage onProjectLoaded={onProjectLoaded} onRemix={onRemix} />
}

function ContestDetailRoute() {
  const { id } = useParams()
  const auth = useAuthStore()
  if (id === undefined) return <Navigate to="/contests" replace />
  return (
    <ContestDetailPage
      contestId={id}
      isAuthenticated={auth.status === 'authenticated'}
      isAdmin={auth.isAdmin}
      currentUserId={auth.user?.id ?? null}
    />
  )
}

export function App() {
  const [themeName, setTheme] = usePageTheme()
  const pageTheme = resolvePageTheme(themeName)
  const [local] = useState(() => createDefaultRepository())
  const [gate] = useState<SyncAuthGate>(() => ({ authenticated: false }))
  const [tombstones] = useState(() => createLocalStorageSyncTombstoneStore())
  const [syncingRepository] = useState(() =>
    createSyncingRepository(local, liveSyncApi, gate, tombstones),
  )
  const [syncStatusStore] = useState(() => createSyncStatusStore())

  return (
    <div
      className="app-shell"
      data-page-theme={pageTheme.name}
      data-testid="app-shell"
      style={pageTheme.cssVariables}
    >
      <ProjectStoreProvider repository={syncingRepository}>
        <AuthStoreProvider>
          <SyncEngine
            local={local}
            api={liveSyncApi}
            gate={gate}
            statusStore={syncStatusStore}
            tombstones={tombstones}
          />
          <SiteHeader
            themeName={themeName}
            onThemeChange={setTheme}
            syncStatusStore={syncStatusStore}
          />
          <div className="app-shell__route">
            <Routes>
              <Route path="/" element={<LandingRoute />} />
              <Route path="/dashboard" element={<DashboardRoute />} />
              <Route path="/editor/:projectId" element={<EditorRoute />} />
              <Route path="/account" element={<AccountPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="/gallery" element={<GalleryPage />} />
              <Route path="/gallery/:slug" element={<GalleryDetailRoute />} />
              <Route path="/u/:handle" element={<ProfilePage />} />
              <Route path="/contests" element={<ContestsPage />} />
              <Route path="/contests/:id" element={<ContestDetailRoute />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </div>
          <SiteFooter />
        </AuthStoreProvider>
      </ProjectStoreProvider>
    </div>
  )
}

function SiteHeader({
  themeName,
  onThemeChange,
  syncStatusStore,
}: {
  themeName: PageThemeName
  onThemeChange: (theme: PageThemeName) => void
  syncStatusStore: SyncStatusStore
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const isMobile = useIsMobile()
  const closeMenu = useCallback(() => setMenuOpen(false), [])

  // Close the drawer when the viewport grows back to desktop, so a drawer opened
  // on a phone does not stay stuck open after rotating/resizing.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- close the drawer in response to a viewport change (returning to desktop), so a drawer opened on a phone does not stay stuck open after rotating/resizing
    if (!isMobile) setMenuOpen(false)
  }, [isMobile])

  // Escape closes the drawer for keyboard users.
  useEffect(() => {
    if (!menuOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])

  return (
    <header className="site-header">
      <Link className="site-header__brand" to="/" onClick={closeMenu}>
        Virtual Silicon Lab
      </Link>
      <div className="site-header__right">
        <button
          type="button"
          className="site-header__menu-toggle"
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={menuOpen}
          aria-controls="primary-nav"
          onClick={() => setMenuOpen((open) => !open)}
        >
          ☰
        </button>
        {menuOpen && (
          <button
            type="button"
            className="site-header__nav-backdrop"
            aria-hidden="true"
            tabIndex={-1}
            onClick={closeMenu}
          />
        )}
        <nav
          id="primary-nav"
          aria-label="Primary navigation"
          className="site-header__nav"
          data-open={menuOpen}
        >
          <Link to="/" onClick={closeMenu}>
            Lab
          </Link>
          <Link to="/dashboard" onClick={closeMenu}>
            Projects
          </Link>
          <Link to="/gallery" onClick={closeMenu}>
            Gallery
          </Link>
          <Link to="/contests" onClick={closeMenu}>
            Contests
          </Link>
          <AccountNavLink onNavigate={closeMenu} />
          <AdminNavLink onNavigate={closeMenu} />
        </nav>
        <SyncStatusIndicator store={syncStatusStore} />
        <ThemeSwitcher current={themeName} onChange={onThemeChange} />
      </div>
    </header>
  )
}

function AccountNavLink({ onNavigate }: { onNavigate?: () => void }) {
  const auth = useAuthStore()
  const label =
    auth.status === 'authenticated' && auth.user !== null ? auth.user.displayName : 'Account'
  return (
    <Link to="/account" onClick={onNavigate}>
      {label}
    </Link>
  )
}

function AdminNavLink({ onNavigate }: { onNavigate?: () => void }) {
  const auth = useAuthStore()
  if (!auth.isAdmin) return null
  return (
    <Link to="/admin" onClick={onNavigate}>
      Admin
    </Link>
  )
}

function SiteFooter() {
  return (
    <footer className="site-footer">
      <span>Local-first chip studio</span>
      <span>Editor, projects, and exports stay in this browser.</span>
    </footer>
  )
}

function ThemeSwitcher({
  current,
  onChange,
}: {
  current: PageThemeName
  onChange: (theme: PageThemeName) => void
}) {
  return (
    <div aria-label="Page theme controls" className="page-theme-switcher" role="group">
      {PAGE_THEME_NAMES.map((themeName) => (
        <button
          aria-label={`${pageThemes[themeName].label} theme`}
          aria-pressed={themeName === current}
          className="page-theme-switcher__button"
          key={themeName}
          onClick={() => onChange(themeName)}
          title={`${pageThemes[themeName].label} theme`}
          type="button"
        >
          {pageThemes[themeName].label.slice(0, 1)}
        </button>
      ))}
    </div>
  )
}
