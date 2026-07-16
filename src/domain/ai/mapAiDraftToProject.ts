import { buildBlock } from '../blockFactory'
import { defaultFinishForTheme } from '../material/chipFinish'
import { createProject } from '../projectFactory'
import type { BlockType, DieShape, Project, StyleTheme } from '../project'
import {
  capBlockLabel,
  clampFractionalBlock,
  KNOWN_BLOCK_TYPES,
  MAX_BLOCK_LABEL,
} from './blockClamp'
import type { AiChipDraft } from './aiChipDraft'

const DIE_SHAPES: ReadonlySet<string> = new Set<DieShape>(['rect', 'square', 'circle', 'hexagon'])

const THEMES: ReadonlySet<string> = new Set<StyleTheme>([
  'neon',
  'retro',
  'military',
  'keynote',
  'mono',
])

/**
 * Maps any AiChipDraft to a domain-valid Project. Unknown block types are dropped,
 * and every block is clamped inside the die's bounding box with a sequential z-order,
 * so adversarial AI output can never yield an invalid project. M0 uses a rectangular
 * bounding clamp for all die shapes (shape-aware clamping is deferred to a later milestone).
 */
export function mapAiDraftToProject(draft: AiChipDraft, id?: string, now?: number): Project {
  const name = draft.name?.trim() ? draft.name.trim().slice(0, MAX_BLOCK_LABEL) : 'AI Draft Chip'
  const project = createProject(name, id, now)
  const shape = DIE_SHAPES.has(draft.dieShape) ? draft.dieShape : 'rect'
  project.die = { ...project.die, shape }
  if (draft.theme !== undefined && THEMES.has(draft.theme)) {
    project.theme = draft.theme
    project.finish = defaultFinishForTheme(project.theme)
  }

  let z = 0
  for (const block of draft.blocks) {
    if (!KNOWN_BLOCK_TYPES.has(block.type)) continue
    const built = buildBlock(project, block.type as BlockType)
    const rect = clampFractionalBlock(project.die, block)
    project.blocks.push({
      ...built,
      ...rect,
      label: capBlockLabel(block.label),
      zIndex: z,
    })
    z += 1
  }
  return project
}
