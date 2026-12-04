import {useId,useLayoutEffect,useRef,useState} from 'react'
import type {EditInspectionModel} from '../hooks/useEditInspection'
import type {Paragraph,ParagraphAlignment} from '../pdf/paragraph'

const button='rounded-lg border border-line bg-well px-3 py-2 text-sm hover:bg-raise disabled:opacity-40'
const input='mt-1 w-full rounded-lg border border-line bg-well px-3 py-2 text-sm text-ink'
const alignments:[ParagraphAlignment,string,string][]=[
  ['left','Izquierda','M3 5h18 M3 10h12 M3 15h18 M3 20h12'],
  ['center','Centrado','M3 5h18 M6 10h12 M3 15h18 M6 20h12'],
  ['right','Derecha','M3 5h18 M9 10h12 M3 15h18 M9 20h12'],
  ['justify','Justificado','M3 5h18 M3 10h18 M3 15h18 M3 20h12'],
]
export function ParagraphEditor({block,model,onFinish}:{block:Paragraph;model:EditInspectionModel;onFinish:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null),field=useRef<HTMLTextAreaElement>(null)
  const titleId=useId()
  const [text,setText]=useState(block.text)
  const [alignment,setAlignment]=useState(block.alignment)
  const [width,setWidth]=useState(String(Number(block.width.toFixed(2))))
  const [leading,setLeading]=useState(String(Number(block.leading.toFixed(2))))
  const [overlap,setOverlap]=useState(false)
  const [saving,setSaving]=useState(false)
  const [attempted,setAttempted]=useState(false)
  const lock=useRef(false)
  const valid=!!text.trim()&&text.length<=20000&&Number.isFinite(Number(width))&&Number(width)>=block.size&&Number(width)<=14400&&Number.isFinite(Number(leading))&&Number(leading)>=block.size*.6&&Number(leading)<=500
  useLayoutEffect(()=>{
    const d=dialog.current
    if(d&&!d.open)d.showModal()
    field.current?.focus({preventScroll:true})
    field.current?.setSelectionRange(0,0)
    return()=>{if(d?.open)d.close()}
  },[])
  async function apply(){
    if(lock.current||!valid)return
    lock.current=true;setSaving(true);setAttempted(true)
    try{
      const ok=await model.apply({kind:'paragraph',indices:block.indices,text,alignment,width:Number(width),leading:Number(leading),allowOverlap:overlap},'Editar párrafo')
      if(ok)onFinish()
    }finally{lock.current=false;setSaving(false)}
  }
  const source=model.preview?.objects.find(o=>o.index===block.dominant)
  const scale=Math.min(1.5,470/Math.max(Number(width)||block.width,1))
  const font=(source?.fontInfo?.family??source?.font??'').replace(/^[A-Z]{6}\+/,'').replace(/["\\]/g,'')
  const family=/mono|courier/i.test(font)?'monospace':/serif|times|georgia|cambria/i.test(font)?'serif':'Arial, sans-serif'
  return <dialog ref={dialog} aria-labelledby={titleId} className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[900px] overflow-y-auto rounded-2xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-black/45 backdrop:backdrop-blur-[2px]"
    onCancel={e=>{e.preventDefault();if(!lock.current)onFinish()}}
    onKeyDown={e=>{e.stopPropagation();if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();void apply()}}}>
    <div className="space-y-4 p-5 sm:p-6">
      <header><p className="text-[10px] font-semibold tracking-[.16em] text-gold uppercase">Document♥s · Editor</p><h2 id={titleId} className="font-display text-2xl">Editar párrafo</h2><p className="mt-1 text-sm text-muted">{block.indices.length} objetos de texto · El resto de la página permanece en su posición.</p></header>
      <div className="flex flex-wrap items-end gap-3">
        <div><p className="mb-1 text-xs text-muted">Alineación</p><div className="flex gap-1" role="group" aria-label="Alineación de párrafo">
          {alignments.map(([value,label,path])=><button type="button" title={label} aria-label={label} aria-pressed={alignment===value} disabled={saving} key={value} className={'grid h-10 w-10 place-items-center rounded-lg border '+(alignment===value?'border-stamp bg-stamp/10 text-stamp':'border-line bg-well')} onClick={()=>setAlignment(value)}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d={path}/></svg></button>)}
        </div></div>
        <label className="w-32 text-xs text-muted">Ancho (pt)<input className={input} type="number" min={block.size} max={14400} step=".5" value={width} disabled={saving} onChange={e=>setWidth(e.target.value)}/></label>
        <label className="w-32 text-xs text-muted">Interlineado (pt)<input className={input} type="number" min={block.size*.6} max={500} step=".5" value={leading} disabled={saving} onChange={e=>setLeading(e.target.value)}/></label>
        <button type="button" className={button} disabled={saving} onClick={()=>{setWidth(String(Number(block.width.toFixed(2))));setLeading(String(Number(block.leading.toFixed(2))));setAlignment(block.alignment)}}>Restablecer formato</button>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <label className="block min-w-0 text-xs font-medium text-muted">Texto del párrafo
          <textarea ref={field} value={text} disabled={saving} maxLength={20000} spellCheck={false} rows={11} className="mt-2 block min-h-48 w-full resize-y rounded-xl border border-line bg-well p-3 text-[15px] leading-relaxed text-ink outline-stamp" onChange={e=>setText(e.target.value)}/>
        </label>
        <section className="min-w-0"><p className="text-xs font-medium text-muted">Vista aproximada del flujo</p>
          <div className="mt-2 max-h-80 min-h-48 overflow-auto rounded-xl border border-line bg-well p-3">
            <div className="mx-auto max-w-full whitespace-pre-wrap break-words bg-white p-2 text-black shadow-sm" style={{boxSizing:'content-box',width:(Number(width)||block.width)*scale,fontSize:block.size*scale,lineHeight:(Number(leading)||block.leading)*scale,textAlign:alignment,fontFamily:family,color:source?.color??'#000000'}}>{text||' '}</div>
          </div>
          <p className="mt-2 text-xs text-muted">La vista es orientativa. Al aplicar se usan las métricas del motor PDF, con los estilos de las palabras conservadas cuando es posible.</p>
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
