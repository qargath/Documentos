import { analyzeFont, permitsFontEditing, buildTextEncoding } from './font-engine.ts'
import { describeParagraph, layoutParagraph, styleWords, type ParagraphEdit, type ParagraphRegion } from './paragraph.ts'
import { missingFontCharacters } from './edit-fonts.ts'
import { inspectLoadedPage, inspectPage, readIsolatedText, readBytes, readEmbeddedFont, withDocumentPage, withMemory, writeBytes, type Engine, type PdfObject } from './edit-inspection.ts'

export type EditAction =
  | { kind:'text'; index:number; text:string }
  | { kind:'transform'; index:number; dx:number; dy:number; sx:number; sy:number; angle:number }
  | { kind:'duplicate'; index:number; dx:number; dy:number }
  | { kind:'fill'; index:number; color:string }
  | { kind:'fontSize'; index:number; size:number }
  | { kind:'stroke'; index:number; color:string; width:number }
  | { kind:'image'; index:number; width:number; height:number; rgba:Uint8Array }
  | { kind:'delete'; index:number }

export type SelectionEdit = {kind:'selection';indices:number[];dx:number;dy:number;duplicate:boolean}
export type DeleteSelectionEdit = {kind:'deleteSelection';indices:number[]}
export type EditRequest = EditAction | SelectionEdit | DeleteSelectionEdit | ParagraphEdit

function ensure(ok:unknown,message:string): asserts ok {
  if(!ok) throw new Error(message)
}
function rgb(hex:string): [number,number,number] {
  ensure(/^#[0-9a-f]{6}$/i.test(hex),'Color no válido.')
  return [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)) as [number,number,number]
}

function saveDocument(e:Engine,doc:number):Uint8Array {
  const writer=e.PDFiumExt_OpenFileWriter()
  ensure(writer,'No se pudo crear el archivo de salida.')
  try {
    ensure(e.PDFiumExt_SaveAsCopy(doc,writer),'PDFium no pudo guardar la copia.')
    const size=e.PDFiumExt_GetFileWriterSize(writer)
    ensure(size>0,'La copia está vacía.')
    return withMemory(e,size,p=>{
      ensure(e.PDFiumExt_GetFileWriterData(writer,p,size)===size,'La copia está incompleta.')
      return readBytes(e,p,size)
    })
  } finally {e.PDFiumExt_CloseFileWriter(writer)}
}

function replaceImage(e:Engine,page:number,obj:number,action:Extract<EditAction,{kind:'image'}>) {
  const {width,height,rgba}=action
  ensure(Number.isInteger(width)&&Number.isInteger(height)&&width>0&&height>0&&width*height<=20_000_000&&rgba.byteLength===width*height*4,'Imagen inválida o demasiado grande (máximo 20 megapíxeles).')
  const bmp=e.FPDFBitmap_Create(width,height,1)
  ensure(bmp,'No se pudo reservar la imagen.')
  try {
    const ptr=e.FPDFBitmap_GetBuffer(bmp), stride=e.FPDFBitmap_GetStride(bmp)
    ensure(ptr&&stride>=width*4,'No se pudo acceder a la imagen.')
    const row=new Uint8Array(stride)
    for(let y=0;y<height;y++) {
      for(let x=0;x<width;x++) {
        const i=(y*width+x)*4,j=x*4
        row[j]=rgba[i+2];row[j+1]=rgba[i+1];row[j+2]=rgba[i];row[j+3]=rgba[i+3]
      }
      writeBytes(e,ptr+y*stride,row)
    }
    withMemory(e,4,p=>{
      e.pdfium.setValue(p,page,'i32')
      ensure(e.FPDFImageObj_SetBitmap(p,1,obj,bmp),'No se pudo reemplazar la imagen.')
    })
  } finally {e.FPDFBitmap_Destroy(bmp)}
}

// Import a temporary page into the SAME destination document. Transfer ownership
// of its selected native object, not its bitmap or a reconstructed text run.
// Resources imported with the page remain in the destination document. Generate
// the destination content before deleting the temporary page.
function duplicateNative(e:Engine,bytes:Uint8Array,doc:number,page:number,pageIndex:number,items:PdfObject[],dx:number,dy:number) {
  ensure([dx,dy].every(Number.isFinite)&&Math.abs(dx)<=100000&&Math.abs(dy)<=100000,'Desplazamiento fuera de rango.')
  const tempIndex=e.FPDF_GetPageCount(doc)
  withDocumentPage(e,bytes,pageIndex,(sourceDoc,_sourcePage)=>{
    withMemory(e,4,p=>{
      e.pdfium.setValue(p,pageIndex,'i32')
      ensure(e.FPDF_ImportPagesByIndex(doc,sourceDoc,p,1,tempIndex),'No se pudo copiar la página temporal.')
    })
    const temp=e.FPDF_LoadPage(doc,tempIndex)
    ensure(temp,'No se pudo abrir la página temporal.')
    const detached=new Map<number,number>()
    try {
      for(const item of [...items].sort((a,b)=>b.index-a.index)) {
        const clone=e.FPDFPage_GetObject(temp,item.index)
        ensure(clone&&e.FPDFPageObj_GetType(clone)===item.type,'No se pudo identificar la copia del objeto.')
        ensure(e.FPDFPage_RemoveObject(temp,clone),'No se pudo separar la copia.')
        detached.set(item.index,clone)
      }
      // Preserve relative stacking order.
      for(const item of [...items].sort((a,b)=>a.index-b.index)) {
        const clone=detached.get(item.index)!
        withMemory(e,24,p=>{
          ;[1,0,0,1,dx,dy].forEach((v,i)=>e.pdfium.setValue(p+i*4,v,'float'))
          ensure(e.FPDFPageObj_TransformF(clone,p),'No se pudo desplazar la copia.')
        })
        e.FPDFPage_InsertObject(page,clone)
        detached.delete(item.index)
      }
      ensure(e.FPDFPage_GenerateContent(page),'No se pudo regenerar la página con las copias.')
    } finally {
      for(const clone of detached.values())e.FPDFPageObj_Destroy(clone)
      e.FPDF_ClosePage(temp)
    }
    e.FPDFPage_Delete(doc,tempIndex)
    ensure(e.FPDF_GetPageCount(doc)===tempIndex,'No se pudo retirar la página temporal.')
  })
}

