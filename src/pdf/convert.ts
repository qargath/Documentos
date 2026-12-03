import {PDFDocument,type PDFImage} from 'pdf-lib'
import type {DocFile,DocPage} from '../document'
import {loadPdf} from './thumbs'
import {createTiffWriter,decodeTiff} from './tiff'
import {assertStaticRaster,readRasterMetadata,writeRasterDensity} from './raster-density'
import {imageLayout,rasterDimensions,validDpi,MAX_OUTPUT,MAX_PIXELS,type ExportSettings,type ImportSettings,type RasterFormat} from './conversion-layout'
export type ConvertedFile={name:string;bytes:Uint8Array;mime:string;width?:number;height?:number;page?:number}
export type ImageSource={id:string;file:File}
export type Progress=(done:number,total:number,label:string)=>void
export const imageAccept='image/png,image/jpeg,image/tiff,image/webp,.png,.jpg,.jpeg,.tif,.tiff,.webp'
export function imageFormat(file:File):RasterFormat|null{
  const ext=file.name.split('.').pop()?.toLowerCase()
  if(ext==='png'||file.type==='image/png')return 'png'
  if(ext==='jpg'||ext==='jpeg'||file.type==='image/jpeg')return 'jpeg'
  if(ext==='tif'||ext==='tiff'||file.type==='image/tiff')return 'tiff'
  if(ext==='webp'||file.type==='image/webp')return 'webp'
  return null
}
const mime:Record<RasterFormat,string>={png:'image/png',jpeg:'image/jpeg',tiff:'image/tiff',webp:'image/webp'}
const extension:Record<RasterFormat,string>={png:'png',jpeg:'jpg',tiff:'tiff',webp:'webp'}
function canvasBlob(canvas:HTMLCanvasElement,type:string,quality?:number):Promise<Blob>{
  return new Promise((resolve,reject)=>canvas.toBlob(b=>b&&b.type===type?resolve(b):reject(new Error('El navegador no pudo codificar la imagen a '+type+'.')),type,quality))
}
function yieldFrame(){return new Promise<void>(resolve=>setTimeout(resolve,0))}
export async function exportPages(files:DocFile[],pages:DocPage[],indices:number[],settings:ExportSettings,base:string,progress:Progress):Promise<ConvertedFile[]>{
  if(!validDpi(settings.dpi)||!Object.hasOwn(mime,settings.format)||!Number.isFinite(settings.quality)||settings.quality<.1||settings.quality>1||!indices.length||new Set(indices).size!==indices.length)throw new Error('Selección o configuración de exportación no válida.')
  const result:ConvertedFile[]=[]
  let task:ReturnType<typeof loadPdf>|undefined,source:Uint8Array|undefined,total=0
  try{
    for(let i=0;i<indices.length;i++){
      const position=indices[i],entry=pages[position],file=files.find(f=>f.id===entry?.fileId)
      if(!Number.isInteger(position)||!entry||!file)throw new Error('Falta una página del documento.')
      progress(i,indices.length,'Página '+(position+1))
      await yieldFrame()
      const bytes=entry.revision?.bytes??file.bytes
      if(!task||source!==bytes){if(task)await task.destroy();task=loadPdf(bytes);source=bytes}
      const pdf=await task.promise,page=await pdf.getPage((entry.revision?0:entry.sourceIndex)+1)
      const viewport=page.getViewport({scale:settings.dpi/72}),baseViewport=page.getViewport({scale:1})
      const [width,height]=rasterDimensions(baseViewport.width,baseViewport.height,settings.dpi)
      const canvas=document.createElement('canvas')
      let output:Uint8Array
      try{
        if(settings.format==='tiff'){
          if(total+width*height*3+256>MAX_OUTPUT)throw new Error('La salida supera 512 MiB. Exporta menos páginas por vez.')
          const writer=createTiffWriter(width,height,settings.dpi)
          canvas.width=width
          // Render at native requested resolution in bounded horizontal bands.
          const band=Math.max(1,Math.min(1024,Math.floor(4_000_000/width)))
          for(let y=0;y<height;y+=band){
            canvas.height=Math.min(band,height-y)
            const ctx=canvas.getContext('2d',{willReadFrequently:true})
            if(!ctx)throw new Error('No se pudo reservar el lienzo TIFF.')
            await page.render({canvas,viewport,transform:[1,0,0,1,0,-y],background:'#ffffff'}).promise
            writer.writeRows(ctx.getImageData(0,0,width,canvas.height).data)
            await yieldFrame()
          }
          output=writer.finish()
        }else{
          canvas.width=width;canvas.height=height
          await page.render({canvas,viewport,background:'#ffffff'}).promise
          const blob=await canvasBlob(canvas,mime[settings.format],settings.quality)
          output=writeRasterDensity(new Uint8Array(await blob.arrayBuffer()),settings.format,settings.dpi,width,height)
        }
      }finally{canvas.width=0;canvas.height=0;page.cleanup()}
      total+=output.length
      if(total>MAX_OUTPUT)throw new Error('La salida supera 512 MiB. Exporta menos páginas por vez.')
      result.push({name:base+'-pagina-'+String(position+1).padStart(String(pages.length).length,'0')+'.'+extension[settings.format],bytes:output,mime:mime[settings.format],width,height,page:position+1})
      progress(i+1,indices.length,'Página '+(position+1)+' lista')
    }
    return result
  }finally{if(task)await task.destroy().catch(()=>{})}
}
export async function imagesToPdf(images:ImageSource[],settings:ImportSettings,progress:Progress):Promise<ConvertedFile>{
  if(!images.length)throw new Error('Importa al menos una imagen.')
  const pdf=await PDFDocument.create()
  pdf.setProducer('Document♥s')
  let embedded=0
  for(let i=0;i<images.length;i++){
    const file=images[i].file,format=imageFormat(file)
    if(!format||file.size>MAX_OUTPUT)throw new Error('Imagen no compatible o demasiado grande: '+file.name)
    progress(i,images.length,file.name);await yieldFrame()
    const bytes=new Uint8Array(await file.arrayBuffer()),meta=readRasterMetadata(bytes,format)
    let density=meta.density
    let image:PDFImage
    try{
      assertStaticRaster(bytes,format)
      // Preserve original compressed JPEG and PNG pixel data when orientation permits.
      if(format==='jpeg'&&meta.orientation===1)image=await pdf.embedJpg(bytes)
      else if(format==='png'&&meta.orientation===1)image=await pdf.embedPng(bytes)
      else {
        const canvas=document.createElement('canvas')
        let bitmap:ImageBitmap|undefined
        try{
          if(format==='tiff'){
            const decoded=await decodeTiff(bytes)
            canvas.width=decoded.width;canvas.height=decoded.height;density=decoded.density
            const ctx=canvas.getContext('2d')
            if(!ctx)throw new Error('No se pudo crear el lienzo TIFF.')
            const data=ctx.createImageData(decoded.width,decoded.height);data.data.set(decoded.rgba);ctx.putImageData(data,0,0)
          }else{
            bitmap=await createImageBitmap(new Blob([bytes],{type:mime[format]}),{imageOrientation:'from-image'})
            if(bitmap.width*bitmap.height>MAX_PIXELS||bitmap.width>32767||bitmap.height>32767)throw new Error('Imagen fuera de los límites de resolución.')
            canvas.width=bitmap.width;canvas.height=bitmap.height
            const ctx=canvas.getContext('2d')
            if(!ctx)throw new Error('No se pudo crear el lienzo.')
            ctx.drawImage(bitmap,0,0)
            if(density&&[5,6,7,8].includes(meta.orientation))density={x:density.y,y:density.x}
          }
          image=await pdf.embedPng(new Uint8Array(await (await canvasBlob(canvas,'image/png')).arrayBuffer()))
        }finally{bitmap?.close();canvas.width=0;canvas.height=0}
      }
      if(image.width*image.height>MAX_PIXELS||image.width>32767||image.height>32767)throw new Error('Imagen fuera de los límites de resolución.')
      const layout=imageLayout(image.width,image.height,density,settings)
      pdf.addPage([layout.pageWidth,layout.pageHeight]).drawImage(image,{x:layout.x,y:layout.y,width:layout.width,height:layout.height})
      await image.embed()
      embedded+=bytes.length
      if(embedded>MAX_OUTPUT)throw new Error('Las imágenes superan 512 MiB. Crea varios PDF.')
    }catch(e){throw new Error(file.name+': '+(e instanceof Error?e.message:String(e)))}
    progress(i+1,images.length,file.name+' lista')
  }
  const bytes=await pdf.save({useObjectStreams:true})
  if(bytes.length>MAX_OUTPUT)throw new Error('El PDF supera 512 MiB. Crea varios documentos.')
  const checked=await PDFDocument.load(bytes,{updateMetadata:false})
  if(checked.getPageCount()!==images.length)throw new Error('No se pudo verificar la cantidad de páginas.')
  return {name:'imagenes.pdf',mime:'application/pdf',bytes}
}
