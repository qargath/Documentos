import {useId,useLayoutEffect,useRef} from 'react'

export type Confirmation={
  title:string
  message:string
  detail?:string
  confirmLabel:string
  onConfirm:()=>void
}
export type RequestConfirmation=(request:Confirmation)=>void

// The native dialog element provides the top layer, focus containment and
// inert background. Its entire visible content belongs to Document♥s.
export function ConfirmDialog({request,onDecision}:{request:Confirmation;onDecision:(confirmed:boolean)=>void}){
  const ref=useRef<HTMLDialogElement>(null)
  const cancelRef=useRef<HTMLButtonElement>(null)
  const titleId=useId(),descriptionId=useId()
  useLayoutEffect(()=>{
    const dialog=ref.current
    if(!dialog)return
    if(!dialog.open)dialog.showModal()
    cancelRef.current?.focus({preventScroll:true})
    return()=>{if(dialog.open)dialog.close()}
  },[])
  return <dialog
    ref={ref}
    aria-labelledby={titleId}
    aria-describedby={descriptionId}
    className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[480px] overflow-y-auto rounded-2xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-black/45 backdrop:backdrop-blur-[2px]"
    onCancel={event=>{event.preventDefault();event.stopPropagation();onDecision(false)}}
    onKeyDown={event=>event.stopPropagation()}
  >
    <div className="p-6 sm:p-7">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-note-line bg-note-bg text-note" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M10.3 4.4 2.5 18a1.9 1.9 0 0 0 1.7 2.8h15.6a1.9 1.9 0 0 0 1.7-2.8L13.7 4.4a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4.5M12 17h.01"/></svg>
        </span>
        <div><p className="text-[10px] font-semibold tracking-[0.16em] text-gold uppercase">Document♥s</p><h2 id={titleId} className="font-display text-2xl leading-tight">{request.title}</h2></div>
      </div>
      <div id={descriptionId} className="space-y-3 text-sm leading-relaxed">
        <p className="text-muted">{request.message}</p>
        {request.detail&&<p className="rounded-xl border border-note-line bg-note-bg px-4 py-3 text-note">{request.detail}</p>}
      </div>
      <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-line pt-4">
        <button ref={cancelRef} type="button" className="rounded-xl border border-line bg-well px-4 py-2.5 text-sm font-semibold hover:bg-raise focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stamp" onClick={()=>onDecision(false)}>Cancelar</button>
        <button type="button" className="rounded-xl bg-stamp px-4 py-2.5 text-sm font-semibold text-white hover:bg-stamp-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stamp" onClick={()=>onDecision(true)}>{request.confirmLabel}</button>
      </div>
    </div>
  </dialog>
}
