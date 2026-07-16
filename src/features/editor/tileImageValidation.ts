const MAX_TILE_IMAGE_BYTES = 2 * 1024 * 1024
const RASTER_DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,([a-z\d+/=]+)$/i

export function validateTileImageDataUrl(value: string): string | null {
  const match = RASTER_DATA_URL.exec(value)
  if (match === null) return 'Use an embedded image in PNG, JPEG, or WebP format.'
  const padding = match[1].endsWith('==') ? 2 : match[1].endsWith('=') ? 1 : 0
  const bytes = Math.floor((match[1].length * 3) / 4) - padding
  return bytes <= MAX_TILE_IMAGE_BYTES ? null : 'Tile image is too large (2 MB maximum).'
}

export function validateTileImageFile(file: File): string | null {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    return 'Use a PNG, JPEG, or WebP image.'
  }
  return file.size <= MAX_TILE_IMAGE_BYTES ? null : 'Tile image is too large (2 MB maximum).'
}