function verifyDuplicate(source:PdfObject,copy:PdfObject|undefined,dx:number,dy:number) {
  ensure(copy&&copy.type===source.type,'No se pudo verificar el tipo de la copia.')
  ensure(copy.bounds.every((v,i)=>Math.abs(v-source.bounds[i]-(i%2===0?dx:dy))<0.1),'No se pudo verificar la posición de la copia.')
  for(const key of ['font','embedded','size','color','alpha','stroke','strokeAlpha','strokeWidth','filled','stroked','renderMode'] as const) {
    const a=source[key],b=copy[key]
    ensure(typeof a==='number'&&typeof b==='number'?Math.abs(a-b)<0.01:a===b,'No se pudo verificar una propiedad de la copia: '+key+'.')
  }
  if(source.pixels)ensure(copy.pixels?.[0]===source.pixels[0]&&copy.pixels?.[1]===source.pixels[1],'No se pudo verificar la imagen duplicada.')
}

type TextEdit=Extract<EditAction,{kind:'text'}>
export type TextEditResult={bytes:Uint8Array;strategy:'native'|'reencoded'|'substitute';font?:string}
type ReplacementStrategy='reencoded'|'substitute'

function standardReplacementFont(e:Engine,font:number,item:PdfObject):string {
  const flags=e.FPDFFont_GetFlags(font)
  const weight=e.FPDFFont_GetWeight(font)
  const name=[item.font,item.fontInfo?.family,item.fontInfo?.postscriptName].filter(Boolean).join(' ')
  const mono=(flags>=0&&!!(flags&1))||/courier|mono|consolas/i.test(name)
  const serif=!mono&&((flags>=0&&!!(flags&2))||/times|georgia|garamond|serif|cambria/i.test(name))
  const bold=weight>=600||(flags>=0&&!!(flags&262144))||/bold|heavy|black|demi/i.test(name)
  const italic=(flags>=0&&!!(flags&64))||/italic|oblique/i.test(name)
  if(serif)return bold?(italic?'Times-BoldItalic':'Times-Bold'):(italic?'Times-Italic':'Times-Roman')
  const family=mono?'Courier':'Helvetica'
  return family+(bold?(italic?'-BoldOblique':'-Bold'):(italic?'-Oblique':''))
}

