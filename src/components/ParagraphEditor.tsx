import {useEffect,useId,useLayoutEffect,useRef,useState} from 'react'
import type {EditInspectionModel} from '../hooks/useEditInspection'
import type {Paragraph,ParagraphAlignment,ParagraphEdit} from '../pdf/paragraph'
import {POINTS_PER_CM} from '../pdf/page-guides'
import {RasterSurface} from './RasterSurface'

const button='rounded-lg border border-line bg-well px-3 py-2 text-sm hover:bg-raise disabled:opacity-40'
const input='mt-1 w-full rounded-lg border border-line bg-well px-3 py-2 text-sm text-ink'
const alignments:[ParagraphAlignment,string,string][]=[
  ['left','Izquierda','M3 5h18 M3 10h12 M3 15h18 M3 20h12'],
  ['center','Centrado','M3 5h18 M6 10h12 M3 15h18 M6 20h12'],
  ['right','Derecha','M3 5h18 M9 10h12 M3 15h18 M9 20h12'],
  ['justify','Justificado','M3 5h18 M3 10h18 M3 15h18 M3 20h12'],
]
export function ParagraphEditor({block,model,onFinish,marginBox}:{block:Paragraph;model:EditInspectionModel;onFinish:()=>void;marginBox?:{left:number;width:number}}){
  const dialog=useRef<HTMLDialogElement>(null),field=useRef<HTMLTextAreaElement>(null)
  const titleId=useId()
  const [text,setText]=useState(block.text)
  const [alignment,setAlignment]=useState(block.alignment)
  const [width,setWidth]=useState(String(block.width))
  const [left,setLeft]=useState(block.left)
  const [leading,setLeading]=useState(String(Number(block.leading.toFixed(2))))
  const [overlap,setOverlap]=useState(false)
  const [saving,setSaving]=useState(false)
  const [attempted,setAttempted]=useState(false)
  const lock=useRef(false)
  const latest=useRef(model);latest.current=model
  const previewAbort=useRef<AbortController|null>(null)
  const [rendered,setRendered]=useState<{key:string;raster:ImageData;font?:string}|null>(null)
  const [previewFailure,setPreviewFailure]=useState<{key:string;message:string}|null>(null)
  const frameId=model.preview?.frameId
  const previewKey=JSON.stringify([frameId,text,alignment,width,left,leading,overlap])
  const valid=!!text.trim()&&text.length<=20000&&Number.isFinite(Number(width))&&Number(width)>=block.size&&Number(width)<=14400&&Number.isFinite(Number(leading))&&Number(leading)>=block.size*.6&&Number(leading)<=500
  useLayoutEffect(()=>{
    const d=dialog.current
    if(d&&!d.open)d.showModal()
    field.current?.focus({preventScroll:true})
    field.current?.setSelectionRange(0,0)
    return()=>{if(d?.open)d.close()}
  },[])
  function action():ParagraphEdit{
    return {kind:'paragraph',indices:block.indices,text,alignment,width:Number(width),left,leading:Number(leading),allowOverlap:overlap,region:block.region}
  }
  useEffect(()=>{
    if(!valid||saving||!frameId)return
    const ctrl=new AbortController()
    previewAbort.current=ctrl
    const request:ParagraphEdit={kind:'paragraph',indices:block.indices,text,alignment,width:Number(width),left,leading:Number(leading),allowOverlap:overlap,region:block.region}
    // Debounce typing. Cancel outdated work, and keep the last completed
    // image visible until its successor is ready.
    const timer=window.setTimeout(()=>{
      if(ctrl.signal.aborted)return
      setPreviewFailure(null)
      void latest.current.previewParagraph(request,ctrl.signal).then(result=>{
        if(!ctrl.signal.aborted)setRendered({key:previewKey,...result})
      }).catch(error=>{
        if(!ctrl.signal.aborted)setPreviewFailure({key:previewKey,message:error instanceof Error?error.message:String(error)})
      })
    },350)
    return()=>{window.clearTimeout(timer);ctrl.abort();if(previewAbort.current===ctrl)previewAbort.current=null}
  },[valid,saving,frameId,previewKey,block.indices,block.region,text,alignment,width,left,leading,overlap])
  async function apply(){
    if(lock.current||!valid)return
    lock.current=true;previewAbort.current?.abort();setSaving(true);setAttempted(true)
    try{
      const ok=await model.apply(action(),'Editar párrafo')
      if(ok)onFinish()
    }finally{lock.current=false;setSaving(false)}
  }
  const failure=previewFailure?.key===previewKey?previewFailure.message:null
  const fresh=rendered?.key===previewKey
  const pending=valid&&!fresh&&!failure
  return <dialog ref={dialog} aria-labelledby={titleId} className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[900px] overflow-y-auto rounded-2xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-black/45 backdrop:backdrop-blur-[2px]"
    onCancel={e=>{e.preventDefault();if(!lock.current)onFinish()}}
    onKeyDown={e=>{e.stopPropagation();if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();void apply()}}}>
    <div className="space-y-4 p-5 sm:p-6">
      <header><p className="text-[10px] font-semibold tracking-[.16em] text-gold uppercase">Document♥s · Editor</p><h2 id={titleId} className="font-display text-2xl">Editar párrafo</h2><p className="mt-1 text-sm text-muted">{block.indices.length} objetos de texto · Ajusta el ancho con los tiradores del lienzo. El resto de la página permanece en su posición.</p></header>
      <div className="flex flex-wrap items-end gap-3">
        <div><p className="mb-1 text-xs text-muted">Alineación</p><div className="flex gap-1" role="group" aria-label="Alineación de párrafo">
          {alignments.map(([value,label,path])=><button type="button" title={label} aria-label={label} aria-pressed={alignment===value} disabled={saving} key={value} className={'grid h-10 w-10 place-items-center rounded-lg border '+(alignment===value?'border-stamp bg-stamp/10 text-stamp':'border-line bg-well')} onClick={()=>setAlignment(value)}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d={path}/></svg></button>)}
        </div></div>
        <div><p className="mb-1 text-xs text-muted">Ancho de la caja</p><div className="flex items-center gap-2"><span className="rounded-lg border border-line bg-well px-3 py-2 text-sm tabular-nums">{(Number(width)/POINTS_PER_CM).toFixed(2)} cm</span>{marginBox&&<button type="button" className={button} disabled={saving} onClick={()=>{setLeft(marginBox.left);setWidth(String(marginBox.width))}}>Usar márgenes</button>}</div></div>
        <label className="w-32 text-xs text-muted">Interlineado (pt)<input className={input} type="number" min={block.size*.6} max={500} step=".5" value={leading} disabled={saving} onChange={e=>setLeading(e.target.value)}/></label>
        <button type="button" className={button} disabled={saving} onClick={()=>{setLeft(block.left);setWidth(String(block.width));setLeading(String(Number(block.leading.toFixed(2))));setAlignment(block.alignment)}}>Restablecer formato</button>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <label className="block min-w-0 text-xs font-medium text-muted">Texto del párrafo
          <textarea ref={field} value={text} disabled={saving} maxLength={20000} spellCheck={false} rows={11} className="mt-2 block min-h-48 w-full resize-y rounded-xl border border-line bg-well p-3 text-[15px] leading-relaxed text-ink outline-stamp" onChange={e=>setText(e.target.value)}/>
        </label>
        <section className="min-w-0">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-xs font-medium text-muted">Vista previa del PDF</p>
            <span className="text-[11px] text-muted" role="status">{!valid?'Revisa los valores':saving?'Aplicando…':failure?'Vista anterior':pending?'Componiendo…':'Actualizada'}</span>
          </div>
          <div className="mt-2 max-h-80 min-h-48 overflow-y-auto overflow-x-hidden rounded-xl border border-line bg-well p-3" aria-busy={pending}>
            {rendered?<div className="relative mx-auto w-full bg-white shadow-sm" style={{maxWidth:rendered.raster.width,aspectRatio:rendered.raster.width/rendered.raster.height}}>
              <RasterSurface frame={rendered.raster} label={fresh?'Párrafo compuesto en PDF':'Última vista previa disponible'}/>
            </div>:<p className="py-12 text-center text-sm text-muted">{failure?'No hay una vista previa disponible.':valid?'Componiendo el párrafo…':'Introduce texto y formato válidos.'}</p>}
          </div>
          {failure?<p role="alert" className="mt-2 text-xs text-note">{failure}</p>:fresh&&rendered?.font?<p className="mt-2 text-xs text-muted">Fuente alternativa: {rendered.font}</p>:<p className="mt-2 text-xs text-muted">{fresh?'Compuesta por el mismo motor que aplica la edición.':'La vista se actualiza al dejar de escribir.'}</p>}
        </section>
      </div>
      <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={overlap} disabled={saving} className="accent-stamp" onChange={e=>setOverlap(e.target.checked)}/>Permitir que el nuevo párrafo se superponga a otros elementos</label>
      {attempted&&model.editError&&<p role="alert" className="rounded-xl border border-note-line bg-note-bg p-3 text-sm text-note">{model.editError}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="text-xs text-muted">Ctrl + Enter aplica · Escape cancela · Ctrl + Z deshace después de aplicar</p>
        <div className="flex gap-2"><button type="button" className={button} disabled={saving} onClick={onFinish}>Cancelar</button><button type="button" disabled={!valid||saving} className="rounded-xl bg-stamp px-4 py-2 text-sm font-semibold text-white disabled:opacity-40" onClick={()=>void apply()}>{saving?'Recomponiendo…':'Aplicar párrafo'}</button></div>
      </div>
    </div>
  </dialog>
}
