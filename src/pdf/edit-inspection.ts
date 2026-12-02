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
  embedded?: boolean
  stroke?: string
  strokeAlpha?: number
  strokeWidth?: number
  filled?: boolean
  stroked?: boolean
  pixels?: [number, number]
}
export type Inspection = {
  objects: PdfObject[]
  total: number
  imageOnly: boolean
  protected: boolean
}
export type Engine = WrappedPdfiumModule

export async function createInspectionEngine(wasmBinary: ArrayBuffer): Promise<Engine> {
  const engine = await init({ wasmBinary })
  engine.PDFiumExt_Init()
  return engine
}

export function withMemory<T>(engine: Engine, length: number, use: (ptr: number) => T): T {
  const ptr = engine.pdfium.wasmExports.malloc(length)
  if (!ptr) throw new Error('No hay memoria suficiente para inspeccionar el PDF.')
  try {
    return use(ptr)
  } finally {
    engine.pdfium.wasmExports.free(ptr)
  }
}

export function writeBytes(engine: Engine, ptr: number, bytes: Uint8Array) {
  const memory = engine.pdfium as unknown as { HEAPU8?: Uint8Array }
  if (memory.HEAPU8) memory.HEAPU8.set(bytes, ptr)
  else for (let i = 0; i < bytes.length; i++) engine.pdfium.setValue(ptr + i, bytes[i], 'i8')
}

export function readBytes(engine: Engine, ptr: number, length: number): Uint8Array {
  const memory = engine.pdfium as unknown as { HEAPU8?: Uint8Array }
  if (memory.HEAPU8) return new Uint8Array(memory.HEAPU8.subarray(ptr, ptr + length))
  return Uint8Array.from({length}, (_,i) => engine.pdfium.getValue(ptr+i,'i8') & 255)
}

export function withDocumentPage<T>(engine: Engine, bytes: Uint8Array, pageIndex: number, use: (doc: number, page: number) => T): T {
  if (!bytes.byteLength || !Number.isInteger(pageIndex) || pageIndex < 0) throw new Error('La página no es válida.')
  return withMemory(engine, bytes.byteLength, data => {
    // Never expose the input buffer to the native engine.
    writeBytes(engine,data,bytes)
    const doc=engine.FPDF_LoadMemDocument(data,bytes.length,'')
    if (!doc) throw new Error('PDFium no pudo abrir el PDF.')
    try {
      if (pageIndex >= engine.FPDF_GetPageCount(doc)) throw new Error('La página no existe.')
      const page=engine.FPDF_LoadPage(doc,pageIndex)
      if (!page) throw new Error('PDFium no pudo abrir la página.')
      try { return use(doc,page) } finally { engine.FPDF_ClosePage(page) }
    } finally { engine.FPDF_CloseDocument(doc) }
  })
}

export function inspectLoadedPage(engine: Engine, doc: number, page: number): Inspection {
  const textPage=engine.FPDFText_LoadPage(page)
  try {
    const total=engine.FPDFPage_CountObjects(page)
    if (total<0) throw new Error('No se pudo enumerar el contenido de la página.')
    const objects: PdfObject[]=[]
    let imageOnly=total>0
    for(let index=0; index<total; index++) {
      const handle=engine.FPDFPage_GetObject(page,index)
      if(!handle) { imageOnly=false; continue }
      const type=engine.FPDFPageObj_GetType(handle)
      if(type!==3) imageOnly=false
      const obj=readObject(engine,handle,index,type,textPage)
      if(obj) objects.push(obj)
    }
    return {objects,total,imageOnly,protected:engine.FPDF_GetSecurityHandlerRevision(doc)>=0}
  } finally { if(textPage) engine.FPDFText_ClosePage(textPage) }
}

export function inspectPage(engine: Engine,bytes: Uint8Array,pageIndex: number): Inspection {
  return withDocumentPage(engine,bytes,pageIndex,(doc,page)=>inspectLoadedPage(engine,doc,page))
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
        item.embedded = engine.FPDFFont_GetIsEmbedded(font) === 1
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
    if (type === 2) {
      if (engine.FPDFPath_GetDrawMode(handle,p,p+4)) {
        item.filled = m.getValue(p,'i32') !== 0
        item.stroked = m.getValue(p+4,'i32') !== 0
      }
      if (engine.FPDFPageObj_GetStrokeColor(handle,p,p+4,p+8,p+12)) {
        item.stroke = '#' + [0,4,8].map(n => (m.getValue(p+n,'i32') & 255).toString(16).padStart(2,'0')).join('')
        item.strokeAlpha = m.getValue(p+12,'i32') & 255
      }
      if(engine.FPDFPageObj_GetStrokeWidth(handle,p)) item.strokeWidth=m.getValue(p,'float')
    }
    if(type===3 && engine.FPDFImageObj_GetImagePixelSize(handle,p,p+4)) {
      item.pixels=[m.getValue(p,'i32'),m.getValue(p+4,'i32')]
    }
    return item
  })
}
