import {useEffect,useState} from 'react'
import {loadPdf} from '../pdf/thumbs'
import type {CompressionResult,CompressionSettings} from '../pdf/compression'

const heading='text-[11px] font-semibold tracking-[0.12em] text-gold uppercase'
const button='rounded-lg border border-line bg-well px-3 py-1.5 text-sm hover:bg-raise disabled:opacity-40'
export type CompressionBundle=CompressionResult&{signature:string;source:Uint8Array}
export const defaultCompression:CompressionSettings={mode:'lossless',dpi:300,quality:.85}
const profiles=[
  {label:'Pantalla',dpi:96,quality:.70},
  {label:'Documento ligero',dpi:150,quality:.78},
  {label:'Impresión 300',dpi:300,quality:.85},
  {label:'Impresión 600',dpi:600,quality:.92},
  {label:'Impresión 1200',dpi:1200,quality:.95},
]
function size(n:number){
  if(n<1024)return n+' B'
  if(n<1024*1024)return (n/1024).toFixed(1)+' KB'
  return (n/(1024*1024)).toFixed(2)+' MB'
}
export function CompressionDesk({settings,onChange,busy,result,onApply}:{settings:CompressionSettings;onChange:(s:CompressionSettings)=>void;busy:boolean;result:CompressionBundle|null;onApply:()=>void}){
  return <div className="space-y-4">
    <section className="space-y-2">
      <h2 className={heading}>Modo de compresión</h2>
      {(['lossless','images','raster'] as const).map(mode=><button key={mode} type="button" disabled={busy} aria-pressed={settings.mode===mode} onClick={()=>onChange({...settings,mode,dpi:mode==='raster'&&!settings.dpi?300:settings.dpi})} className={'block w-full rounded-xl border p-3 text-left text-sm '+(settings.mode===mode?'border-stamp bg-stamp/10':'border-line bg-well')}>
        <span className="block font-medium">{mode==='lossless'?'Sin pérdida':mode==='images'?'Optimizar imágenes':'Rasterizar páginas · intensiva'}</span>
        <span className="mt-1 block text-xs text-muted">{mode==='lossless'?'Conserva los datos de los flujos.':mode==='images'?'Comprime imágenes compatibles; conserva texto y vectores.':'Convierte cada página visible en JPEG RGB. Pierde texto seleccionable y edición de objetos.'}</span>
      </button>)}
    </section>
    {settings.mode!=='lossless'&&<section className="space-y-3">
      <h2 className={heading}>Perfiles</h2>
      <div className="grid grid-cols-2 gap-2">
        {profiles.map(p=><button type="button" key={p.dpi} disabled={busy} aria-pressed={settings.dpi===p.dpi&&settings.quality===p.quality} onClick={()=>onChange({...settings,dpi:p.dpi,quality:p.quality})} className={'rounded-lg border px-2 py-2 text-xs '+(settings.dpi===p.dpi&&settings.quality===p.quality?'border-stamp bg-stamp/10 text-stamp':'border-line bg-well')}>{p.label}</button>)}
      </div>
      <label className="block text-xs text-muted">Resolución objetivo
        <select className="mt-1 w-full rounded-lg border border-line bg-well px-2 py-2 text-sm text-ink" disabled={busy} value={settings.dpi} onChange={e=>onChange({...settings,dpi:Number(e.target.value)})}>
          {(settings.mode==='raster'?[72,96,150,300,600,1200]:[0,72,96,150,300,600,1200]).map(n=><option key={n} value={n}>{n?n+' DPI':'Conservar dimensiones'}</option>)}
        </select>
      </label>
      <label className="block text-xs text-muted">Calidad JPEG (no es porcentaje de ahorro) <span className="float-right font-medium text-ink">{Math.round(settings.quality*100)}%</span>
        <input className="mt-2 w-full accent-stamp" type="range" min="10" max="100" step="1" disabled={busy} value={Math.round(settings.quality*100)} onChange={e=>onChange({...settings,quality:Number(e.target.value)/100})}/>
      </label>
      {settings.mode==='raster'?<p className="rounded-lg border border-note-line bg-note-bg p-3 text-xs text-note">Solo para copias visuales: convierte texto, vectores e imágenes a una sola imagen por página. Para documentos ilustrados, prueba 150 o 300 DPI antes de bajar a 72 DPI.</p>:<p className="text-xs text-muted">No se amplían imágenes. Se considera el mayor tamaño de colocación de cada imagen reutilizada. Las imágenes con máscaras, perfiles de color u otras estructuras no compatibles quedan intactas.</p>}
    </section>}
    <section className="border-t border-line pt-3">
      <h2 className={heading}>Copia de trabajo</h2>
      <p className="mt-2 text-xs text-muted">Preparar genera una copia descargable, sin cambiar el workspace. Si quieres seguir trabajando con ella, aplícala al historial.</p>
      <button type="button" className={'mt-3 w-full '+button} disabled={busy||!result||result.after>=result.before} onClick={onApply}>Aplicar al workspace</button>
    </section>
  </div>
}
function useComparePage(bytes:Uint8Array|null,page:number){
  const [shot,setShot]=useState<{source:Uint8Array;page:number;url:string}|null>(null)
  const [failure,setFailure]=useState<{source:Uint8Array;page:number;message:string}|null>(null)
  useEffect(()=>{
    if(!bytes)return
    let stopped=false,url:string|undefined
    const task=loadPdf(bytes)
    void(async()=>{
      try{
        const doc=await task.promise
        const sheet=await doc.getPage(page+1)
        const base=sheet.getViewport({scale:1})
        const viewport=sheet.getViewport({scale:Math.min(2,1100/Math.max(base.width,base.height))})
        const canvas=document.createElement('canvas')
        canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height)
        try{
          await sheet.render({canvas,viewport}).promise
          const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'))
          if(!blob)throw new Error('No se pudo mostrar la página.')
          if(stopped)return
          url=URL.createObjectURL(blob)
          setShot({source:bytes,page,url})
        }finally{canvas.width=0;canvas.height=0}
      }catch(e){if(!stopped)setFailure({source:bytes,page,message:e instanceof Error?e.message:String(e)})}
      finally{void task.destroy().catch(()=>{})}
    })()
    return()=>{stopped=true;if(url)URL.revokeObjectURL(url);void task.destroy().catch(()=>{})}
  },[bytes,page])
  return {url:bytes&&shot?.source===bytes&&shot.page===page?shot.url:null,error:bytes&&failure?.source===bytes&&failure.page===page?failure.message:null}
}
export function CompressionStage({result,busy,pageCount,sourceSize,progress}:{result:CompressionBundle|null;busy:boolean;pageCount:number;sourceSize:number;progress:string}){
  const [page,setPage]=useState(0)
  const current=Math.min(page,Math.max(0,pageCount-1))
  const before=useComparePage(result?.source??null,current)
  const after=useComparePage(result?.bytes??null,current)
  const saving=result?100*(result.before-result.after)/result.before:0
  return <section className="space-y-5">
    <header><h1 className="font-display text-3xl text-ink">Comprimir PDF</h1><p className="mt-1 text-sm text-muted">Elige un modo y un perfil para reducir el peso de una copia.</p></header>
    <div className="grid grid-cols-3 gap-3">
      {[['Antes',result?size(result.before):size(sourceSize)+' aprox.'],['Después',result?size(result.after):'—'],['Ahorro',result?saving.toFixed(1)+'%':'—']].map(([label,value])=><div key={label} className="rounded-2xl border border-line bg-card p-4"><p className={heading}>{label}</p><p className="mt-2 font-display text-2xl tabular-nums">{value}</p></div>)}
    </div>
    {busy?<p role="status" className="rounded-2xl border border-line bg-well p-5 text-sm text-muted">Comprimiendo localmente… {progress}</p>:result?<div className="space-y-3">
      <div className="h-2 overflow-hidden rounded-full bg-line"><div className="h-full bg-stamp" style={{width:100-saving+'%'}}/></div>
      <p className="text-sm text-muted">{result.rasterized?result.rasterized+' páginas rasterizadas':result.streams+' flujos optimizados sin pérdida · '+result.images+' imágenes optimizadas · '+result.skipped+' imágenes omitidas o sin ahorro.'}</p>
      {result.note&&<p className="rounded-xl border border-note-line bg-note-bg p-3 text-sm text-note">{result.note}</p>}
      <div className="flex items-center justify-between">
        <h2 className="font-display text-xl">Comparar páginas</h2>
        <div className="flex items-center gap-2">
          <button type="button" className={button} disabled={current===0} onClick={()=>setPage(current-1)} aria-label="Página anterior">‹</button>
          <span className="text-xs text-muted">{current+1} de {pageCount}</span>
          <button type="button" className={button} disabled={current>=pageCount-1} onClick={()=>setPage(current+1)} aria-label="Página siguiente">›</button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {[{label:'Antes',...before},{label:'Después',...after}].map(item=><div key={item.label} className="min-w-0 rounded-xl border border-line bg-card p-3">
          <p className="mb-2 text-center text-xs font-medium text-muted">{item.label}</p>
          {item.url?<img className="mx-auto max-h-[65vh] w-full object-contain shadow-sm" src={item.url} alt={item.label+' de comprimir, página '+(current+1)}/>:<p className="py-20 text-center text-xs text-muted">{item.error??'Cargando vista…'}</p>}
        </div>)}
      </div>
    </div>:<div className="rounded-2xl border border-line bg-well p-5 text-sm text-muted">Se conserva el PDF abierto. Usa Preparar PDF para calcular el ahorro real y comparar las páginas antes de descargar.</div>}
  </section>
}
