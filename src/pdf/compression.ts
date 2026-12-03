import { PDFArray, PDFDocument, PDFDict, PDFName, PDFNumber, PDFRawStream, type PDFRef } from 'pdf-lib'

export type CompressionSettings={mode:'lossless'|'images'|'raster';dpi:number;quality:number}
export type CompressionResult={bytes:Uint8Array;before:number;after:number;streams:number;images:number;skipped:number;rasterized?:number;note?:string}
export type ImagePlacement={raw:Uint8Array;widthPt:number;heightPt:number}
export type PlacementReader=(bytes:Uint8Array,candidateLengths:Set<number>)=>ImagePlacement[]|null
export type ImageCandidate={raw:Uint8Array;filter:'jpeg'|'flate'|'raw';width:number;height:number}
export type ImageEncoder=(image:ImageCandidate,width:number,height:number,quality:number)=>Promise<Uint8Array|null>

const name=PDFName.of
const maxPixels=80_000_000
function getName(dict:PDFDict,key:string) {
  const value=dict.context.lookup(dict.get(name(key)))
  return value instanceof PDFName?value.toString():''
}
function getNumber(dict:PDFDict,key:string) {
  const value=dict.context.lookup(dict.get(name(key)))
  return value instanceof PDFNumber?value.asNumber():NaN
}
function has(dict:PDFDict,key:string){return dict.has(name(key))}
function sameBytes(a:Uint8Array,b:Uint8Array){return a.length===b.length&&a.every((v,i)=>v===b[i])}