// Start every fallback from the untouched working bytes. Replace the native
// object at the same stacking index; never paint over or retain the old text.
export function replaceTextObject(e:Engine,bytes:Uint8Array,pageIndex:number,action:TextEdit,strategy:ReplacementStrategy):TextEditResult {
  let original:ReturnType<typeof inspectLoadedPage>|undefined
  let pageCount=0
  let selectedFont:string|undefined
  const output=withDocumentPage(e,bytes,pageIndex,(doc,page)=>{
    const info=inspectLoadedPage(e,doc,page)
    original=info;pageCount=e.FPDF_GetPageCount(doc)
    ensure(!info.protected&&!info.imageOnly,'Esta página no admite edición.')
    const item=info.objects.find(o=>o.index===action.index)
    ensure(item?.type===1&&item.matrix&&item.size&&Number.isFinite(item.size)&&item.size>0,'No se pudo identificar la geometría del texto.')
    ensure(action.text.trim()&&action.text.length<=10000&&!/[\r\n\u0000]/.test(action.text),'Introduce texto válido de una sola línea.')
    ensure(!item.embedded||permitsFontEditing(item.fontInfo),'La fuente incrustada no autoriza la edición.')
    // Text rendering modes 4–7 change the clip of subsequent objects. Do not
    // reconstruct them without the original graphics state.
    ensure(item.renderMode!==undefined&&item.renderMode>=0&&item.renderMode<=3,'El texto utiliza un recorte gráfico especial.')
    const old=e.FPDFPage_GetObject(page,action.index)
    ensure(old,'El objeto ya no existe.')
    const clip=e.FPDFPageObj_GetClipPath(old)
    ensure(!clip||e.FPDFClipPath_CountPaths(clip)<=0,'El texto tiene un recorte gráfico que no se puede reproducir.')
    const sourceFont=e.FPDFTextObj_GetFont(old)
    ensure(sourceFont,'No se identificó la fuente original.')
    let font=0
    let codes:number[]|undefined
    if(strategy==='reencoded'){
      const data=readEmbeddedFont(e,sourceFont)
      const encoding=data&&buildTextEncoding(data,action.text)
      ensure(data&&encoding,'La fuente original no contiene todos los glifos Unicode necesarios.')
      codes=encoding.codes
      font=withMemory(e,data.length,p=>{
        writeBytes(e,p,data)
        return withMemory(e,encoding.cidToGid.length,q=>{
          writeBytes(e,q,encoding.cidToGid)
          return e.FPDFText_LoadCidType2Font(doc,p,data.length,encoding.cmap,q,encoding.cidToGid.length)
        })
      })
      selectedFont=item.fontInfo?.family??item.font
    }else{
      selectedFont=standardReplacementFont(e,sourceFont,item)
      font=e.FPDFText_LoadStandardFont(doc,selectedFont)
    }
    ensure(font,'No se pudo cargar una fuente editable.')
    let replacement=0
    let inserted=false
    try{
      replacement=e.FPDFPageObj_CreateTextObj(doc,font,item.size)
      ensure(replacement,'No se pudo crear el objeto de texto.')
      if(codes){
        const values=codes
        withMemory(e,values.length*4,p=>{
          values.forEach((code,i)=>e.pdfium.setValue(p+i*4,code,'i32'))
          ensure(e.FPDFText_SetCharcodes(replacement,p,values.length),'No se pudo codificar el texto reconstruido.')
        })
      }else withMemory(e,(action.text.length+1)*2,p=>{
        e.pdfium.stringToUTF16(action.text,p,(action.text.length+1)*2)
        ensure(e.FPDFText_SetText(replacement,p),'No se pudo codificar el texto con la fuente alternativa.')
      })
      const matrix=item.matrix
      withMemory(e,24,p=>{
        matrix.forEach((v,i)=>e.pdfium.setValue(p+i*4,v,'float'))
        ensure(e.FPDFPageObj_SetMatrix(replacement,p),'No se pudo conservar la posición del texto.')
      })
      ensure(e.FPDFTextObj_SetTextRenderMode(replacement,item.renderMode),'No se pudo conservar el modo de texto.')
      if(item.color){
        const [r,g,b]=rgb(item.color)
        ensure(e.FPDFPageObj_SetFillColor(replacement,r,g,b,item.alpha??255),'No se pudo conservar el relleno.')
      }
      if(item.stroke){
        const [r,g,b]=rgb(item.stroke)
        ensure(e.FPDFPageObj_SetStrokeColor(replacement,r,g,b,item.strokeAlpha??255),'No se pudo conservar el contorno.')
      }
      if(item.strokeWidth!==undefined)ensure(e.FPDFPageObj_SetStrokeWidth(replacement,item.strokeWidth),'No se pudo conservar el grosor.')
      if(item.stroked){
        const cap=e.FPDFPageObj_GetLineCap(old),join=e.FPDFPageObj_GetLineJoin(old)
        if(cap>=0)ensure(e.FPDFPageObj_SetLineCap(replacement,cap),'No se pudo conservar el extremo del contorno.')
        if(join>=0)ensure(e.FPDFPageObj_SetLineJoin(replacement,join),'No se pudo conservar la unión del contorno.')
      }
      ensure(e.FPDFPage_RemoveObject(page,old),'No se pudo retirar el texto anterior.')
      e.FPDFPageObj_Destroy(old)
      ensure(e.FPDFPage_InsertObjectAtIndex(page,replacement,action.index),'No se pudo insertar el texto en su posición original.')
      inserted=true
      ensure(e.FPDFPage_GenerateContent(page),'No se pudo regenerar la página.')
      return saveDocument(e,doc)
    }finally{
      if(replacement&&!inserted)e.FPDFPageObj_Destroy(replacement)
      e.FPDFFont_Close(font)
    }
  })
  ensure(original,'No se pudo verificar el documento original.')
  const before=original,after=inspectPage(e,output,pageIndex)
  ensure(after.total===before.total,'La sustitución alteró la cantidad de objetos.')
  withDocumentPage(e,output,pageIndex,(doc,_page)=>ensure(e.FPDF_GetPageCount(doc)===pageCount,'La sustitución alteró la cantidad de páginas.'))
  const newObject=after.objects.find(o=>o.index===action.index)
  const oldObject=before.objects.find(o=>o.index===action.index)!
  ensure(newObject?.type===1&&newObject.matrix&&oldObject.matrix,'No se pudo verificar el nuevo texto.')
  ensure(newObject.matrix.every((v,i)=>Math.abs(v-oldObject.matrix![i])<.1),'La sustitución alteró la matriz del texto.')
  ensure(Math.abs((newObject.size??0)-(oldObject.size??0))<.01,'La sustitución alteró el tamaño de letra.')
  ensure(readIsolatedText(e,output,pageIndex,action.index)===action.text,'La fuente nueva no pudo representar el texto completo.')
  if(strategy==='reencoded')ensure(newObject.embedded,'No se pudo conservar la fuente incrustada.')
  for(const key of ['color','alpha','stroke','strokeAlpha','strokeWidth','renderMode'] as const){
    const expected=oldObject[key],actual=newObject[key]
    if(expected===undefined)continue
    ensure(typeof expected==='number'&&typeof actual==='number'?Math.abs(expected-actual)<.01:expected===actual,'La sustitución alteró una propiedad visual: '+key+'.')
  }
  for(const item of before.objects){
    if(item.index===action.index)continue
    const retained=after.objects.find(o=>o.index===item.index)
    verifyDuplicate(item,retained,0,0)
    if(item.type===1&&item.text!==retained?.text)ensure(readIsolatedText(e,bytes,pageIndex,item.index)===readIsolatedText(e,output,pageIndex,item.index),'La sustitución afectó otro texto.')
  }
  return {bytes:output,strategy,font:selectedFont}
}

export function editTextWithFallback(e:Engine,bytes:Uint8Array,pageIndex:number,action:TextEdit):TextEditResult {
  // Validate eligibility before attempting fallbacks, so a protected page or
  // forbidden font cannot be unlocked by the replacement route.
  const info=inspectPage(e,bytes,pageIndex)
  const item=info.objects.find(o=>o.index===action.index)
  ensure(!info.protected&&!info.imageOnly&&item?.type===1,'Esta página u objeto no admite edición.')
  ensure(!item.embedded||permitsFontEditing(item.fontInfo),'La fuente incrustada no autoriza la edición.')
  ensure(action.text.trim()&&action.text.length<=10000&&!/[\r\n\u0000]/.test(action.text),'Introduce texto válido de una sola línea.')
  try{return {bytes:editObjectNative(e,bytes,pageIndex,action),strategy:'native'}}
  catch{/* Retry from the original working bytes, not the failed output. */}
  if(item.embedded)try{return replaceTextObject(e,bytes,pageIndex,action,'reencoded')}
  catch{/* The original subset may lack the requested glyphs. */}
  try{return replaceTextObject(e,bytes,pageIndex,action,'substitute')}
  catch(error){throw new Error('No se pudo reconstruir este texto como objeto editable: '+(error instanceof Error?error.message:String(error))+' El borrador sigue disponible.')}
}

