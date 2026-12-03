import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

GlobalWorkerOptions.workerSrc = workerUrl

export function loadPdf(bytes: Uint8Array) {
  return getDocument({ data: new Uint8Array(bytes) })
}

export async function renderThumb(
  pdf: PDFDocumentProxy,
  pageNumber: number,
): Promise<{ url: string; width: number; height: number }> {
  const page = await pdf.getPage(pageNumber)
  const base = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: 280 / base.width })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  try {
    await page.render({ canvas, viewport }).promise
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', 0.72)
    })
    if (!blob) throw new Error('No pude dibujar la página.')
    return { url: URL.createObjectURL(blob), width: base.width, height: base.height }
  } finally {
    canvas.width = 0
    canvas.height = 0
    page.cleanup()
  }
}
