import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url'
import { compressPdf,type CompressionSettings,type ImageCandidate,type ImagePlacement } from './compression'
import { createInspectionEngine,withDocumentPage,withMemory,readBytes,type Engine } from './edit-inspection'

function placements(e:Engine,bytes:Uint8Array,lengths:Set<number>):ImagePlacement[]|null {
  if(!lengths.size)return []
  return withDocumentPage(e,bytes,0,(doc,first)=>{
    if(e.FPDF_GetSecurityHandlerRevision(doc)>=0)throw new Error('El PDF está protegido.')
    const result:ImagePlacement[]=[]
    let stored=0
    for(let i=0;i<e.FPDF_GetPageCount(doc);i++) {
      const page=i===0?first:e.FPDF_LoadPage(doc,i)
      if(!page)return null
      try {
        const count=e.FPDFPage_CountObjects(page)
        if(count<0)return null
        for(let j=0;j<count;j++) {
          const obj=e.FPDFPage_GetObject(page,j)
          if(!obj)return null
          const type=e.FPDFPageObj_GetType(obj)
          if(type===5)return null
          if(type!==3)continue
          const length=e.FPDFImageObj_GetImageDataRaw(obj,0,0)
          if(!lengths.has(length))continue
          if(!length||length>64*1024*1024||stored+length>128*1024*1024)return null
          const size=withMemory(e,24,p=>{
            if(!e.FPDFPageObj_GetMatrix(obj,p))return null
            const [a,b,c,d]=[0,4,8,12].map(n=>e.pdfium.getValue(p+n,'float'))
            // Lengths of the transformed unit-square axes, including rotation.
            return [Math.hypot(a,b),Math.hypot(c,d)]
          })
          if(!size||!size.every(n=>Number.isFinite(n)&&n>0))return null
          const raw=withMemory(e,length,p=>e.FPDFImageObj_GetImageDataRaw(obj,p,length)===length?readBytes(e,p,length):null)
          if(!raw)return null
          result.push({raw,widthPt:size[0],heightPt:size[1]})
          stored+=length
        }
      }finally{if(i!==0)e.FPDF_ClosePage(page)}
    }
    return result
  })
}

async function rgbBytes(image:ImageCandidate):Promise<Uint8Array|null> {
  const expected=image.width*image.height*3
  if(image.filter==='raw')return image.raw.length===expected?image.raw:null
  const reader=new Blob([new Uint8Array(image.raw)]).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
  const out=new Uint8Array(expected)
  let offset=0
  try{
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      if(offset+value.length>expected){await reader.cancel();return null}
      out.set(value,offset);offset+=value.length
    }
    return offset===expected?out:null
  }finally{reader.releaseLock()}
}
async function encode(image:ImageCandidate,width:number,height:number,quality:number):Promise<Uint8Array|null>{
  let bitmap:ImageBitmap|undefined
  let source:OffscreenCanvas|undefined
  const target=new OffscreenCanvas(width,height)
  try{
    const ctx=target.getContext('2d',{alpha:false})
    if(!ctx)return null
    if(image.filter==='jpeg'){
      bitmap=await createImageBitmap(new Blob([new Uint8Array(image.raw)],{type:'image/jpeg'}),{imageOrientation:'none',colorSpaceConversion:'none'})
      if(bitmap.width!==image.width||bitmap.height!==image.height)return null
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(bitmap,0,0,width,height)
    }else{
      const raw=await rgbBytes(image)
      if(!raw)return null
      source=new OffscreenCanvas(image.width,image.height)
      const c=source.getContext('2d',{alpha:false})
      if(!c)return null
      const data=c.createImageData(image.width,image.height)
      for(let i=0,j=0;i<raw.length;i+=3,j+=4){data.data[j]=raw[i];data.data[j+1]=raw[i+1];data.data[j+2]=raw[i+2];data.data[j+3]=255}
      c.putImageData(data,0,0)
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(source,0,0,width,height)
    }
    const blob=await target.convertToBlob({type:'image/jpeg',quality})
    if(blob.type!=='image/jpeg')return null
    return new Uint8Array(await blob.arrayBuffer())
  }finally{bitmap?.close();if(source){source.width=0;source.height=0}target.width=0;target.height=0}
}

self.addEventListener('message',async(event:MessageEvent<{bytes:Uint8Array;settings:CompressionSettings}>)=>{
  try{
    const {bytes,settings}=event.data
    let engine:Engine|undefined
    if(settings.mode==='images'){
      const response=await fetch(wasmUrl)
      if(!response.ok)throw new Error('No se pudo cargar PDFium.')
      engine=await createInspectionEngine(await response.arrayBuffer())
    }
    const result=await compressPdf(bytes,settings,engine?(b,l)=>placements(engine!,b,l):undefined,encode)
    self.postMessage({result})
  }catch(error){self.postMessage({error:error instanceof Error?error.message:String(error)})}
})
