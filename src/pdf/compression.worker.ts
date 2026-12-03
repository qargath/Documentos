import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url'
import { compressPdf,type CompressionSettings,type ImageCandidate } from './compression'
import { createInspectionEngine,type Engine } from './edit-inspection'
import { placements } from './compression-placements'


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
      bitmap=await createImageBitmap(new Blob([new Uint8Array(image.raw)],{type:'image/jpeg'}),{imageOrientation:'none',colorSpaceConversion:'none',resizeWidth:width,resizeHeight:height,resizeQuality:'high'})
      if(bitmap.width!==width||bitmap.height!==height)return null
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