type ParagraphFont={handle:number;source:PdfObject;codes?:Map<string,number>}
type ParagraphResult={bytes:Uint8Array;substitutions:string[];region:Omit<ParagraphRegion,'id'>}
function paragraphAttempt(e:Engine,bytes:Uint8Array,pageIndex:number,action:ParagraphEdit,forceStandard:boolean):ParagraphResult{
  const ids=new Set(action.indices)
  let before:ReturnType<typeof inspectLoadedPage>|undefined
  let expected:{text:string;x:number;y:number}[]=[]
  let pageCount=0
  let region:Omit<ParagraphRegion,'id'>|undefined
  const substitutions=new Set<string>()
  const output=withDocumentPage(e,bytes,pageIndex,(doc,page)=>{
    const info=inspectLoadedPage(e,doc,page)
    before=info;pageCount=e.FPDF_GetPageCount(doc)
    ensure(!info.protected&&!info.imageOnly,'Esta página no admite edición.')
    const block=describeParagraph(info.objects,action.indices,action.region)
    ensure(block,'Selecciona únicamente objetos de texto horizontal del mismo bloque.')
    ensure(action.text.trim()&&action.text.length<=20000&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(action.text),'Introduce texto válido.')
    ensure(Number.isFinite(action.width)&&action.width>=block.size&&action.width<=14400&&Number.isFinite(action.leading)&&action.leading>=block.size*.6&&action.leading<=500,'Ancho o interlineado no válido.')
    const words=styleWords(block.words,action.text,block.dominant)
    ensure(words.length>0&&words.length<=3000,'El párrafo admite hasta 3000 palabras.')
    // Resolve equivalent source styles before loading font programs.
    const groups=new Map<string,{source:PdfObject;sourceFont:number;text:Set<string>;indices:number[]}>()
    const styleKeys=new Map<number,string>()
    for(const index of block.indices){
      const o=info.objects.find(item=>item.index===index)!
      const handle=e.FPDFPage_GetObject(page,index)
      const clip=e.FPDFPageObj_GetClipPath(handle)
      ensure(!clip||e.FPDFClipPath_CountPaths(clip)<=0,'El bloque contiene texto con recortes gráficos especiales.')
      const sourceFont=e.FPDFTextObj_GetFont(handle)
      ensure(sourceFont,'No se identificó una fuente del párrafo.')
      const k=JSON.stringify([sourceFont,o.size,o.matrix?.slice(0,4),o.color,o.alpha,o.stroke,o.strokeAlpha,o.strokeWidth,o.renderMode])
      let group=groups.get(k)
      if(!group){group={source:o,sourceFont,text:new Set([' ']),indices:[]};groups.set(k,group)}
      group.indices.push(index);styleKeys.set(index,k)
    }
    for(const word of words){const group=groups.get(styleKeys.get(word.style)!)!;for(const c of word.text)group.text.add(c)}
    const fonts=new Map<string,ParagraphFont>()
    const loaded:number[]=[]
    const handles:number[]=[]
    const attached=new Set<number>()
    try{
      for(const [key,group] of groups){
        if(!words.some(w=>styleKeys.get(w.style)===key))continue
        const {source,sourceFont}=group
        let font=0,codes:Map<string,number>|undefined
        if(!forceStandard&&source.embedded){
          const data=readEmbeddedFont(e,sourceFont)
          const chars=[...group.text].join('')
          const encoding=data&&buildTextEncoding(data,chars)
          if(data&&encoding){
            const enc=encoding
            font=withMemory(e,data.length,p=>{
              writeBytes(e,p,data)
              return withMemory(e,enc.cidToGid.length,q=>{
                writeBytes(e,q,enc.cidToGid)
                return e.FPDFText_LoadCidType2Font(doc,p,data.length,enc.cmap,q,enc.cidToGid.length)
              })
            })
            if(font)codes=new Map([...chars].map((c,i)=>[c,enc.codes[i]]))
          }
        }
        if(!font){
          const name=standardReplacementFont(e,sourceFont,source)
          font=e.FPDFText_LoadStandardFont(doc,name)
          if(source.embedded||source.font!==name)substitutions.add(name)
        }
        ensure(font,'No se pudo cargar una fuente del párrafo.')
        loaded.push(font)
        fonts.set(key,{handle:font,source,codes})
      }
      const widthCache=new Map<string,number>()
      function measure(text:string,key:string){
        const style=fonts.get(key)!
        let width=0
        for(const c of text){
          const cacheKey=key+'|'+c
          let w=widthCache.get(cacheKey)
          if(w===undefined){
            const cp=c.codePointAt(0)!
            w=withMemory(e,4,p=>{
              ensure(e.FPDFFont_GetGlyphWidth(style.handle,cp,style.source.size!,p),'No se pudo medir un carácter.')
              return e.pdfium.getValue(p,'float')*style.source.matrix![0]
            })
            ensure(Number.isFinite(w)&&w>=0,'No se pudo medir un carácter.')
            widthCache.set(cacheKey,w)
          }
          width+=w
        }
        return width
      }
      const measured=words.map(w=>{const key=styleKeys.get(w.style)!;return {...w,width:measure(w.text,key),space:measure(' ',key)}})
      const left=action.left??block.left
      ensure(Number.isFinite(left),'Límite del párrafo no válido.')
      const placed=layoutParagraph(measured,left,block.top,action.width,action.leading,action.alignment)
      // Combine contiguous words with the same style when the inter-word
      // spacing is natural. Justified lines retain exact positioned runs.
      const runs:{text:string;x:number;y:number;end:number;space:number;key:string}[]=[]
      for(const word of placed){
        const key=styleKeys.get(word.style)!,last=runs[runs.length-1]
        if(last&&last.key===key&&last.y===word.y&&Math.abs(last.end+last.space-word.x)<.01){last.text+=' '+word.text;last.end=word.x+word.width;last.space=word.space}
        else runs.push({text:word.text,x:word.x,y:word.y,end:word.x+word.width,space:word.space,key})
      }
      expected=runs.map(({text,x,y})=>({text,x,y}))
      const first=block.indices[0]
      region={indices:runs.map((_,i)=>first+i),words:runs.flatMap((run,i)=>run.text.split(/\s+/u).filter(Boolean).map(text=>({text,style:first+i}))),text:action.text,left,top:block.top,width:action.width,leading:action.leading,alignment:action.alignment}
      const boundsOf=(h:number)=>withMemory(e,16,p=>{
        ensure(e.FPDFPageObj_GetBounds(h,p,p+4,p+8,p+12),'No se pudo medir el bloque nuevo.')
        return [0,4,8,12].map(n=>e.pdfium.getValue(p+n,'float'))
      })
      const pageBounds=withMemory(e,16,p=>{
        if(e.FPDFPage_GetCropBox(page,p,p+4,p+8,p+12))return [0,4,8,12].map(n=>e.pdfium.getValue(p+n,'float'))
        if(e.FPDFPage_GetMediaBox(page,p,p+4,p+8,p+12))return [0,4,8,12].map(n=>e.pdfium.getValue(p+n,'float'))
        return [0,0,e.FPDF_GetPageWidthF(page),e.FPDF_GetPageHeightF(page)]
      })
      ensure(left>=pageBounds[0]-2&&left+action.width<=pageBounds[2]+2,'La caja del párrafo excede el área de la página.')
      for(const run of runs){
        const style=fonts.get(run.key)!,o=style.source
        const handle=e.FPDFPageObj_CreateTextObj(doc,style.handle,o.size!)
        ensure(handle,'No se pudo crear una línea de texto.')
        handles.push(handle)
        if(style.codes){
          const codes=[...run.text].map(c=>style.codes!.get(c)!)
          withMemory(e,codes.length*4,p=>{
            codes.forEach((code,i)=>e.pdfium.setValue(p+i*4,code,'i32'))
            ensure(e.FPDFText_SetCharcodes(handle,p,codes.length),'No se pudo codificar el texto.')
          })
        }else withMemory(e,(run.text.length+1)*2,p=>{
          e.pdfium.stringToUTF16(run.text,p,(run.text.length+1)*2)
          ensure(e.FPDFText_SetText(handle,p),'No se pudo codificar el texto.')
        })
        withMemory(e,24,p=>{
          const m=o.matrix!
          ;[m[0],0,0,m[3],run.x,run.y].forEach((v,i)=>e.pdfium.setValue(p+i*4,v,'float'))
          ensure(e.FPDFPageObj_SetMatrix(handle,p),'No se pudo colocar la línea.')
        })
        ensure(e.FPDFTextObj_SetTextRenderMode(handle,o.renderMode??0),'No se pudo reproducir el estilo.')
        if(o.color){const [r,g,b]=rgb(o.color);ensure(e.FPDFPageObj_SetFillColor(handle,r,g,b,o.alpha??255),'No se pudo reproducir el relleno.')}
        if(o.stroke){const [r,g,b]=rgb(o.stroke);ensure(e.FPDFPageObj_SetStrokeColor(handle,r,g,b,o.strokeAlpha??255),'No se pudo reproducir el contorno.')}
        if(o.strokeWidth!==undefined)ensure(e.FPDFPageObj_SetStrokeWidth(handle,o.strokeWidth),'No se pudo reproducir el grosor.')
        const b=boundsOf(handle)
        ensure(b.every(Number.isFinite)&&b[0]>=pageBounds[0]-1&&b[1]>=pageBounds[1]-1&&b[2]<=pageBounds[2]+1&&b[3]<=pageBounds[3]+1,'El párrafo excede el área de la página. Reduce su ancho o interlineado.')
        if(!action.allowOverlap){
          for(const other of info.objects){
            if(ids.has(other.index)||other.type!==1&&other.type!==3)continue
            const q=other.bounds
            if(Math.min(b[2],q[2])-Math.max(b[0],q[0])>1&&Math.min(b[3],q[3])-Math.max(b[1],q[1])>1)throw Error('El texto nuevo se superpone a otro objeto. Ajusta ancho/interlineado o permite la superposición.')
          }
        }
      }
      const index=block.indices[0]
      for(const oldIndex of block.indices.slice().reverse()){
        const old=e.FPDFPage_GetObject(page,oldIndex)
        ensure(old&&e.FPDFPage_RemoveObject(page,old),'No se pudo retirar el texto anterior.')
        e.FPDFPageObj_Destroy(old)
      }
      for(let i=0;i<handles.length;i++){
        const handle=handles[i]
        ensure(e.FPDFPage_InsertObjectAtIndex(page,handle,index+i),'No se pudo insertar el párrafo.')
        attached.add(handle)
      }
      ensure(e.FPDFPage_GenerateContent(page),'No se pudo regenerar la página.')
      return saveDocument(e,doc)
    }finally{
      for(const handle of handles)if(!attached.has(handle))e.FPDFPageObj_Destroy(handle)
      for(const font of loaded)e.FPDFFont_Close(font)
    }
  })
  ensure(before,'No se pudo verificar la página original.')
  const after=inspectPage(e,output,pageIndex)
  ensure(after.total===before.total-ids.size+expected.length,'La estructura del párrafo cambió inesperadamente.')
  withDocumentPage(e,output,pageIndex,(doc,_page)=>ensure(e.FPDF_GetPageCount(doc)===pageCount,'Cambió la cantidad de páginas.'))
  const first=Math.min(...ids)
  for(let i=0;i<expected.length;i++){
    const item=after.objects.find(o=>o.index===first+i),want=expected[i]
    ensure(item?.type===1&&item.matrix&&Math.abs(item.matrix[4]-want.x)<.1&&Math.abs(item.matrix[5]-want.y)<.1,'No se pudo verificar la posición de una línea.')
    // Verify each emitted text run independently of nearby words.
    ensure(item.text===want.text||readIsolatedText(e,output,pageIndex,first+i)===want.text,'La fuente no pudo representar una parte del párrafo.')
  }
  let removed=0
  const sorted=[...ids].sort((a,b)=>a-b)
  for(const item of before.objects){
    while(removed<sorted.length&&sorted[removed]<item.index)removed++
    if(ids.has(item.index))continue
    const index=item.index-removed+(item.index>first?expected.length:0)
    const retained=after.objects.find(o=>o.index===index)
    verifyDuplicate(item,retained,0,0)
    if(item.type===1&&item.text!==retained?.text)ensure(readIsolatedText(e,bytes,pageIndex,item.index)===readIsolatedText(e,output,pageIndex,index),'La edición afectó texto de otro bloque.')
  }
  ensure(region,'No se pudo conservar la caja del párrafo.')
  return {bytes:output,substitutions:[...substitutions],region}
}

