import { useEffect, useRef } from 'react'
import { reconcile, type SyncMeta } from '../../domain/sync/reconcile'
import type { ProjectRepository } from '../../storage/projectRepository'
import { useAuthStore } from '../../stores/authStoreContext'
import { useProjectStoreApi } from '../../stores/projectStoreContext'
import { ServerUnreachableError, type SyncApi } from './syncApi'
import type { SyncStatusStore } from './syncStatusStore'
import type { SyncAuthGate } from './syncingRepository'
import { createMemorySyncTombstoneStore, type SyncTombstoneStore } from './syncTombstoneStore'

const SYNC_INTERVAL_MS = 30_000

export type SyncPassState = {
  since: number
  remoteById: Map<string, Awaited<ReturnType<SyncApi['pull']>>[number]>
}

export function createSyncPassState(): SyncPassState {
  return { since: 0, remoteById: new Map() }
}

// Pulls the complete server snapshot and reconciles it against the raw local
// repository. Remote applies use the raw repo so they do not echo back as pushes.
export async function runSyncPass(
  local: ProjectRepository,
  api: SyncApi,
  tombstones: SyncTombstoneStore = createMemorySyncTombstoneStore(),
  syncState?: SyncPassState,
): Promise<void> {
  const [localProjects, localTombstones, delta] = await Promise.all([
    local.list(),
    tombstones.list(),
    api.pull(syncState?.since ?? 0),
  ])
  if (syncState !== undefined) {
    for (const record of delta) syncState.remoteById.set(record.projectId, record)
  }
  const remote = syncState === undefined ? delta : [...syncState.remoteById.values()]

  const localMeta: SyncMeta[] = [
    ...localProjects.map((project) => ({ id: project.id, updatedAt: project.updatedAt })),
    ...localTombstones,
  ]
  const remoteMeta: SyncMeta[] = remote.map((record) => ({
    id: record.projectId,
    updatedAt: record.updatedAt,
    deleted: record.deleted,
  }))
  const plan = reconcile(localMeta, remoteMeta)

  const remoteById = new Map(remote.map((record) => [record.projectId, record]))
  const localById = new Map(localProjects.map((project) => [project.id, project]))
  const tombstoneById = new Map(localTombstones.map((tombstone) => [tombstone.id, tombstone]))

  for (const id of plan.toApply) {
    const record = remoteById.get(id)
    if (record !== undefined && record.project !== null) {
      await local.save(record.project)
      await tombstones.remove(id)
    }
  }
  for (const id of plan.toDeleteLocal) {
    await local.remove(id)
    await tombstones.remove(id)
  }
  for (const id of plan.toPush) {
    if (tombstoneById.has(id)) {
      const acknowledged = await api.remove(id)
      syncState?.remoteById.set(id, acknowledged)
      await tombstones.remove(id)
      continue
    }
    const project = localById.get(id)
    if (project !== undefined) {
      const acknowledged = await api.push(project)
      syncState?.remoteById.set(id, acknowledged)
    }
  }

  for (const tombstone of localTombstones) {
    const record = remoteById.get(tombstone.id)
    if (record?.deleted === true && record.updatedAt >= tombstone.updatedAt) {
      await tombstones.remove(tombstone.id)
    }
  }
  if (syncState !== undefined && delta.length > 0) {
    syncState.since = Math.max(syncState.since, ...delta.map((record) => record.updatedAt))
  }
}

export function SyncEngine({
  local,
  api,
  gate,
  statusStore,
  tombstones = createMemorySyncTombstoneStore(),
}: {
  local: ProjectRepository
  api: SyncApi
  gate: SyncAuthGate
  statusStore: SyncStatusStore
  tombstones?: SyncTombstoneStore
}): null {
  const auth = useAuthStore()
  const projectStore = useProjectStoreApi()
  const syncStateRef = useRef<SyncPassState>(createSyncPassState())
  const authenticated = auth.status === 'authenticated'

  useEffect(() => {
    // The gate is an intentionally mutable bridge used by the repository outside React.
    // eslint-disable-next-line react-hooks/immutability
    gate.authenticated = authenticated
  }, [authenticated, gate])

  useEffect(() => {
    if (!authenticated) {
      syncStateRef.current = createSyncPassState()
      statusStore.setState({ status: 'idle' })
      return
    }

    let cancelled = false
    let inFlight = false
    async function pass() {
      if (inFlight) return
      inFlight = true
      statusStore.setState({ status: 'syncing' })
      try {
        await runSyncPass(local, api, tombstones, syncStateRef.current)
        if (!cancelled) await projectStore.getState().load()
        if (!cancelled) statusStore.setState({ status: 'synced' })
      } catch (error) {
        if (!cancelled) {
          statusStore.setState({
            status: error instanceof ServerUnreachableError ? 'offline' : 'error',
          })
        }
      } finally {
        inFlight = false
      }
    }

    void pass()
    const interval = window.setInterval(() => void pass(), SYNC_INTERVAL_MS)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void pass()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelled = true
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [authenticated, local, api, projectStore, statusStore, tombstones])

  return null
}
