const MAX_EDGE = 1080
const THUMBNAIL_EDGE = 420
const TARGET_SIZE = 240 * 1024
const THUMBNAIL_SIZE = 80 * 1024

async function loadImage(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' })
    } catch {
      // Safari may reject an otherwise decodable image through createImageBitmap.
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

function dimensions(width: number, height: number, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

async function encode(image: ImageBitmap | HTMLImageElement, maxEdge: number, targetSize?: number) {
  const sourceWidth = 'naturalWidth' in image ? image.naturalWidth : image.width
  const sourceHeight = 'naturalHeight' in image ? image.naturalHeight : image.height
  let { width, height } = dimensions(sourceWidth, sourceHeight, maxEdge)
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) throw new Error('当前浏览器无法处理图片')
  let quality = 0.8
  let blob: Blob | null = null

  for (let attempt = 0; attempt < 7; attempt += 1) {
    canvas.width = width
    canvas.height = height
    context.drawImage(image, 0, 0, width, height)
    blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality))
    if (blob?.type !== 'image/webp') blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    if (!blob) throw new Error('图片压缩失败，请换一张图片重试')
    if (!targetSize || blob.size <= targetSize) break
    if (quality > 0.55) quality = Math.max(0.55, quality - 0.1)
    else {
      width = Math.max(1, Math.round(width * 0.85))
      height = Math.max(1, Math.round(height * 0.85))
    }
  }
  if ('close' in image) image.close()
  if (!blob) throw new Error('图片压缩失败，请换一张图片重试')
  return blob
}

export async function compressImage(file: File) {
  if (!file.type.startsWith('image/')) throw new Error(`${file.name} 不是图片文件`)
  if (file.size > 30 * 1024 * 1024) throw new Error(`${file.name} 超过 30MB，请先缩小图片`)
  const image = await loadImage(file)
  const original = await encode(image, MAX_EDGE, TARGET_SIZE)
  if (original.size > TARGET_SIZE) {
    // The target is best-effort for unusually detailed photos; still keep a usable JPEG.
  }
  return original
}

export async function createThumbnail(file: Blob) {
  const image = await loadImage(file)
  return encode(image, THUMBNAIL_EDGE, THUMBNAIL_SIZE)
}

export function imageExtension(image: Blob) {
  return image.type === 'image/webp' ? 'webp' : image.type === 'image/png' ? 'png' : 'jpg'
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
