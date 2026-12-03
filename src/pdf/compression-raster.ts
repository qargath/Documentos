import {PDFDocument} from 'pdf-lib'
import {loadPdf} from './thumbs'
import {validateCompressionSource,type CompressionSettings,type CompressionResult} from './compression'
import {rasterDimensions,MAX_OUTPUT} from './conversion-layout'

// Deliberately separate, explicitly destructive to editable structure.
// Only the visible page is retained, not its text layer, links or forms.
export async function compressRaster(bytes:Uint8Array,settings:CompressionSettings,onProgress:(done:number,total:number)=>void):Promise<CompressionResult>{
  if(settings.mode!=='raster'||![72,96,150,300,600,1200].includes(settings.dpi)||!Number.isFinite(settings.quality)||settings.quality<.1||settings.quality>1)throw new Error('Configuración de rasterizado no válida.')
  await validateCompressionSource(bytes)
  const original=await PDFDocument.load(bytes,{updateMetadata:false})
  const output=await PDFDocument.create()
  output.setProducer('Document♥s')
  const title=original.getTitle()
  if(title)output.setTitle(title)
  const task=loadPdf(bytes)
  let total=0
  const dimensions:[number,number][]=[]
  try{
    const pdf=await task.promise
    for(let i=0;i<pdf.numPages;i++){
      onProgress(i,pdf.numPages)
      await new Promise<void>(resolve=>setTimeout(resolve,0))
      const page=await pdf.getPage(i+1)
      const base=page.getViewport({scale:1}),viewport=page.getViewport({scale:settings.dpi/72})
      const [width,height]=rasterDimensions(base.width,base.height,settings.dpi)
      const canvas=document.createElement('canvas')
      try{
        canvas.width=width;canvas.height=height
        await page.render({canvas,viewport,background:'#ffffff',intent:'print'}).promise
        const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b&&b.type==='image/jpeg'?resolve(b):reject(new Error('No se pudo codificar la página '+(i+1)+'.')), 'image/jpeg',settings.quality))
        total+=blob.size
        if(total>MAX_OUTPUT)throw new Error('La salida supera 512 MiB. Reduce los DPI o divide el documento.')
        const image=await output.embedJpg(new Uint8Array(await blob.arrayBuffer()))
        output.addPage([base.width,base.height]).drawImage(image,{x:0,y:0,width:base.width,height:base.height})
        dimensions.push([base.width,base.height])
        await image.embed()
      }finally{canvas.width=0;canvas.height=0;page.cleanup()}
      onProgress(i+1,pdf.numPages)
    }
    const data=await output.save({useObjectStreams:true})
    const checked=await PDFDocument.load(data,{updateMetadata:false})
    if(checked.getPageCount()!==original.getPageCount()||checked.getPages().some((p,i)=>Math.abs(p.getWidth()-dimensions[i][0])>.001||Math.abs(p.getHeight()-dimensions[i][1])>.001))throw new Error('No se pudo verificar la geometría del PDF rasterizado.')
    if(data.length>=bytes.length)return {bytes:new Uint8Array(bytes),before:bytes.length,after:bytes.length,streams:0,images:0,skipped:0,rasterized:0,note:'El rasterizado no redujo el peso. Se conserva el documento de entrada sin rasterizar.'}
    return {bytes:data,before:bytes.length,after:data.length,streams:0,images:0,skipped:0,rasterized:checked.getPageCount(),note:'Copia rasterizada en RGB: conserva la apariencia visible y el tamaño de página, pero no texto seleccionable, vectores, enlaces, formularios ni estructura editable.'}
  }finally{await task.destroy().catch(()=>{})}
}
