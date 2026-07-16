import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type Konva from 'konva'
import { Circle, Group, Layer, Line, Stage, Transformer } from 'react-konva'
import type {
  Block,
  FreeformVertex,
  Project,
  StudioSpray,
  StudioSticker,
} from '../../../domain/project'
import { snapToGrid } from './geometry'
import type { BlockTransform } from '../../../stores/editorStore'
import { stepZoom, zoomAtPointer } from './viewport'
import { resolveTheme, type ThemeTokens } from '../../../themes/themeTokens'
import { editorStageFrameSize, editorStageSize } from './artworkLayout'
import { BlockArtwork, ChipArtwork, StudioSprayArtwork, StudioStickerArtwork } from './ChipArtwork'
import type {
  SelectedStudioItem,
  SprayTransform,
  StickerTransform,
} from '../../../stores/editorStore'
import { reflowBlocksGlobally } from '../../../studio/globalReflow'
import { rafThrottle } from '../../../lib/rafThrottle'
import {
  AMBIENT_CANONICAL_FRAME,
  ambientFrameAt,
  shouldRunAmbientRaf,
  type AmbientAnimationFrame,
  type AmbientMotionBudget,
} from '../../../visual/ambientEditorAnimation'
import { resolveTileDetail } from '../../../visual/tileDetail'
import { DEFAULT_LAYER_VISIBILITY, type ChipLayerVisibility } from '../layerVisibility'
import { resolveFreeformVertices } from '../../../domain/die/freeformVertices'
import { isEditableTarget } from '../useEditorShortcuts'

const GRID = 16
const MIN_BLOCK = 48
const COLUMN_COORDS = Array.from({ length: 16 }, (_, index) => String(index + 1).padStart(2, '0'))
const ROW_COORDS = Array.from({ length: 16 }, (_, index) => String.fromCharCode(65 + index))
const DEFAULT_AMBIENT_MOTION_BUDGET: AmbientMotionBudget = {
  tier: 'full',
  animateGlow: true,
  animateTraces: true,
  reason: null,
}

type Props = {
  project: Project
  selectedBlockId: string | null
  selectedStudioItem: SelectedStudioItem | null
  onSelectBlock: (id: string | null) => void
  onSelectStudioItem: (item: SelectedStudioItem | null) => void
  layerVisibility?: ChipLayerVisibility
  ambientMotionEnabled?: boolean
  ambientMotionBudget?: AmbientMotionBudget
  onTransformBlock: (id: string, transform: BlockTransform) => void
  onTransformSticker: (id: string, transform: StickerTransform) => void
  onTransformSpray: (id: string, transform: SprayTransform) => void
  onAddFreeformVertex?: (index: number, point: FreeformVertex) => void
  onMoveFreeformVertex?: (index: number, point: FreeformVertex) => void
  onDeleteFreeformVertex?: (index: number) => void
}