export function editParagraph(e:Engine,bytes:Uint8Array,pageIndex:number,action:ParagraphEdit):ParagraphResult{
  try{return paragraphAttempt(e,bytes,pageIndex,action,false)}
  catch(error){
    // Geometry and selection failures must not trigger a font substitution.
    if(error instanceof Error&&/superpone|excede el área|Ancho o interlineado|supera el ancho|recortes|no admite edición|Selecciona únicamente/.test(error.message))throw error
    return paragraphAttempt(e,bytes,pageIndex,action,true)
  }
}

export function editObject(e:Engine,bytes:Uint8Array,pageIndex:number,action:EditAction):Uint8Array {
  return action.kind==='text'?editTextWithFallback(e,bytes,pageIndex,action).bytes:editObjectNative(e,bytes,pageIndex,action)
}

function editObjectNative(e:Engine,bytes:Uint8Array,pageIndex:number,action:EditAction):Uint8Array {
  let original:PdfObject|undefined
  let originalTotal=0
  let originalPages=0
  let originalObjects:PdfObject[]=[]
  const output=withDocumentPage(e,bytes,pageIndex,(doc,page)=>{
    const info=inspectLoadedPage(e,doc,page)
    ensure(!info.protected,'No se permite editar PDF protegidos.')
    ensure(!info.imageOnly,'Página de solo imágenes: no se edita sin OCR.')
    const item=info.objects.find(o=>o.index===action.index)
    ensure(item&&[1,2,3].includes(item.type),'Este objeto todavía no admite edición.')
    original=item;originalTotal=info.total;originalPages=e.FPDF_GetPageCount(doc)
    originalObjects=info.objects
    const obj=e.FPDFPage_GetObject(page,item.index)
    ensure(obj,'El objeto ya no existe.')
    if(item.type===1&&item.embedded&&action.kind!=='delete')ensure(permitsFontEditing(item.fontInfo),'La fuente incrustada no autoriza la edición o su permiso no es verificable. No se modificó la copia.')
    switch(action.kind) {
      case 'duplicate': {
        duplicateNative(e,bytes,doc,page,pageIndex,[item],action.dx,action.dy)
        // The destination content was generated before removing the temporary page.
        return saveDocument(e,doc)
      }
      case 'text': {
        ensure(item.type===1&&item.text&&action.text.trim()&&action.text.length<=10000&&!/[\r\n\u0000]/.test(action.text),'Introduce texto válido de una sola línea.')
        const font=e.FPDFTextObj_GetFont(obj)
        ensure(font,'No se identificó la fuente original.')
        // Search the actual font resource throughout the document, not just this fragment.
        // Unobserved glyphs are not assumed to exist: PDFium can map missing glyphs to fallback faces.
        if(e.FPDFFont_GetIsEmbedded(font)!==0) {
          const data=readEmbeddedFont(e,font)
          const analysis=data?analyzeFont(data):undefined
          ensure(analysis&&permitsFontEditing(analysis.info),'No se pudo verificar el permiso de edición de la fuente.')
          // Fontkit checks the entire cmap; observed characters also cover PDF-specific encodings.
          // The saved PDF must still round-trip exactly using the original font resource.
          const candidates=[...new Set([...action.text])].filter(c=>!analysis.hasGlyph(c)).join('')
          const missing=missingFontCharacters(e,doc,page,pageIndex,font,candidates)
          ensure(!missing.length,'No se pudieron verificar estos caracteres en la fuente incrustada: '+missing.slice(0,20).map(c=>JSON.stringify(c)).join(', ')+'. No se reemplazó la fuente.')
        }
        withMemory(e,(action.text.length+1)*2,p=>{
          e.pdfium.stringToUTF16(action.text,p,(action.text.length+1)*2)
          ensure(e.FPDFText_SetText(obj,p),'PDFium no pudo codificar el texto con la fuente original.')
        })
        break
      }
      case 'transform': {
        const {dx,dy,sx,sy,angle}=action
        ensure([dx,dy,sx,sy,angle].every(Number.isFinite)&&Math.abs(dx)<=100000&&Math.abs(dy)<=100000&&sx>0&&sx<=20&&sy>0&&sy<=20&&Math.abs(angle)<=3600,'Transformación fuera de rango.')
        const [l,b,r,t]=item.bounds,x=(l+r)/2,y=(b+t)/2
        const theta=angle*Math.PI/180,c=Math.cos(theta),s=Math.sin(theta)
        const a=c*sx,bb=s*sx,cc=-s*sy,d=c*sy
        // Apply the affine transform in page coordinates around the object's center.
        withMemory(e,24,p=>{
          ;[a,bb,cc,d,x-a*x-cc*y+dx,y-bb*x-d*y+dy].forEach((v,i)=>e.pdfium.setValue(p+i*4,v,'float'))
          ensure(e.FPDFPageObj_TransformF(obj,p),'No se pudo transformar el objeto.')
        })
        break
      }
      case 'fontSize': {
        ensure(item.type===1&&item.size&&item.matrix,'No se pudo obtener la matriz del texto.')
        const [a,b,c,d,x,y]=item.matrix
        const effective=item.size*Math.hypot(c,d)
        ensure(Number.isFinite(action.size)&&action.size>=1&&action.size<=500&&effective>0,'Tamaño tipográfico no válido.')
        const factor=action.size/effective
        withMemory(e,24,p=>{
          ;[a*factor,b*factor,c*factor,d*factor,x,y].forEach((v,i)=>e.pdfium.setValue(p+i*4,v,'float'))
          ensure(e.FPDFPageObj_SetMatrix(obj,p),'No se pudo cambiar el tamaño del texto.')
        })
        break
      }
      case 'fill': {
        ensure((item.type===1||item.type===2)&&item.color&&item.filled,'El objeto no tiene un relleno editable.')
        const [r,g,b]=rgb(action.color)
        ensure(e.FPDFPageObj_SetFillColor(obj,r,g,b,item.alpha??255),'No se pudo cambiar el relleno.')
        break
      }
      case 'stroke': {
        ensure((item.type===1||item.type===2)&&item.stroked&&item.stroke,'El trazado no tiene contorno editable.')
        ensure(Number.isFinite(action.width)&&action.width>=0&&action.width<=100,'Grosor de contorno no válido.')
        const [r,g,b]=rgb(action.color)
        ensure(e.FPDFPageObj_SetStrokeColor(obj,r,g,b,item.strokeAlpha??255)&&e.FPDFPageObj_SetStrokeWidth(obj,action.width),'No se pudo cambiar el contorno.')
        break
      }
      case 'image': {
        ensure(item.type===3,'Selecciona una imagen.')
        replaceImage(e,page,obj,action)
        break
      }
      case 'delete': {
        ensure(e.FPDFPage_RemoveObject(page,obj),'No se pudo eliminar el objeto.')
        e.FPDFPageObj_Destroy(obj)
        break
      }
    }
    ensure(e.FPDFPage_GenerateContent(page),'No se pudo regenerar el contenido de la página.')
    return saveDocument(e,doc)
  })
  // Validate actual serialized output before it enters the cache.
  const after=inspectPage(e,output,pageIndex)
  ensure(original,'No se identificó el objeto original.')
  ensure(after.total===originalTotal+(action.kind==='duplicate'?1:action.kind==='delete'?-1:0),'La estructura de objetos cambió inesperadamente. No se aplicó la edición.')
  if(action.kind==='duplicate') {
    withDocumentPage(e,output,pageIndex,(doc,_page)=>ensure(e.FPDF_GetPageCount(doc)===originalPages,'Cambió la cantidad de páginas. No se aplicó la edición.'))
    // The whole-page text API includes inferred separators and can suppress
    // overlapping glyphs. Compare isolated native text on the saved bytes,
    // not the contextual reading-order string. Geometry and style checks
    // remain mandatory for every existing object and for the new object.
    const sourceTexts=new Map<number,string>()
    function verifyText(before:PdfObject,afterIndex:number) {
      if(before.type!==1)return
      let expected=sourceTexts.get(before.index)
      if(expected===undefined) {
        expected=readIsolatedText(e,bytes,pageIndex,before.index)
        sourceTexts.set(before.index,expected)
      }
      if(before.index===action.index)ensure(expected.length>0,'El objeto no tiene texto Unicode verificable para duplicar.')
      const actual=readIsolatedText(e,output,pageIndex,afterIndex)
      ensure(actual===expected,'No se pudo verificar el contenido de texto aislado del objeto '+(afterIndex+1)+'. No se aplicó la duplicación.')
    }
    for(const before of originalObjects) {
      const retained=after.objects.find(o=>o.index===before.index)
      verifyDuplicate(before,retained,0,0)
      if(before.type===1&&(before.index===action.index||before.text!==retained?.text))verifyText(before,before.index)
    }
    verifyDuplicate(original,after.objects.find(o=>o.index===originalTotal),action.dx,action.dy)
    verifyText(original,originalTotal)
    return output
  }
  if(action.kind!=='delete') {
    const item=after.objects.find(o=>o.index===action.index)
    ensure(item&&item.type===original.type,'No se pudo verificar el objeto guardado.')
    if(action.kind==='transform' && action.sx===1 && action.sy===1 && action.angle===0) {
      const expected=original.bounds.map((v,i)=>v+(i%2===0?action.dx:action.dy))
      ensure(item.bounds.every((v,i)=>Math.abs(v-expected[i])<0.1),'No se pudo verificar el desplazamiento del objeto.')
    }
    if(action.kind==='text') {
      // Reading the whole page can synthesize separators or suppress glyphs
      // shared with adjacent/overlapping text objects. Verify the serialized
      // target alone against the NEW user input, never the previous text.
      const savedText=readIsolatedText(e,output,pageIndex,action.index)
      if(savedText!==action.text){
        const expected=[...action.text],actual=[...savedText]
        let mismatch=0
        while(mismatch<expected.length&&mismatch<actual.length&&expected[mismatch]===actual[mismatch])mismatch++
        throw new Error('No se pudo conservar el texto ingresado en este objeto (diferencia desde el carácter '+(mismatch+1)+'). Puede ser un problema de codificación de la fuente PDF. El borrador sigue disponible y la copia anterior no cambió.')
      }
      if(original.embedded) ensure(item.embedded&&item.font===original.font&&permitsFontEditing(item.fontInfo),'No se pudo verificar la conservación de la fuente incrustada. No se aplicó la edición.')
    }
    if(action.kind==='fill') ensure(item.color===action.color.toLowerCase(),'No se pudo verificar el relleno.')
    if(action.kind==='fontSize') ensure(item.size&&item.matrix&&Math.abs(item.size*Math.hypot(item.matrix[2],item.matrix[3])-action.size)<0.1,'No se pudo verificar el tamaño del texto.')
    if(action.kind==='stroke') ensure(item.stroke===action.color.toLowerCase()&&Math.abs((item.strokeWidth??-1)-action.width)<0.01,'No se pudo verificar el contorno.')
    if(action.kind==='image') ensure(item.pixels?.[0]===action.width&&item.pixels?.[1]===action.height,'No se pudo verificar la imagen guardada.')
  }
  return output
}