export function compressionDimensions(width:number,height:number,widthPt:number,heightPt:number,dpi:number):[number,number] {
  if(!dpi||![width,height,widthPt,heightPt,dpi].every(n=>Number.isFinite(n)&&n>0))return [width,height]
  const scale=Math.min(1,Math.max(widthPt*dpi/(72*width),heightPt*dpi/(72*height)))
  return [Math.min(width,Math.max(1,Math.ceil(width*scale))),Math.min(height,Math.max(1,Math.ceil(height*scale)))]
}
function safeJpeg(raw:Uint8Array) {
  if(raw[0]!==255||raw[1]!==216)return false
  // Browser decoding ignores EXIF orientation explicitly. Keep embedded ICC
  // profiles and Adobe color transforms outside the native RGB path.
  for(let p=2;p+3<raw.length;) {
    if(raw[p++]!==255)return false
    while(raw[p]===255)p++
    const marker=raw[p++]
    if(marker===0xda)return true
    if(marker===0xd9||p+2>raw.length)return false
    if([0xe2,0xee].includes(marker))return false
    const len=(raw[p]<<8)|raw[p+1]
    if(len<2||p+len>raw.length)return false
    p+=len
  }
  return false
}
function candidate(stream:PDFRawStream):ImageCandidate|null {
  const d=stream.dict
  if(getName(d,'Subtype')!=='/Image'||getName(d,'ColorSpace')!=='/DeviceRGB'||getNumber(d,'BitsPerComponent')!==8)return null
  // Keep all images with masks, custom decode, metadata, profiles, alternates,
  // external data or other unhandled semantics unchanged.
  const allowed=new Set(['/Type','/Subtype','/Width','/Height','/ColorSpace','/BitsPerComponent','/Filter','/Length','/Interpolate','/Name','/Metadata','/StructParent','/OC','/Intent'])
  if(d.keys().some(k=>!allowed.has(k.toString())))return null
  const width=getNumber(d,'Width'),height=getNumber(d,'Height'),raw=stream.getContents()
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<=0||height<=0||width*height>maxPixels||raw.length>64*1024*1024)return null
  const filter=getName(d,'Filter')
  if(filter==='/DCTDecode'&&safeJpeg(raw))return {raw,width,height,filter:'jpeg'}
  if(width*height>20_000_000)return null
  if(filter==='/FlateDecode')return {raw,width,height,filter:'flate'}
  if(!has(d,'Filter')&&raw.length===width*height*3)return {raw,width,height,filter:'raw'}
  return null
}
function imageSafe(doc:PDFDocument) {
  if(['AcroForm','OCProperties','Perms','Collection','Extensions'].some(k=>has(doc.catalog,k)))return false
  for(const page of doc.getPages()) {
    const annots=page.node.context.lookup(page.node.get(name('Annots')))
    if((annots!==undefined&&(!(annots instanceof PDFArray)||annots.size()>0))||has(page.node,'UserUnit'))return false
    if(page.node.Resources()?.has(name('Pattern')))return false
  }
  // Ordinary Form XObjects are traversed by PDFium. Patterns, Type3
  // glyphs and transparency soft-mask groups can have hidden uses.
  for(const [,o] of doc.context.enumerateIndirectObjects()) {
    const d=o instanceof PDFRawStream?o.dict:o instanceof PDFDict?o:null
    if(d&&(getName(d,'Subtype')==='/Type3'||has(d,'PatternType')||has(d,'Pattern')||has(d,'DefaultRGB')||has(d,'SMask')&&getName(d,'Subtype')!=='/Image'))return false
  }
  return true
}
function checkSignature(doc:PDFDocument) {
  if(has(doc.catalog,'Perms')||doc.context.enumerateIndirectObjects().some(([,o])=>o instanceof PDFDict&&(getName(o,'Type')==='/Sig'||getName(o,'FT')==='/Sig'||has(o,'ByteRange'))))throw new Error('No se comprimen documentos firmados o con campos de firma.')
}
export async function validateCompressionSource(bytes:Uint8Array):Promise<void> {
  checkSignature(await PDFDocument.load(bytes,{updateMetadata:false}))
}
export async function compressPdf(bytes:Uint8Array,settings:CompressionSettings,readPlacements?:PlacementReader,encode?:ImageEncoder):Promise<CompressionResult> {
  if(!['lossless','images'].includes(settings.mode)||![0,72,96,150,300,600,1200].includes(settings.dpi)||!Number.isFinite(settings.quality)||settings.quality<.1||settings.quality>1)throw new Error('Configuración de compresión no válida.')
  const doc=await PDFDocument.load(bytes,{updateMetadata:false})
  const pageCount=doc.getPageCount()
  if(!pageCount)throw new Error('El documento no tiene páginas.')
  checkSignature(doc)
  let streams=0,images=0,skipped=0,note:string|undefined
  let incompatible=0,unplaced=0,notSmaller=0,failed=0
  const entries=doc.context.enumerateIndirectObjects()
  const imageEntries:{ref:PDFRef;stream:PDFRawStream;image:ImageCandidate}[]=[]
  if(settings.mode==='images')for(const [ref,obj] of entries) {
    if(!(obj instanceof PDFRawStream))continue
    if(getName(obj.dict,'Subtype')==='/Image') {
      const image=candidate(obj)
      if(image)imageEntries.push({ref,stream:obj,image})
      else {skipped++;incompatible++}
    }
  }
  if(settings.mode==='images') {
    const safe=imageSafe(doc)
    const placements=safe&&readPlacements?readPlacements(bytes,new Set(imageEntries.map(e=>e.image.raw.length))):null
    if(!placements||!encode) {
      skipped+=imageEntries.length
      note=!imageEntries.length?'No se encontraron imágenes RGB compatibles.':!safe?'El PDF contiene recursos con usos no verificables (formularios interactivos, anotaciones, capas, patrones, máscaras gráficas o color especial).':'No se pudieron verificar todas las colocaciones de imágenes o se alcanzó el límite de memoria.'
    } else for(const {ref,stream,image} of imageEntries) {
      const matches=placements.filter(p=>sameBytes(p.raw,image.raw))
      if(!matches.length){skipped++;unplaced++;continue}
      const [width,height]=compressionDimensions(image.width,image.height,Math.max(...matches.map(p=>p.widthPt)),Math.max(...matches.map(p=>p.heightPt)),settings.dpi)
      try {
        const jpeg=await encode(image,width,height,settings.quality)
        const originalSize=image.filter==='raw'?Math.min(image.raw.length,doc.context.flateStream(image.raw).getContents().length+40):image.raw.length
        if(!jpeg){skipped++;failed++;continue}
        if(jpeg.length+64>=originalSize){skipped++;notSmaller++;continue}
        const dict=stream.dict.clone()
        dict.set(name('Filter'),name('DCTDecode'))
        dict.set(name('Width'),PDFNumber.of(width))
        dict.set(name('Height'),PDFNumber.of(height))
        doc.context.assign(ref,PDFRawStream.of(dict,jpeg))
        images++
      }catch{skipped++;failed++}
    }
    const reasons=[incompatible&&incompatible+' con color, filtros, máscaras o dimensiones no compatibles',unplaced&&unplaced+' sin colocación verificable',notSmaller&&notSmaller+' sin ahorro',failed&&failed+' no decodificadas'].filter(Boolean)
    if(reasons.length)note=[note,'Omitidas: '+reasons.join(' · ')+'.'].filter(Boolean).join(' ')
    if(!images)note=[note,'No se aplicó la calidad JPEG ni el DPI a ninguna imagen. Prueba Rasterizar páginas si puedes prescindir de los objetos editables.'].filter(Boolean).join(' ')
  }
  // Lossless compression of unfiltered streams; do not decode or rewrite
  // existing filters, image masks, fonts, vector operators or color spaces.
  for(const [ref,obj] of doc.context.enumerateIndirectObjects()) {
    if(!(obj instanceof PDFRawStream)||has(obj.dict,'Filter')||has(obj.dict,'DecodeParms')||has(obj.dict,'F')||has(obj.dict,'FFilter')||has(obj.dict,'FDecodeParms')||['/XRef','/ObjStm'].includes(getName(obj.dict,'Type')))continue
    const raw=obj.getContents()
    if(raw.length<128)continue
    const compressed=doc.context.flateStream(raw).getContents()
    if(compressed.length+40>=raw.length)continue
    const dict=obj.dict.clone()
    dict.set(name('Filter'),name('FlateDecode'))
    doc.context.assign(ref,PDFRawStream.of(dict,compressed))
    streams++
  }
  const output=await doc.save({useObjectStreams:true,addDefaultPage:false,updateFieldAppearances:false})
  const reopened=await PDFDocument.load(output,{updateMetadata:false})
  if(reopened.getPageCount()!==pageCount)throw new Error('La compresión cambió la cantidad de páginas.')
  for(let i=0;i<pageCount;i++){
    const a=doc.getPage(i),b=reopened.getPage(i)
    if(a.getWidth()!==b.getWidth()||a.getHeight()!==b.getHeight()||a.getRotation().angle!==b.getRotation().angle)throw new Error('La compresión cambió la geometría de una página.')
  }
  if(output.length>=bytes.length)return {bytes:new Uint8Array(bytes),before:bytes.length,after:bytes.length,streams:0,images:0,skipped:skipped+images,note:[note,'No se obtuvo una copia más pequeña. Se conserva la entrada.'].filter(Boolean).join(' ')}
  return {bytes:output,before:bytes.length,after:output.length,streams,images,skipped,note}
}