export function ChipStage({
  project,
  selectedBlockId,
  selectedStudioItem,
  onSelectBlock,
  onSelectStudioItem,
  layerVisibility = DEFAULT_LAYER_VISIBILITY,
  ambientMotionEnabled,
  ambientMotionBudget,
  onTransformBlock,
  onTransformSticker,
  onTransformSpray,
  onAddFreeformVertex,
  onMoveFreeformVertex,
  onDeleteFreeformVertex,
}: Props) {
  const [scale, setScale] = useState(1)
  const [position, setPosition] = useState({ x: 0, y: 0 })
  const [previewBlocks, setPreviewBlocks] = useState<Project['blocks'] | null>(null)
  const [ambientFrame, setAmbientFrame] = useState<AmbientAnimationFrame | null>(null)
  const [selectedFreeformVertex, setSelectedFreeformVertex] = useState<number | null>(null)
  const budget = ambientMotionBudget ?? DEFAULT_AMBIENT_MOTION_BUDGET
  const runAmbientRaf = shouldRunAmbientRaf(Boolean(ambientMotionEnabled), budget)
  // Pointer-move events can outpace the display; coalesce the reflow + preview
  // re-render to one per animation frame so dragging stays at frame rate.
  const scheduleReflowPreview = useMemo(
    () => rafThrottle((compute: () => Project['blocks']) => setPreviewBlocks(compute())),
    [],
  )
  const scheduleVertexMove = useMemo(
    () =>
      rafThrottle((move: () => void) => {
        move()
      }),
    [],
  )
  useEffect(() => () => scheduleReflowPreview.cancel(), [scheduleReflowPreview])
  useEffect(() => () => scheduleVertexMove.cancel(), [scheduleVertexMove])
  useEffect(() => {
    if (!runAmbientRaf || typeof requestAnimationFrame !== 'function') {
      return
    }

    let raf = 0
    let start: number | null = null
    const tick = (now: number) => {
      if (start === null) start = now
      setAmbientFrame(ambientFrameAt(now - start))
      raf = requestAnimationFrame(tick)
    }

    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [runAmbientRaf])
  const blockRefs = useRef(new Map<string, Konva.Group>())
  const studioRefs = useRef(new Map<string, Konva.Group>())
  const transformerRef = useRef<Konva.Transformer>(null)
  const tokens = resolveTheme(project.theme)
  const backgroundPaint = project.studio.colorSettings.background
  const stageBackground =
    backgroundPaint.mode === 'solid'
      ? backgroundPaint.color
      : `linear-gradient(135deg, ${backgroundPaint.from}, ${backgroundPaint.to})`

  useEffect(() => {
    const transformer = transformerRef.current
    if (transformer === null) return
    const studioKey = selectedStudioItem
      ? `${selectedStudioItem.kind}:${selectedStudioItem.id}`
      : null
    const node = selectedBlockId
      ? blockRefs.current.get(selectedBlockId)
      : studioKey
        ? studioRefs.current.get(studioKey)
        : undefined
    transformer.nodes(node ? [node] : [])
    transformer.getLayer()?.batchDraw()
  }, [
    selectedBlockId,
    selectedStudioItem,
    project.blocks,
    project.studio.stickers,
    project.studio.sprays,
  ])

  const displayProject = previewBlocks === null ? project : { ...project, blocks: previewBlocks }
  const freeformVertices = useMemo(
    () =>
      displayProject.die.shape === 'freeform'
        ? resolveFreeformVertices(displayProject.die.freeform)
        : [],
    [displayProject.die],
  )
  const freeformPoints = useMemo(
    () =>
      freeformVertices.map((vertex) => ({
        x: vertex.x * displayProject.die.width,
        y: vertex.y * displayProject.die.height,
      })),
    [freeformVertices, displayProject.die.width, displayProject.die.height],
  )
  const activeFreeformVertex =
    displayProject.die.shape === 'freeform' &&
    selectedBlockId === null &&
    selectedStudioItem === null &&
    selectedFreeformVertex !== null &&
    selectedFreeformVertex < freeformVertices.length
      ? selectedFreeformVertex
      : null
  useEffect(() => {
    if (activeFreeformVertex === null || displayProject.die.shape !== 'freeform') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return
      if (isEditableTarget(event.target)) return
      if (freeformVertices.length <= 3) return
      event.preventDefault()
      onDeleteFreeformVertex?.(activeFreeformVertex)
      setSelectedFreeformVertex(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [
    displayProject.die.shape,
    activeFreeformVertex,
    freeformVertices.length,
    onDeleteFreeformVertex,
  ])
  // Stickers are fixed-size (rotate only); sprays scale to a radius (no rotation);
  // blocks support both — so the shared Transformer adapts to what is selected.
  const transformerKind = selectedStudioItem?.kind ?? (selectedBlockId ? 'block' : null)
  const tileDetail = useMemo(
    () => resolveTileDetail(project.studio.tileSettings),
    [project.studio.tileSettings],
  )
  const visibleAmbientFrame =
    runAmbientRaf && ambientFrame
      ? {
          ...ambientFrame,
          traceOpacityScale: budget.animateTraces
            ? ambientFrame.traceOpacityScale
            : AMBIENT_CANONICAL_FRAME.traceOpacityScale,
          traceDashOffset: budget.animateTraces
            ? ambientFrame.traceDashOffset
            : AMBIENT_CANONICAL_FRAME.traceDashOffset,
          glowOpacityScale: budget.animateGlow
            ? ambientFrame.glowOpacityScale
            : AMBIENT_CANONICAL_FRAME.glowOpacityScale,
          glowBlurScale: budget.animateGlow
            ? ambientFrame.glowBlurScale
            : AMBIENT_CANONICAL_FRAME.glowBlurScale,
        }
      : null

  // The render props are memoized so the memoized ChipArtwork can skip
  // re-rendering its multi-thousand-node tree on zoom/pan state changes.
  const renderBlock = useCallback(
    (block: Block, blockTokens: ThemeTokens) => (
      <BlockArtwork
        block={block}
        tokens={blockTokens}
        selected={block.id === selectedBlockId}
        finish={block.finish ?? project.finish}
        detail={tileDetail}
        colors={project.studio.colorSettings}
        showLabel={layerVisibility.Label}
        groupRef={(node) => {
          if (node) blockRefs.current.set(block.id, node)
          else blockRefs.current.delete(block.id)
        }}
        groupProps={{
          draggable: true,
          onClick: () => onSelectBlock(block.id),
          onTap: () => onSelectBlock(block.id),
          onDragStart: () => {
            onSelectBlock(block.id)
            setPreviewBlocks(project.blocks)
          },
          onDragMove: (event) => {
            if (project.studio.layoutMode !== 'global-reflow') return
            const pointerX = event.target.x()
            const pointerY = event.target.y()
            scheduleReflowPreview(() => {
              const blocks = project.blocks.map((candidate) =>
                candidate.id === block.id ? { ...candidate, x: pointerX, y: pointerY } : candidate,
              )
              const reflowed = reflowBlocksGlobally({
                blocks,
                die: project.die,
                targetBlockId: block.id,
                target: { x: pointerX, y: pointerY },
              })
              // Keep the dragged tile under the pointer so React's prop does
              // not fight Konva's live drag position; only the others reflow.
              return reflowed.map((candidate) =>
                candidate.id === block.id ? { ...candidate, x: pointerX, y: pointerY } : candidate,
              )
            })
          },
          onDragEnd: (event) => {
            // Drop any pending preview frame so it cannot resurrect stale
            // preview blocks after the drag commits.
            scheduleReflowPreview.cancel()
            setPreviewBlocks(null)
            onTransformBlock(block.id, {
              x: snapToGrid(event.target.x(), GRID),
              y: snapToGrid(event.target.y(), GRID),
              w: block.w,
              h: block.h,
              rotation: block.rotation,
            })
          },
          onTransformEnd: (event) => {
            const node = event.target as Konva.Group
            const scaleX = node.scaleX()
            const scaleY = node.scaleY()
            node.scaleX(1)
            node.scaleY(1)
            onTransformBlock(block.id, {
              x: node.x(),
              y: node.y(),
              w: Math.max(MIN_BLOCK, block.w * scaleX),
              h: Math.max(MIN_BLOCK, block.h * scaleY),
              rotation: node.rotation(),
            })
          },
        }}
      />
    ),
    [
      project,
      selectedBlockId,
      tileDetail,
      layerVisibility,
      onSelectBlock,
      onTransformBlock,
      scheduleReflowPreview,
    ],
  )

  const renderStudioSpray = useCallback(
    (spray: StudioSpray) => (
      <StudioSprayArtwork
        spray={spray}
        selected={selectedStudioItem?.kind === 'spray' && selectedStudioItem.id === spray.id}
        groupRef={(node) => {
          const key = `spray:${spray.id}`
          if (node) studioRefs.current.set(key, node)
          else studioRefs.current.delete(key)
        }}
        groupProps={{
          draggable: true,
          onClick: () => onSelectStudioItem({ kind: 'spray', id: spray.id }),
          onTap: () => onSelectStudioItem({ kind: 'spray', id: spray.id }),
          onDragStart: () => onSelectStudioItem({ kind: 'spray', id: spray.id }),
          onDragEnd: (event) => {
            onTransformSpray(spray.id, {
              x: snapToGrid(event.target.x(), GRID),
              y: snapToGrid(event.target.y(), GRID),
              radius: spray.radius,
            })
          },
          onTransformEnd: (event) => {
            const node = event.target as Konva.Group
            const scaleX = node.scaleX()
            const scaleY = node.scaleY()
            node.scaleX(1)
            node.scaleY(1)
            onTransformSpray(spray.id, {
              x: node.x(),
              y: node.y(),
              radius: Math.max(24, spray.radius * Math.max(scaleX, scaleY)),
            })
          },
        }}
      />
    ),
    [selectedStudioItem, onSelectStudioItem, onTransformSpray],
  )

  const renderStudioSticker = useCallback(
    (sticker: StudioSticker) => (
      <StudioStickerArtwork
        sticker={sticker}
        selected={selectedStudioItem?.kind === 'sticker' && selectedStudioItem.id === sticker.id}
        groupRef={(node) => {
          const key = `sticker:${sticker.id}`
          if (node) studioRefs.current.set(key, node)
          else studioRefs.current.delete(key)
        }}
        groupProps={{
          draggable: true,
          onClick: () => onSelectStudioItem({ kind: 'sticker', id: sticker.id }),
          onTap: () => onSelectStudioItem({ kind: 'sticker', id: sticker.id }),
          onDragStart: () => onSelectStudioItem({ kind: 'sticker', id: sticker.id }),
          onDragEnd: (event) => {
            onTransformSticker(sticker.id, {
              x: snapToGrid(event.target.x(), GRID),
              y: snapToGrid(event.target.y(), GRID),
              rotation: sticker.rotation,
            })
          },
          onTransformEnd: (event) => {
            const node = event.target as Konva.Group
            node.scaleX(1)
            node.scaleY(1)
            onTransformSticker(sticker.id, {
              x: node.x(),
              y: node.y(),
              rotation: node.rotation(),
            })
          },
        }}
      />
    ),
    [selectedStudioItem, onSelectStudioItem, onTransformSticker],
  )

  const stageSize = editorStageSize(project.die)
  const frameSize = editorStageFrameSize(project.die)
  const zoomLabel = `Zoom ${Math.round(scale * 100)}%`
  const adjustZoom = (delta: number) => {
    setScale((current) => stepZoom(current, delta))
  }
  const resetView = () => {
    setScale(1)
    setPosition({ x: 0, y: 0 })
  }
  const freeformAccent = tokens.accents[0] ?? tokens.selectStroke
  const normalizeFreeformPoint = (point: { x: number; y: number }): FreeformVertex => ({
    x: displayProject.die.width === 0 ? 0 : point.x / displayProject.die.width,
    y: displayProject.die.height === 0 ? 0 : point.y / displayProject.die.height,
  })

  return (
    <div
      className="chip-stage-frame"
      style={{
        background: stageBackground || tokens.background[tokens.background.length - 1].color,
      }}
    >
      <div
        className="chip-stage-frame__chrome"
        style={{ width: frameSize.width, minHeight: frameSize.height }}
      >
        <div className="chip-stage-frame__readout" aria-hidden="true">
          <span>scale {scale.toFixed(2)}x</span>
          <span>x {Math.round(position.x)}</span>
          <span>y {Math.round(position.y)}</span>
        </div>
        <div
          aria-label="Chip coordinate workspace"
          className="chip-coordinate-workspace"
          role="region"
          style={{ width: stageSize.width, height: stageSize.height }}
        >
          <div aria-label="Column coordinates" className="chip-coordinate-workspace__columns">
            {COLUMN_COORDS.map((coord) => (
              <span key={coord}>{coord}</span>
            ))}
          </div>
          <div aria-label="Row coordinates" className="chip-coordinate-workspace__rows">
            {ROW_COORDS.map((coord) => (
              <span key={coord}>{coord}</span>
            ))}
          </div>
          <Stage
            width={stageSize.width}
            height={stageSize.height}
            scaleX={scale}
            scaleY={scale}
            x={position.x}
            y={position.y}
            draggable
            onWheel={(event) => {
              event.evt.preventDefault()
              const stage = event.target.getStage()
              const pointer = stage?.getPointerPosition()
              if (!stage || !pointer) return
              const next = zoomAtPointer({
                pointer,
                stagePos: { x: stage.x(), y: stage.y() },
                oldScale: scale,
                deltaY: event.evt.deltaY,
              })
              setScale(next.scale)
              setPosition(next.pos)
            }}
            onDragEnd={(event) => {
              if (event.target === event.target.getStage()) {
                setPosition({ x: event.target.x(), y: event.target.y() })
              }
            }}
            onMouseDown={(event) => {
              if (event.target === event.target.getStage()) onSelectBlock(null)
            }}
            className="chip-stage-canvas"
          >
            <Layer>
              <ChipArtwork
                project={displayProject}
                layerVisibility={layerVisibility}
                ambientAnimation={visibleAmbientFrame ?? undefined}
                renderBlock={renderBlock}
                renderStudioSpray={renderStudioSpray}
                renderStudioSticker={renderStudioSticker}
              />
              {displayProject.die.shape === 'freeform' ? (
                <Group name="freeform-vertex-editor">
                  <Line
                    name="freeform-outline-guide"
                    points={freeformPoints.flatMap((point) => [point.x, point.y])}
                    closed
                    stroke={freeformAccent}
                    strokeWidth={2}
                    opacity={0.5}
                    listening={false}
                  />
                  {freeformPoints.map((point, index) => {
                    const next = freeformPoints[(index + 1) % freeformPoints.length]
                    if (next === undefined) return null
                    return (
                      <Line
                        key={`edge-${index}`}
                        name="freeform-edge-target"
                        points={[point.x, point.y, next.x, next.y]}
                        stroke={freeformAccent}
                        strokeWidth={14}
                        opacity={0.01}
                        onDblClick={() => {
                          onAddFreeformVertex?.(
                            index + 1,
                            normalizeFreeformPoint({
                              x: (point.x + next.x) / 2,
                              y: (point.y + next.y) / 2,
                            }),
                          )
                        }}
                        onDblTap={() => {
                          onAddFreeformVertex?.(
                            index + 1,
                            normalizeFreeformPoint({
                              x: (point.x + next.x) / 2,
                              y: (point.y + next.y) / 2,
                            }),
                          )
                        }}
                      />
                    )
                  })}
                  {freeformPoints.map((point, index) => {
                    const selected = activeFreeformVertex === index
                    const moveVertex = (event: Konva.KonvaEventObject<DragEvent>) => {
                      onMoveFreeformVertex?.(
                        index,
                        normalizeFreeformPoint({ x: event.target.x(), y: event.target.y() }),
                      )
                    }
                    return (
                      <Circle
                        key={`vertex-${index}`}
                        name="freeform-vertex-handle"
                        x={point.x}
                        y={point.y}
                        radius={selected ? 8 : 6}
                        fill={selected ? '#ffffff' : freeformAccent}
                        stroke="#07131f"
                        strokeWidth={2}
                        draggable
                        onClick={() => {
                          onSelectBlock(null)
                          onSelectStudioItem(null)
                          setSelectedFreeformVertex(index)
                        }}
                        onTap={() => {
                          onSelectBlock(null)
                          onSelectStudioItem(null)
                          setSelectedFreeformVertex(index)
                        }}
                        onDragStart={() => setSelectedFreeformVertex(index)}
                        onDragMove={(event) => scheduleVertexMove(() => moveVertex(event))}
                        onDragEnd={(event) => {
                          scheduleVertexMove.cancel()
                          moveVertex(event)
                        }}
                      />
                    )
                  })}
                </Group>
              ) : null}
              <Transformer
                ref={transformerRef}
                rotateEnabled={transformerKind !== 'spray'}
                resizeEnabled={transformerKind !== 'sticker'}
                enabledAnchors={transformerKind === 'sticker' ? [] : undefined}
                boundBoxFunc={(oldBox, newBox) =>
                  newBox.width < MIN_BLOCK || newBox.height < MIN_BLOCK ? oldBox : newBox
                }
              />
            </Layer>
          </Stage>
          <div aria-label="Canvas zoom controls" className="chip-stage-zoom-controls" role="group">
            <button aria-label="Fit view" type="button" onClick={resetView}>
              []
            </button>
            <button aria-label="Zoom out" type="button" onClick={() => adjustZoom(-0.1)}>
              -
            </button>
            <span>{zoomLabel}</span>
            <button aria-label="Zoom in" type="button" onClick={() => adjustZoom(0.1)}>
              +
            </button>
            <button aria-label="Reset view" type="button" onClick={resetView}>
              R
            </button>
          </div>
        </div>
        <div aria-label="Canvas status readouts" className="chip-stage-status" role="region">
          <span>VIEW {Math.round(scale * 100)}%</span>
          <span>GRID 10µm</span>
          <span>SNAP ON</span>
          <span>DRC OFF</span>
          <span>MOTION {runAmbientRaf ? budget.tier.toUpperCase() : 'OFF'}</span>
        </div>
      </div>
    </div>
  )
}