// Atomic native transaction: intermediate copies never enter the workspace.
export function editSelection(e:Engine,bytes:Uint8Array,pageIndex:number,action:SelectionEdit):Uint8Array {
  const {dx,dy,duplicate}=action
  const indices=[...new Set(action.indices)].sort((a,b)=>a-b)
  ensure(indices.length>0&&indices.length===action.indices.length&&indices.every(i=>Number.isInteger(i)&&i>=0),'Selección no válida.')
  ensure([dx,dy].every(Number.isFinite)&&Math.abs(dx)<=100000&&Math.abs(dy)<=100000,'Desplazamiento fuera de rango.')
  const ids=new Set(indices)
  let original:ReturnType<typeof inspectLoadedPage>|undefined
  let pageCount=0
  const output=withDocumentPage(e,bytes,pageIndex,(doc,page)=>{
    const info=inspectLoadedPage(e,doc,page)
    original=info;pageCount=e.FPDF_GetPageCount(doc)
    ensure(!info.protected&&!info.imageOnly,'Esta página no admite edición.')
    const items=indices.map(index=>{
      const item=info.objects.find(o=>o.index===index)
      ensure(item&&[1,2,3].includes(item.type),'La selección incluye objetos no editables.')
      ensure(!(item.type===1&&item.embedded&&!permitsFontEditing(item.fontInfo)),'La selección contiene una fuente que no autoriza edición.')
      return item
    })
    if(duplicate)duplicateNative(e,bytes,doc,page,pageIndex,items,dx,dy)
    else {
      withMemory(e,24,p=>{
        ;[1,0,0,1,dx,dy].forEach((v,i)=>e.pdfium.setValue(p+i*4,v,'float'))
        for(const item of items) {
          const handle=e.FPDFPage_GetObject(page,item.index)
          ensure(handle&&e.FPDFPageObj_TransformF(handle,p),'No se pudo mover un objeto de la selección.')
        }
      })
      ensure(e.FPDFPage_GenerateContent(page),'No se pudo regenerar la página.')
    }
    return saveDocument(e,doc)
  })
  ensure(original,'No se pudo verificar la selección original.')
  const before=original
  const after=inspectPage(e,output,pageIndex)
  ensure(after.total===before.total+(duplicate?indices.length:0),'La cantidad de objetos cambió inesperadamente.')
  withDocumentPage(e,output,pageIndex,(doc,_page)=>ensure(e.FPDF_GetPageCount(doc)===pageCount,'La cantidad de páginas cambió.'))
  const textCache=new Map<number,string>()
  function verifyText(item:PdfObject,index:number) {
    if(item.type!==1)return
    let expected=textCache.get(item.index)
    if(expected===undefined) {
      expected=readIsolatedText(e,bytes,pageIndex,item.index)
      textCache.set(item.index,expected)
    }
    if(ids.has(item.index))ensure(expected.length>0,'La selección contiene texto sin Unicode verificable.')
    ensure(readIsolatedText(e,output,pageIndex,index)===expected,'El contenido de un objeto de texto cambió; se descartó la operación.')
  }
  for(const item of before.objects) {
    const retained=after.objects.find(o=>o.index===item.index)
    const moved=!duplicate&&ids.has(item.index)
    verifyDuplicate(item,retained,moved?dx:0,moved?dy:0)
    if(item.type===1&&(ids.has(item.index)||item.text!==retained?.text))verifyText(item,item.index)
  }
  if(duplicate)for(let i=0;i<indices.length;i++) {
    const item=before.objects.find(o=>o.index===indices[i])!
    const index=before.total+i
    verifyDuplicate(item,after.objects.find(o=>o.index===index),dx,dy)
    verifyText(item,index)
  }
  return output
}

