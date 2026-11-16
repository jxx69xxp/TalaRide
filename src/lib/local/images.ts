/** Downscale so the long side is at most maxSide, re-encode as JPEG. EXIF rotation is applied by the decoder. */
export const compressImage = async (file: Blob, maxSide = 1600, quality = 0.8): Promise<Blob> => {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bmp.width * k))
    canvas.height = Math.max(1, Math.round(bmp.height * k))
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((res, rej) =>
      canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode image'))), 'image/jpeg', quality))
  } finally {
    bmp.close?.()
  }
}
