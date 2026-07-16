import type { SyncMeta } from '../../domain/sync/reconcile'

export type SyncTombstone = SyncMeta & { deleted: true }

export type SyncTombstoneStore = {
  list: () => Promise<SyncTombstone[]>
  put: (tombstone: SyncTombstone) => Promise<void>
  remove: (id: string) => Promise<void>
}

export function createMemorySyncTombstoneStore(seed: SyncTombstone[] = []): SyncTombstoneStore {
  const byId = new Map(seed.map((tombstone) => [tombstone.id, tombstone]))
  return {
    list: async () => [...byId.values()],
    put: async (tombstone) => void byId.set(tombstone.id, tombstone),
    remove: async (id) => void byId.delete(id),
  }
}

export function createLocalStorageSyncTombstoneStore(
  storageKey = 'vsl.sync-tombstones',
): SyncTombstoneStore {
  function read(): SyncTombstone[] {
    try {
      const parsed = JSON.parse(localStorage.getItem(storageKey) ?? '[]') as unknown
      if (!Array.isArray(parsed)) return []
      return parsed.filter(
        (value): value is SyncTombstone =>
          typeof value === 'object' &&
          value !== null &&
          typeof (value as SyncTombstone).id === 'string' &&
          Number.isFinite((value as SyncTombstone).updatedAt) &&
          (value as SyncTombstone).deleted === true,
      )
    } catch {
      return []
    }
  }

  function write(tombstones: SyncTombstone[]) {
    localStorage.setItem(storageKey, JSON.stringify(tombstones))
  }

  return {
    list: async () => read(),
    async put(tombstone) {
      const byId = new Map(read().map((value) => [value.id, value]))
      byId.set(tombstone.id, tombstone)
      write([...byId.values()])
    },
    async remove(id) {
      write(read().filter((value) => value.id !== id))
    },
  }
}