// Delete the selected objects as one native transaction. Removing in reverse
// index order prevents an earlier removal from changing later target indices.
export function deleteSelection(e:Engine,bytes:Uint8Array,pageIndex:number,action:DeleteSelectionEdit):Uint8Array {
  const indices=[...new Set(action.indices)].sort((a,b)=>a-b)
  ensure(indices.length>0&&indices.length===action.indices.length&&indices.every(i=>Number.isInteger(i)&&i>=0),'Selección no válida.')
  const selected=new Set(indices)
  let original:ReturnType<typeof inspectLoadedPage>|undefined
  let pageCount=0
  const output=withDocumentPage(e,bytes,pageIndex,(doc,page)=>{
    const info=inspectLoadedPage(e,doc,page)
    ensure(!info.protected&&!info.imageOnly,'Esta página no admite edición.')
    original=info;pageCount=e.FPDF_GetPageCount(doc)
    // Validate every target before making any change. Removal does not edit
    // or reconstruct the embedded font program.
    for(const index of indices){
      const item=info.objects.find(o=>o.index===index)
      ensure(item&&[1,2,3].includes(item.type),'La selección incluye objetos no editables.')
    }
    for(const index of [...indices].reverse()){
      const handle=e.FPDFPage_GetObject(page,index)
      ensure(handle&&e.FPDFPage_RemoveObject(page,handle),'No se pudo eliminar un objeto de la selección.')
      e.FPDFPageObj_Destroy(handle)
    }
    ensure(e.FPDFPage_GenerateContent(page),'No se pudo regenerar la página.')
    return saveDocument(e,doc)
  })
  ensure(original,'No se pudo verificar la selección original.')
  const before=original,after=inspectPage(e,output,pageIndex)
  ensure(after.total===before.total-indices.length,'La cantidad de objetos cambió inesperadamente. Se descartó la eliminación.')
  withDocumentPage(e,output,pageIndex,(doc,_page)=>ensure(e.FPDF_GetPageCount(doc)===pageCount,'La cantidad de páginas cambió.'))
  let removed=0
  for(const item of before.objects){
    while(removed<indices.length&&indices[removed]<item.index)removed++
    if(selected.has(item.index))continue
    const index=item.index-removed
    const retained=after.objects.find(o=>o.index===index)
    verifyDuplicate(item,retained,0,0)
    if(item.type===1&&item.text!==retained?.text){
      ensure(readIsolatedText(e,bytes,pageIndex,item.index)===readIsolatedText(e,output,pageIndex,index),'Cambió el texto de un objeto no seleccionado. Se descartó la eliminación.')
    }
  }
  return output
}

