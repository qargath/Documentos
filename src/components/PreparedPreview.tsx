import {useEffect,useState} from 'react'
import {loadPdf,renderThumb} from '../pdf/thumbs'

export function PreparedPreview({bytes,count,busy}:{bytes:Uint8Array;count:number;busy:boolean}){
  const [open,setOpen]=useState(false)
  const [page,setPage]=useState(0)
  const [shot,setShot]=useState<{bytes:Uint8Array;page:number;url:string}|null>(null)
  const [error,setError]=useState<{bytes:Uint8Array;page:number;message:string}|null>(null)
  const current=Math.min(page,Math.max(0,count-1))
  useEffect(()=>{
    if(!open||busy)return
    let cancelled=false,url:string|undefined,closed=false
    const task=loadPdf(bytes)
    const close=()=>{if(!closed){closed=true;void task.destroy().catch(()=>{})}}
    void(async()=>{
      try{
        const pdf=await task.promise
        const preview=await renderThumb(pdf,current+1)
        if(cancelled){URL.revokeObjectURL(preview.url);return}
        url=preview.url;setShot({bytes,page:current,url})
      }catch(e){if(!cancelled)setError({bytes,page:current,message:e instanceof Error?e.message:String(e)})}
      finally{close()}
    })()
    return()=>{cancelled=true;if(url)URL.revokeObjectURL(url);close()}
  },[open,bytes,current,busy])
  const preview=!busy&&shot?.bytes===bytes&&shot.page===current?shot.url:null
  const failure=error?.bytes===bytes&&error.page===current?error.message:null
  const button='rounded-lg border border-line bg-well px-3 py-1.5 text-sm disabled:opacity-40'
  return <section className="rounded-3xl border border-line bg-card p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="font-display text-xl">PDF preparado</h3><p className="mt-1 text-sm text-muted">{count} páginas · Listo para descargar. Tu documento de trabajo permanece intacto.</p></div>
      <button type="button" className={button} disabled={busy} onClick={()=>{setShot(null);setError(null);setOpen(!open)}}>{open?'Cerrar vista de la copia':'Ver copia preparada'}</button>
    </div>
    {open&&<div className="mt-4 space-y-3">
      <div className="flex items-center justify-center gap-3">
        <button type="button" className={button} disabled={busy||current===0} onClick={()=>setPage(current-1)}>‹</button>
        <span className="text-sm text-muted">{current+1} de {count}</span>
        <button type="button" className={button} disabled={busy||current>=count-1} onClick={()=>setPage(current+1)}>›</button>
      </div>
      {preview?<img src={preview} alt={'Página '+(current+1)+' del PDF preparado'} className="mx-auto max-h-[65vh] max-w-full object-contain"/>:<p role="status" className="py-8 text-center text-sm text-muted">{failure?'No se pudo mostrar la copia: '+failure:'Cargando página…'}</p>}
    </div>}
  </section>
}
