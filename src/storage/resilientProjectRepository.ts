import type { ProjectRepository } from './projectRepository'

export function createResilientProjectRepository(
  primary: ProjectRepository,
  fallback: ProjectRepository,
): ProjectRepository {
  // Once the primary store fails for any operation, stay on the fallback for the
  // rest of the session. A per-operation retry would let a later read hit a
  // recovered primary and return data the fallback already superseded.
  let primaryFailed = false
  let initialized: Promise<void> | null = null

  function ensureInitialized(): Promise<void> {
    if (initialized !== null) return initialized
    initialized = (async () => {
      let primaryProjects
      try {
        primaryProjects = await primary.list()
      } catch (error) {
        primaryFailed = true
        console.warn(
          '[storage] primary repository failed; using local fallback for this session',
          error,
        )
        return
      }
      let fallbackProjects
      try {
        fallbackProjects = await fallback.list()
      } catch (error) {
        // A broken fallback must not take a healthy primary offline.
        console.warn('[storage] fallback recovery was unavailable', error)
        return
      }
      const primaryById = new Map(primaryProjects.map((project) => [project.id, project]))
      for (const fallbackProject of fallbackProjects) {
        const primaryProject = primaryById.get(fallbackProject.id)
        if (primaryProject === undefined || fallbackProject.updatedAt > primaryProject.updatedAt) {
          try {
            await primary.save(fallbackProject)
          } catch (error) {
            primaryFailed = true
            console.warn(
              '[storage] primary repository failed; using local fallback for this session',
              error,
            )
            return
          }
        }
      }
    })()
    return initialized
  }

  async function run<T>(
    operation: () => Promise<T>,
    fallbackOperation: () => Promise<T>,
  ): Promise<T> {
    await ensureInitialized()
    if (primaryFailed) return fallbackOperation()
    try {
      return await operation()
    } catch (error) {
      primaryFailed = true
      console.warn(
        '[storage] primary repository failed; using local fallback for this session',
        error,
      )
      return fallbackOperation()
    }
  }

  return {
    list: () =>
      run(
        () => primary.list(),
        () => fallback.list(),
      ),
    get: (id) =>
      run(
        () => primary.get(id),
        () => fallback.get(id),
      ),
    save: (project) =>
      run(
        () => primary.save(project),
        () => fallback.save(project),
      ),
    remove: (id) =>
      run(
        () => primary.remove(id),
        () => fallback.remove(id),
      ),
  }
}