export type TextDraftPreview={bytes:Uint8Array;fontData?:Uint8Array}

// This output exists only to render the background of the inline text control.
// It is never committed to history or offered as a downloadable PDF.
export function prepareTextDraft(e:Engine,bytes:Uint8Array,pageIndex:number,index:number):TextDraftPreview {
  return withDocumentPage(e,bytes,pageIndex,(doc,page)=>{
    const info=inspectLoadedPage(e,doc,page)
    ensure(!info.protected&&!info.imageOnly,'Esta página no admite edición.')
    const item=info.objects.find(o=>o.index===index)
    ensure(item?.type===1&&item.text,'Selecciona un objeto de texto.')
    const obj=e.FPDFPage_GetObject(page,index)
    const font=e.FPDFTextObj_GetFont(obj)
    let fontData:Uint8Array|undefined
    if(item.embedded) {
      ensure(permitsFontEditing(item.fontInfo),'La licencia de esta fuente no permite editarla o no se pudo verificar.')
      try {fontData=readEmbeddedFont(e,font)}catch{/* unsupported program */}
    }
    ensure(e.FPDFPage_RemoveObject(page,obj),'No se pudo preparar la vista del texto.')
    e.FPDFPageObj_Destroy(obj)
    ensure(e.FPDFPage_GenerateContent(page),'No se pudo preparar la vista temporal.')
    return {bytes:saveDocument(e,doc),fontData}
  })
}
