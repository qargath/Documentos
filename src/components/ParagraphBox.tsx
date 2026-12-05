import {useEffect,useRef,useState,type PointerEvent} from 'react'
import {resizeTextBox,POINTS_PER_CM,type HorizontalBox,type PageMargins} from '../pdf/page-guides'

type Props={box:HorizontalBox;top:number;bottom:number;margins:PageMargins;pageWidth:number;displayWidth:number;minWidth:number;disabled:boolean;onStart:()=>void;onCancel:()=>void;onResize:(box:HorizontalBox)=>void}
export function ParagraphBox({box,top,bottom,margins,pageWidth,displayWidth,minWidth,disabled,onStart,onCancel,onResize}:Props){
  const drag=useRef<{edge:'left'|'right';pid:number;target:HTMLButtonElement;start:number;box:HorizontalBox;latest:HorizontalBox}|null>(null)
  const [ghost,setGhost]=useState<HorizontalBox|null>(null)
  const latest=useRef({onCancel});latest.current={onCancel}
  const visible=ghost??box
  function cancel(){
    const d=drag.current
    if(!d)return
    drag.current=null;setGhost(null)
    if(d.target.hasPointerCapture(d.pid))d.target.releasePointerCapture(d.pid)
    latest.current.onCancel()
  }
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{if(drag.current&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();cancel()}}
    window.addEventListener('keydown',key,true)
    window.addEventListener('blur',cancel)
    return()=>{window.removeEventListener('keydown',key,true);window.removeEventListener('blur',cancel);if(drag.current){drag.current=null;latest.current.onCancel()}}
  },[])
  function calculate(e:PointerEvent<HTMLButtonElement>){
    const d=drag.current
    if(!d||d.pid!==e.pointerId)return null
    const value=d.box[d.edge]+(e.clientX-d.start)/Math.max(displayWidth,1)
    return resizeTextBox(d.box,d.edge,value,margins,minWidth,7/Math.max(displayWidth,1))
  }
  return <div aria-hidden={false} className="pointer-events-none absolute z-30 border border-stamp" style={{left:visible.left*100+'%',width:Math.max(.001,visible.right-visible.left)*100+'%',top:top*100+'%',height:Math.max(.012,bottom-top)*100+'%',borderStyle:ghost?'dashed':'solid'}}>
    {ghost&&<span className="absolute -top-6 right-0 whitespace-nowrap rounded bg-stamp px-2 py-0.5 text-xs text-white">{((visible.right-visible.left)*pageWidth/POINTS_PER_CM).toFixed(2)} cm</span>}
    {(['left','right'] as const).map(edge=><button key={edge} data-editor-control type="button" aria-label={edge==='left'?'Ajustar límite izquierdo del párrafo':'Ajustar límite derecho del párrafo'} title="Arrastra para ajustar el ancho sin escalar el texto" disabled={disabled&&!ghost}
      className="pointer-events-auto absolute top-1/2 h-7 w-3 cursor-ew-resize rounded-sm border border-white bg-stamp shadow focus-visible:outline-2 focus-visible:outline-stamp disabled:opacity-40"
      style={{[edge]:0,transform:'translate('+ (edge==='left'?'-50%':'50%')+', -50%)',touchAction:'none'}}
      onPointerDown={e=>{
        if(disabled||e.button!==0||drag.current)return
        e.preventDefault();e.stopPropagation()
        drag.current={edge,pid:e.pointerId,target:e.currentTarget,start:e.clientX,box,latest:box}
        e.currentTarget.setPointerCapture(e.pointerId);setGhost(box);onStart()
      }}
      onPointerMove={e=>{const next=calculate(e);if(next&&drag.current){drag.current.latest=next;setGhost(next)}}}
      onPointerUp={e=>{
        const d=drag.current;if(!d||d.pid!==e.pointerId)return
        const next=calculate(e)??d.latest
        drag.current=null;setGhost(null)
        if(d.target.hasPointerCapture(d.pid))d.target.releasePointerCapture(d.pid)
        if(Math.abs(next.left-box.left)+Math.abs(next.right-box.right)<.0001)onCancel()
        else onResize(next)
      }}
      onPointerCancel={cancel} onLostPointerCapture={cancel}
      onKeyDown={e=>{
        if(disabled||e.repeat||e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return
        e.preventDefault();e.stopPropagation()
        const delta=(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?.5:.1)*POINTS_PER_CM/pageWidth
        const next=resizeTextBox(box,edge,box[edge]+delta,margins,minWidth,0)
        onResize(next)
      }}/>
    )}
  </div>
}
