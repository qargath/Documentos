import {useEffect,useState} from 'react'
import type {DocFile,DocPage} from '../document'
import {loadPdf,renderThumb} from '../pdf/thumbs'
import {imageFormat,type ConvertedFile,type ImageSource} from '../pdf/convert'
import {validDpi,type ExportSettings,type ImportSettings,type Paper,type RasterFormat} from '../pdf/conversion-layout'

export type ConversionMode='pdf-images'|'images-pdf'
export type ConversionBundle={key:string;mode:ConversionMode;files:ConvertedFile[]}
export type ConversionProgress={done:number;total:number;label:string}
const heading='text-[11px] font-semibold tracking-[0.12em] text-gold uppercase'
const button='rounded-lg border border-line bg-well px-3 py-2 text-sm hover:bg-raise disabled:opacity-40'
const input='mt-1 w-full rounded-lg border border-line bg-well px-2 py-2 text-sm text-ink'
const formats:Record<RasterFormat,string>={png:'PNG',jpeg:'JPEG',tiff:'TIFF',webp:'WebP'}
const papers:[Paper,string][]=[['natural','Tamaño original de la imagen'],['a4','A4 · 210 × 297 mm'],['letter','Carta · 216 × 279 mm'],['oficio','Oficio · 216 × 330 mm'],['legal','Legal · 216 × 356 mm'],['a3','A3 · 297 × 420 mm'],['a3plus','A3+ · 329 × 483 mm'],['custom','Personalizado']]
function size(n:number){return n<1024? n+' B':n<1024*1024?(n/1024).toFixed(1)+' KB':(n/1024/1024).toFixed(2)+' MB'}
function DpiInput({value,onChange,disabled}:{value:number;onChange:(n:number)=>void;disabled:boolean}){
  return <div className="space-y-2">
    <div className="grid grid-cols-3 gap-1.5">
      {[72,150,300,600,1200].map(dpi=><button type="button" key={dpi} disabled={disabled} aria-pressed={value===dpi} className={'rounded-lg border px-2 py-2 text-xs '+(value===dpi?'border-stamp bg-stamp/10 text-stamp':'border-line bg-well')} onClick={()=>onChange(dpi)}>{dpi}</button>)}
    </div>
    <label className="block text-xs text-muted">DPI personalizados (36–2400)<input className={input} type="number" min={36} max={2400} step={1} value={Number.isFinite(value)?value:''} disabled={disabled} onChange={e=>onChange(e.target.value===''?0:Number(e.target.value))}/></label>
    {!validDpi(value)&&<p className="text-xs text-stamp">Introduce una resolución entre 36 y 2400 DPI.</p>}
  </div>
}
export function ConversionDesk({mode,setMode,exportSettings,setExport,importSettings,setImport,busy,result,onApply}:{mode:ConversionMode;setMode:(m:ConversionMode)=>void;exportSettings:ExportSettings;setExport:(s:ExportSettings)=>void;importSettings:ImportSettings;setImport:(s:ImportSettings)=>void;busy:boolean;result:ConversionBundle|null;onApply:()=>void}){
  const s=exportSettings,t=importSettings
  return <div className="space-y-4">
    <section className="space-y-2">
      <h2 className={heading}>Dirección</h2>
      {(['pdf-images','images-pdf'] as const).map(m=><button key={m} type="button" disabled={busy} aria-pressed={mode===m} onClick={()=>setMode(m)} className={'block w-full rounded-xl border p-3 text-left text-sm '+(mode===m?'border-stamp bg-stamp/10':'border-line bg-well')}>
        <span className="block font-medium">{m==='pdf-images'?'PDF → imágenes':'Imágenes → PDF'}</span>
        <span className="mt-1 block text-xs text-muted">{m==='pdf-images'?'Una imagen por página.':'Una página por imagen, en el orden indicado.'}</span>
      </button>)}
    </section>
    {mode==='pdf-images'?<>
      <section className="space-y-2"><h2 className={heading}>Formato de salida</h2>
        <div className="grid grid-cols-2 gap-2">{(Object.keys(formats) as RasterFormat[]).map(format=><button key={format} type="button" disabled={busy} aria-pressed={s.format===format} onClick={()=>setExport({...s,format})} className={'rounded-lg border px-3 py-2 text-sm '+(s.format===format?'border-stamp bg-stamp/10 text-stamp':'border-line bg-well')}>{formats[format]}</button>)}</div>
        <p className="text-xs text-muted">{s.format==='tiff'?'TIFF RGB, 8 bits por canal, sin compresión, con resolución física.':s.format==='png'?'PNG sin pérdida, fondo blanco.':'Compresión con pérdida, fondo blanco.'}</p>
      </section>
      <section className="space-y-2"><h2 className={heading}>Resolución de impresión</h2><DpiInput value={s.dpi} disabled={busy} onChange={dpi=>setExport({...s,dpi})}/></section>
      {(s.format==='jpeg'||s.format==='webp')&&<label className="block text-xs text-muted">Calidad <span className="float-right font-medium text-ink">{Math.round(s.quality*100)}%</span><input className="mt-2 w-full accent-stamp" type="range" min="10" max="100" value={Math.round(s.quality*100)} disabled={busy} onChange={e=>setExport({...s,quality:Number(e.target.value)/100})}/></label>}
      <section className="space-y-2"><h2 className={heading}>Páginas</h2>
        <div className="grid grid-cols-2 gap-2">{(['all','selected'] as const).map(scope=><button type="button" key={scope} disabled={busy} aria-pressed={s.scope===scope} className={'rounded-lg border px-2 py-2 text-xs '+(s.scope===scope?'border-stamp bg-stamp/10':'border-line bg-well')} onClick={()=>setExport({...s,scope})}>{scope==='all'?'Todas':'Seleccionadas'}</button>)}</div>
      </section>
      <p className="border-t border-line pt-3 text-xs text-muted">Límite por página: 150 megapíxeles y 32.767 px por lado. Límite de salida: 512 MiB por operación. No se reduce la resolución silenciosamente.</p>
    </>:<>
      <section className="space-y-2"><h2 className={heading}>Papel y composición</h2>
        <label className="block text-xs text-muted">Tamaño<select className={input} value={t.paper} disabled={busy} onChange={e=>setImport({...t,paper:e.target.value as Paper})}>{papers.map(([p,label])=><option key={p} value={p}>{label}</option>)}</select></label>
        {t.paper==='custom'&&<div className="grid grid-cols-2 gap-2">{(['width','height'] as const).map(k=><label key={k} className="text-xs text-muted">{k==='width'?'Ancho (mm)':'Alto (mm)'}<input className={input} type="number" min="10" max="5080" value={t[k]} disabled={busy} onChange={e=>setImport({...t,[k]:Number(e.target.value)})}/></label>)}</div>}
        <label className="block text-xs text-muted">Orientación<select className={input} value={t.orientation} disabled={busy} onChange={e=>setImport({...t,orientation:e.target.value as ImportSettings['orientation']})}><option value="auto">Automática</option><option value="portrait">Vertical</option><option value="landscape">Horizontal</option></select></label>
        <label className="block text-xs text-muted">Margen por lado (mm)<input className={input} type="number" min="0" max="100" step=".5" value={t.margin} disabled={busy} onChange={e=>setImport({...t,margin:Number(e.target.value)})}/></label>
        <label className="block text-xs text-muted">Ajuste<select className={input} value={t.fit} disabled={busy} onChange={e=>setImport({...t,fit:e.target.value as ImportSettings['fit']})}><option value="contain">Encajar sin deformar</option><option value="actual">Tamaño real</option><option value="stretch">Estirar al área útil</option></select></label>
      </section>
      <section className="space-y-2"><h2 className={heading}>Resolución original</h2>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-stamp" checked={t.useMetadata} disabled={busy} onChange={e=>setImport({...t,useMetadata:e.target.checked})}/>Usar DPI de la imagen si existen</label>
        <p className="text-xs text-muted">DPI de respaldo o tamaño físico forzado. No se remuestrean las imágenes al crear el PDF.</p>
        <DpiInput value={t.dpi} disabled={busy} onChange={dpi=>setImport({...t,dpi})}/>
      </section>
      <section className="border-t border-line pt-3"><h2 className={heading}>Copia de trabajo</h2>
        <p className="mt-2 text-xs text-muted">Descarga el PDF o incorpóralo al workspace para seguir editándolo.</p>
        <button type="button" className={'mt-3 w-full '+button} disabled={busy||!result} onClick={onApply}>Aplicar al workspace</button>
      </section>
    </>}
  </div>
}
function PagePreview({bytes,index}:{bytes:Uint8Array|undefined;index:number}){
  const [shot,setShot]=useState<{bytes:Uint8Array;index:number;url:string}|null>(null)
  const [error,setError]=useState<{bytes:Uint8Array;index:number;message:string}|null>(null)
  useEffect(()=>{
    if(!bytes)return
    let stopped=false,url:string|undefined
    const task=loadPdf(bytes)
    void(async()=>{
      try{
        const pdf=await task.promise
        const result=await renderThumb(pdf,index+1)
        url=result.url
        if(stopped){URL.revokeObjectURL(url);return}
        setShot({bytes,index,url})
      }catch(e){if(!stopped)setError({bytes,index,message:e instanceof Error?e.message:String(e)})}
      finally{void task.destroy().catch(()=>{})}
    })()
    return()=>{stopped=true;if(url)URL.revokeObjectURL(url);void task.destroy().catch(()=>{})}
  },[bytes,index])
  if(!bytes)return null
  return shot?.bytes===bytes&&shot.index===index?<img className="mx-auto max-h-80 w-full object-contain" src={shot.url} alt="Vista de la página"/>:<p className="py-12 text-center text-xs text-muted">{error?.bytes===bytes&&error.index===index?error.message:'Cargando vista…'}</p>
}
function ImagePreview({source}:{source:ImageSource|undefined}){
  const [shot,setShot]=useState<{file:File;url:string}|null>(null)
  useEffect(()=>{
    if(!source||imageFormat(source.file)==='tiff')return
    const url=URL.createObjectURL(source.file)
    setShot({file:source.file,url})
    return()=>URL.revokeObjectURL(url)
  },[source])
  if(!source)return null
  if(imageFormat(source.file)==='tiff')return <p className="py-12 text-center text-xs text-muted">TIFF · vista disponible en el PDF preparado.</p>
  return shot?.file===source.file?<img className="mx-auto max-h-80 w-full object-contain" src={shot.url} alt={source.file.name}/>:null
}
export function ConversionStage({mode,exportSettings,files,pages,selectedIds,onSelect,onSelectAll,images,onImages,onPick,busy,progress,result,onDownload}:{mode:ConversionMode;exportSettings:ExportSettings;files:DocFile[];pages:DocPage[];selectedIds:string[];onSelect:(id:string)=>void;onSelectAll:(ids:string[])=>void;images:ImageSource[];onImages:(images:ImageSource[])=>void;onPick:()=>void;busy:boolean;progress:ConversionProgress|null;result:ConversionBundle|null;onDownload:(file:ConvertedFile)=>void}){
  const [previewIndex,setPreviewIndex]=useState(0)
  const [imageId,setImageId]=useState<string|null>(null)
  const [outputIndex,setOutputIndex]=useState(0)
  const current=pages[Math.min(previewIndex,Math.max(0,pages.length-1))]
  const owner=files.find(f=>f.id===current?.fileId)
  const currentImage=images.find(i=>i.id===imageId)??images[0]
  const selected=new Set(selectedIds)
  const selectedMode=exportSettings.scope==='selected'
  const count=selectedMode?pages.filter(p=>selected.has(p.id)).length:pages.length
  function reorder(index:number,delta:number){
    const next=images.slice(),at=index+delta
    if(at<0||at>=next.length)return
    ;[next[index],next[at]]=[next[at],next[index]]
    onImages(next)
  }
  return <section className="space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="font-display text-3xl text-ink">Convertir</h1><p className="mt-1 text-sm text-muted">{mode==='pdf-images'?'Exporta páginas a imágenes con resolución de impresión.':'Construye un PDF con las imágenes en el orden que elijas.'}</p></div><button type="button" className={button} disabled={busy} onClick={onPick}>{mode==='pdf-images'?'Importar PDF':'Añadir imágenes'}</button></header>
    {mode==='pdf-images'?(pages.length?<div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="rounded-2xl border border-line bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className={heading}>{count} de {pages.length} páginas</h2>{selectedMode&&<div className="flex gap-1"><button type="button" className="text-xs text-stamp underline" disabled={busy} onClick={()=>onSelectAll(pages.map(p=>p.id))}>Todas</button><button type="button" className="ml-2 text-xs text-stamp underline" disabled={busy} onClick={()=>onSelectAll([])}>Ninguna</button></div>}</div>
        <div className="mt-3 grid max-h-80 grid-cols-[repeat(auto-fill,minmax(56px,1fr))] gap-2 overflow-y-auto">
          {pages.map((p,i)=><button type="button" key={p.id} disabled={busy} aria-label={'Página '+(i+1)} aria-pressed={!selectedMode||selected.has(p.id)} title={files.find(f=>f.id===p.fileId)?.name} onClick={()=>{setPreviewIndex(i);if(selectedMode)onSelect(p.id)}} className={'relative grid h-14 place-items-center rounded-lg border text-sm '+(!selectedMode||selected.has(p.id)?'border-stamp bg-stamp/10 text-stamp':'border-line bg-well')+(current?.id===p.id?' ring-1 ring-stamp':'')}>{i+1}{(!selectedMode||selected.has(p.id))&&<span className="absolute right-1 top-0.5 text-[10px]">✓</span>}</button>)}
        </div>
        <p className="mt-3 text-xs text-muted">{selectedMode?'Clic para sumar o quitar una página.':'Se exportará todo el documento en el orden actual.'}</p>
      </div>
      <div className="rounded-2xl border border-line bg-card p-4"><h2 className={heading}>Vista de página {Math.min(previewIndex,pages.length-1)+1}</h2><div className="mt-3"><PagePreview bytes={busy?undefined:current?.revision?.bytes??owner?.bytes} index={current?.revision?0:current?.sourceIndex??0}/></div></div>
    </div>:<div className="rounded-2xl border border-dashed border-line bg-card p-12 text-center"><p className="font-display text-xl">Suelta un PDF aquí</p><p className="mt-2 text-sm text-muted">O usa Importar PDF.</p></div>):(images.length?<div className="grid gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div className="rounded-2xl border border-line bg-card p-4"><h2 className={heading}>{images.length} imágenes · orden de páginas</h2>
        <ol className="mt-3 max-h-96 space-y-2 overflow-y-auto">{images.map((image,i)=><li key={image.id} className={'flex items-center gap-2 rounded-lg border p-2 '+(currentImage?.id===image.id?'border-stamp bg-stamp/5':'border-line bg-well')}>
          <button type="button" className="min-w-0 flex-1 text-left" disabled={busy} onClick={()=>setImageId(image.id)}><span className="block truncate text-sm">{i+1}. {image.file.name}</span><span className="text-xs text-muted">{size(image.file.size)}</span></button>
          <button type="button" aria-label="Subir imagen" className={button} disabled={busy||i===0} onClick={()=>reorder(i,-1)}>↑</button><button type="button" aria-label="Bajar imagen" className={button} disabled={busy||i===images.length-1} onClick={()=>reorder(i,1)}>↓</button><button type="button" aria-label="Quitar imagen" className={button} disabled={busy} onClick={()=>onImages(images.filter(item=>item.id!==image.id))}>×</button>
        </li>)}</ol>
      </div><div className="rounded-2xl border border-line bg-card p-4"><h2 className={heading}>Vista de imagen</h2><div className="mt-3"><ImagePreview source={busy?undefined:currentImage}/></div></div>
    </div>:<div className="rounded-2xl border border-dashed border-line bg-card p-12 text-center"><p className="font-display text-xl">Suelta tus imágenes aquí</p><p className="mt-2 text-sm text-muted">PNG, JPEG, TIFF y WebP. Puedes añadir varias a la vez.</p></div>)}
    {busy&&progress&&<div className="rounded-2xl border border-line bg-well p-4" role="status"><div className="flex justify-between gap-2 text-sm"><span className="truncate">{progress.label}</span><span>{progress.done}/{progress.total}</span></div><div className="mt-3 h-2 overflow-hidden rounded-full bg-line"><div className="h-full bg-stamp" style={{width:(progress.total?100*progress.done/progress.total:0)+'%'}}/></div></div>}
    {!busy&&result&&<section className="space-y-3 rounded-2xl border border-line bg-card p-4"><div className="flex items-center justify-between"><h2 className="font-display text-xl">Resultado</h2><p className="text-xs text-muted">{result.files.length} archivo(s) · {size(result.files.reduce((n,f)=>n+f.bytes.length,0))}</p></div>
      <ol className="max-h-96 space-y-2 overflow-y-auto">{result.files.map(f=><li key={f.name} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-well p-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{f.name}</p><p className="text-xs text-muted">{f.width&&f.height?f.width+' × '+f.height+' px · ':''}{size(f.bytes.length)}</p></div><button type="button" className={button} onClick={()=>onDownload(f)}>Descargar</button></li>)}</ol>
      {result.mode==='images-pdf'&&result.files[0]&&<div className="border-t border-line pt-3"><div className="mb-3 flex items-center justify-between"><h2 className={heading}>Vista del PDF preparado</h2><div className="flex items-center gap-2"><button type="button" className={button} disabled={outputIndex===0} onClick={()=>setOutputIndex(n=>Math.max(0,n-1))}>‹</button><span className="text-xs text-muted">{Math.min(outputIndex,images.length-1)+1}/{images.length}</span><button type="button" className={button} disabled={outputIndex>=images.length-1} onClick={()=>setOutputIndex(n=>Math.min(images.length-1,n+1))}>›</button></div></div><PagePreview bytes={result.files[0].bytes} index={Math.min(outputIndex,Math.max(0,images.length-1))}/></div>}
    </section>}
  </section>
}
