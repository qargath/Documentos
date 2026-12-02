import { init, type WrappedPdfiumModule } from '@embedpdf/pdfium'
import { analyzeFont, type FontInfo } from './font-engine.ts'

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
  fontInfo?: FontInfo
  stroke?: string
  strokeAlpha?: number
  strokeWidth?: number
  filled?: boolean
  stroked?: boolean
  pixels?: [number, number]
  matrix?: [number,number,number,number,number,number]
  glyphs?: {char:string; bounds:PdfBounds; origin:[number,number]}[]
  renderMode?: number
}
export type Inspection = {
  objects: PdfObject[]
  total: number
  imageOnly: boolean
  protected: boolean
}
export type Engine = WrappedPdfiumModule

export async function createInspectionEngine(wasmBinary: ArrayBuffer): Promise<Engine> {
  // Emscripten exposes thisProgram as the virtual POSIX environment entry "_".
  // Its ASCII-only environment encoder aborts on Unicode Node script paths.
  // This engine operates on memory buffers, so it needs no real executable path.
  const options = { wasmBinary, thisProgram: './documentos-pdfium' }
  const engine = await init(options)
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

// Extract only the actual embedded program. Never treat a system substitute as
// the document's font. No disk cache, installation, or standalone export.
export function readEmbeddedFont(engine:Engine,font:number):Uint8Array|undefined {
  if(!font||engine.FPDFFont_GetIsEmbedded(font)!==1)return undefined
  return withMemory(engine,4,p=>{
    engine.pdfium.setValue(p,0,'i32')
    if(!engine.FPDFFont_GetFontData(font,0,0,p))return undefined
    const size=engine.pdfium.getValue(p,'i32')>>>0
    if(!size||size>16*1024*1024)return undefined
    return withMemory(engine,size,q=>{
      if(!engine.FPDFFont_GetFontData(font,q,size,p)||(engine.pdfium.getValue(p,'i32')>>>0)!==size)return undefined
      return readBytes(engine,q,size)
    })
  })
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
    const fonts=new Map<number,FontInfo|undefined>()
    let imageOnly=total>0
    for(let index=0; index<total; index++) {
      const handle=engine.FPDFPage_GetObject(page,index)
      if(!handle) { imageOnly=false; continue }
      const type=engine.FPDFPageObj_GetType(handle)
      if(type!==3) imageOnly=false
      const obj=readObject(engine,handle,index,type,textPage)
      if(obj?.type===1&&obj.embedded) {
        const font=engine.FPDFTextObj_GetFont(handle)
        if(!fonts.has(font)) {
          let info:FontInfo|undefined
          try {const data=readEmbeddedFont(engine,font);if(data)info=analyzeFont(data).info}catch{/* unsupported program */}
          fonts.set(font,info)
        }
        obj.fontInfo=fonts.get(font)
      }
      if(obj) objects.push(obj)
    }
    // Gather the true character geometry once, associating it by native object handle.
    if (textPage) {
      const byHandle=new Map<number,PdfObject>()
      for(const item of objects) if(item.type===1&&item.text) {
        const handle=engine.FPDFPage_GetObject(page,item.index)
        if(handle) {item.glyphs=[];byHandle.set(handle,item)}
      }
      if(byHandle.size) withMemory(engine,48,p=>{
        const count=engine.FPDFText_CountChars(textPage),m=engine.pdfium
        for(let i=0;i<count;i++) {
          const item=byHandle.get(engine.FPDFText_GetTextObject(textPage,i))
          if(!item||!item.glyphs)continue
          const code=engine.FPDFText_GetUnicode(textPage,i)
          if(!Number.isInteger(code)||code<=0||code>0x10ffff)continue
          if(!engine.FPDFText_GetCharBox(textPage,i,p,p+8,p+16,p+24) ||
             !engine.FPDFText_GetCharOrigin(textPage,i,p+32,p+40))continue
          const bounds:PdfBounds=[m.getValue(p,'double'),m.getValue(p+16,'double'),m.getValue(p+8,'double'),m.getValue(p+24,'double')]
          const origin:[number,number]=[m.getValue(p+32,'double'),m.getValue(p+40,'double')]
          if([...bounds,...origin].every(Number.isFinite))item.glyphs.push({char:String.fromCodePoint(code),bounds,origin})
        }
      })
    }
    return {objects,total,imageOnly,protected:engine.FPDF_GetSecurityHandlerRevision(doc)>=0}
  } finally { if(textPage) engine.FPDFText_ClosePage(textPage) }
}

export function inspectPage(engine: Engine,bytes: Uint8Array,pageIndex: number): Inspection {
  return withDocumentPage(engine,bytes,pageIndex,(doc,page)=>inspectLoadedPage(engine,doc,page))
}

// Page-wide extraction reconstructs reading order and can append synthetic
// spaces or suppress overlapping duplicate characters. Validate a native
// object's own text in a fresh disposable document, with no other objects.
// Never mutate the document being edited or the bytes being validated.
export function readIsolatedText(engine:Engine,bytes:Uint8Array,pageIndex:number,index:number):string {
  return withDocumentPage(engine,bytes,pageIndex,(_doc,page)=>{
    const total=engine.FPDFPage_CountObjects(page)
    const target=engine.FPDFPage_GetObject(page,index)
    if(!target||engine.FPDFPageObj_GetType(target)!==1)throw new Error('No se encontró el objeto de texto para verificar.')
    for(let i=total-1;i>=0;i--) {
      if(i===index)continue
      const other=engine.FPDFPage_GetObject(page,i)
      if(!other||!engine.FPDFPage_RemoveObject(page,other))throw new Error('No se pudo aislar el objeto de texto.')
      engine.FPDFPageObj_Destroy(other)
    }
    if(engine.FPDFPage_CountObjects(page)!==1)throw new Error('No se pudo aislar el texto.')
    const textPage=engine.FPDFText_LoadPage(page)
    if(!textPage)throw new Error('No se pudo leer el texto aislado.')
    try {
      const length=engine.FPDFTextObj_GetText(target,textPage,0,0)
      if(length<2||length>2_000_000)throw new Error('No se pudo verificar la longitud del texto aislado.')
      return withMemory(engine,length,p=>{
        if(engine.FPDFTextObj_GetText(target,textPage,p,length)!==length)throw new Error('No se pudo verificar el texto aislado.')
        return engine.pdfium.UTF16ToString(p,length)
      })
    } finally {engine.FPDFText_ClosePage(textPage)}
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
      item.renderMode=engine.FPDFTextObj_GetTextRenderMode(handle)
      item.matrix=withMemory(engine,24,q=>engine.FPDFPageObj_GetMatrix(handle,q)?[0,4,8,12,16,20].map(n=>m.getValue(q+n,'float')) as PdfObject['matrix']:undefined)
    }
    if ((type === 1 || type === 2) && engine.FPDFPageObj_GetFillColor(handle, p, p + 4, p + 8, p + 12)) {
      item.color = '#' + [0, 4, 8].map(n => (m.getValue(p+n, 'i32') & 255).toString(16).padStart(2, '0')).join('')
      item.alpha = m.getValue(p+12, 'i32') & 255
    }
    if (type === 1 || type === 2) {
      if (type===1) { item.filled=[0,2,4,6].includes(item.renderMode??-1); item.stroked=[1,2,5,6].includes(item.renderMode??-1) }
      if (type===2 && engine.FPDFPath_GetDrawMode(handle,p,p+4)) {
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
