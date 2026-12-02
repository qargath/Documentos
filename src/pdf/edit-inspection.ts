import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium'

export type PdfBounds = [number, number, number, number]
export type PdfObject = {
  index: number
  type: number
  bounds: PdfBounds
  text?: string
  font?: string
  size?: number
  color?: string
  alpha?: number
}
export type Inspection = {
  objects: PdfObject[]
  total: number
  imageOnly: boolean
}
type Engine = WrappedPdfiumModule

export async function createInspectionEngine(wasmBinary: ArrayBuffer): Promise<Engine> {
  const engine = await init({ wasmBinary })
  engine.PDFiumExt_Init()
  return engine
}

function withMemory<T>(engine: Engine, length: number, use: (ptr: number) => T): T {
  const ptr = engine.pdfium.wasmExports.malloc(length)
  if (!ptr) throw new Error('No hay memoria suficiente para inspeccionar el PDF.')
  try {
    return use(ptr)
  } finally {
    engine.pdfium.wasmExports.free(ptr)
  }
}

export function inspectPage(engine: Engine, bytes: Uint8Array, pageIndex: number): Inspection {
  if (!bytes.byteLength || !Number.isInteger(pageIndex) || pageIndex < 0) {
    throw new Error('La página no es válida.')
  }
  return withMemory(engine, bytes.byteLength, data => {
    const memory = engine.pdfium as unknown as { HEAPU8?: Uint8Array }
    if (memory.HEAPU8) memory.HEAPU8.set(bytes, data)
    else for (let i = 0; i < bytes.length; i++) engine.pdfium.setValue(data + i, bytes[i], 'i8')
    const doc = engine.FPDF_LoadMemDocument(data, bytes.length, '')
    if (!doc) throw new Error('PDFium no pudo abrir el PDF.')
    try {
      const page = engine.FPDF_LoadPage(doc, pageIndex)
      if (!page) throw new Error('PDFium no pudo abrir la página.')
      try {
        const textPage = engine.FPDFText_LoadPage(page)
        try {
          const total = engine.FPDFPage_CountObjects(page)
          if (total < 0) throw new Error('No se pudo enumerar el contenido de la página.')
          const objects: PdfObject[] = []
          let imageOnly = total > 0
          for (let index = 0; index < total; index++) {
            const handle = engine.FPDFPage_GetObject(page, index)
            if (!handle) { imageOnly = false; continue }
            const type = engine.FPDFPageObj_GetType(handle)
            if (type !== 3) imageOnly = false
            const obj = readObject(engine, handle, index, type, textPage)
            if (obj) objects.push(obj)
          }
          return { objects, total, imageOnly }
        } finally {
          if (textPage) engine.FPDFText_ClosePage(textPage)
        }
      } finally { engine.FPDF_ClosePage(page) }
    } finally { engine.FPDF_CloseDocument(doc) }
  })
}

function readObject(engine: Engine, handle: number, index: number, type: number, textPage: number): PdfObject | null {
  const m = engine.pdfium
  return withMemory(engine, 16, p => {
    if (!engine.FPDFPageObj_GetBounds(handle, p, p + 4, p + 8, p + 12)) return null
    const bounds: PdfBounds = [
      m.getValue(p, 'float'), m.getValue(p + 4, 'float'),
      m.getValue(p + 8, 'float'), m.getValue(p + 12, 'float'),
    ]
    if (!bounds.every(Number.isFinite)) return null
    const item: PdfObject = { index, type, bounds }
    if (type === 1) {
      if (textPage) {
        const length = engine.FPDFTextObj_GetText(handle, textPage, 0, 0)
        if (length >= 2 && length <= 2_000_000) {
          item.text = withMemory(engine, length, q => {
            if (!engine.FPDFTextObj_GetText(handle, textPage, q, length)) return ''
            return m.UTF16ToString(q, length)
          })
        }
      }
      const font = engine.FPDFTextObj_GetFont(handle)
      if (font) {
        const length = engine.FPDFFont_GetBaseFontName(font, 0, 0)
        if (length > 0 && length <= 4096) {
          item.font = withMemory(engine, length, q => {
            if (!engine.FPDFFont_GetBaseFontName(font, q, length)) return ''
            return m.UTF8ToString(q, length)
          })
        }
      }
      if (engine.FPDFTextObj_GetFontSize(handle, p)) item.size = m.getValue(p, 'float')
    }
    if ((type === 1 || type === 2) && engine.FPDFPageObj_GetFillColor(handle, p, p + 4, p + 8, p + 12)) {
      item.color = '#' + [0, 4, 8].map(n => (m.getValue(p+n, 'i32') & 255).toString(16).padStart(2, '0')).join('')
      item.alpha = m.getValue(p+12, 'i32') & 255
    }
    return item
  })
}
