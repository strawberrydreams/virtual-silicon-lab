import type { ProjectRepository } from '../../storage/projectRepository'
import type { SyncApi } from './syncApi'
import { createMemorySyncTombstoneStore, type SyncTombstoneStore } from './syncTombstoneStore'

export type SyncAuthGate = { authenticated: boolean }

// Local writes are authoritative: persist to the local repository first, then
// mirror to sync best-effort only when the user is authenticated.
export function createSyncingRepository(
  local: ProjectRepository,
  api: SyncApi,
  gate: SyncAuthGate,
  tombstones: SyncTombstoneStore = createMemorySyncTombstoneStore(),
  now: () => number = Date.now,
): ProjectRepository {
  async function bestEffort(action: () => Promise<unknown>): Promise<void> {
    try {
      await action()
    } catch {
      // A later sync pass reconciles transient/offline failures.
    }
  }

  return {
    list: () => local.list(),
    get: (id) => local.get(id),
    async save(project) {
      await local.save(project)
      if (gate.authenticated) await bestEffort(() => api.push(project))
    },
    async remove(id) {
      if (!gate.authenticated) {
        await local.remove(id)
        return
      }
      await tombstones.put({ id, updatedAt: now(), deleted: true })
      try {
        await local.remove(id)
      } catch (error) {
        await tombstones.remove(id).catch(() => undefined)
        throw error
      }
      try {
        await api.remove(id)
        await tombstones.remove(id)
      } catch {
        // The persistent local tombstone is retried by the next sync pass.
      }
    },
  }
}
