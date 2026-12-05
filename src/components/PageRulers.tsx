import {useRef,type PointerEvent} from 'react'
import {moveMargin,POINTS_PER_CM,type PageMargins} from '../pdf/page-guides'

const thickness=24
export const RULER_THICKNESS=thickness
type Edge=keyof PageMargins
const names:Record<Edge,string>={left:'Margen izquierdo',right:'Margen derecho',top:'Margen superior',bottom:'Margen inferior'}
type Props={margins:PageMargins;onChange:(m:PageMargins)=>void;disabled:boolean;width:number;height:number;pageWidth:number;pageHeight:number}

function Ruler({vertical,length,points,margins,onChange,disabled}:{vertical:boolean;length:number;points:number;margins:PageMargins;onChange:(m:PageMargins)=>void;disabled:boolean}){
  const track=useRef<HTMLDivElement>(null)
  const initial=useRef<PageMargins|null>(null)
  const edges:Edge[]=vertical?['top','bottom']:['left','right']
  const cm=points/POINTS_PER_CM,pxPerCm=length/cm
  const step=pxPerCm>=35?.1:pxPerCm>=12?.5:1
  const labelStep=pxPerCm>=25?1:pxPerCm>=12?2:5
  const ticks=Array.from({length:Math.min(1000,Math.floor(cm/step)+1)},(_,i)=>i*step)
  function update(e:PointerEvent<HTMLButtonElement>,edge:Edge){
    if(!track.current)return
    const r=track.current.getBoundingClientRect()
    const fraction=vertical?(e.clientY-r.top)/r.height:(e.clientX-r.left)/r.width
    onChange(moveMargin(margins,edge,fraction))
  }
  return <div ref={track} data-editor-control onPointerDown={e=>e.stopPropagation()} className="absolute border border-line bg-card text-muted" style={vertical?{left:0,top:thickness,width:thickness,height:length}:{left:thickness,top:0,width:length,height:thickness}} aria-label={vertical?'Regla vertical (cm)':'Regla horizontal (cm)'}>
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0" width="100%" height="100%" viewBox={vertical?'0 0 '+thickness+' '+length:'0 0 '+length+' '+thickness} preserveAspectRatio="none">
      {vertical?<rect x="0" y={margins.top*length} width={thickness} height={(margins.bottom-margins.top)*length} fill="currentColor" opacity=".09"/>:<rect x={margins.left*length} y="0" width={(margins.right-margins.left)*length} height={thickness} fill="currentColor" opacity=".09"/>}
      {ticks.map((value,i)=>{
        const position=value/cm*length,major=Math.abs(value/labelStep-Math.round(value/labelStep))<1e-6,half=Math.abs(value*2-Math.round(value*2))<1e-6
        const size=major?9:half?6:3
        return <g key={i}>{vertical?<line x1={thickness-size} x2={thickness} y1={position} y2={position} stroke="currentColor" strokeWidth=".65"/>:<line x1={position} x2={position} y1={thickness-size} y2={thickness} stroke="currentColor" strokeWidth=".65"/>}
          {major&&position<length-8&&(vertical?<text x="4" y={position+9} fontSize="8" fill="currentColor">{Math.round(value)}</text>:<text x={position+2} y="10" fontSize="8" fill="currentColor">{Math.round(value)}</text>)}</g>
      })}
    </svg>
    {edges.map(edge=><button key={edge} type="button" role="slider" aria-label={names[edge]} aria-valuemin={0} aria-valuemax={Number(cm.toFixed(2))} aria-valuenow={Number((margins[edge]*cm).toFixed(2))} aria-valuetext={(margins[edge]*cm).toFixed(2)+' cm'} title={names[edge]+' · '+(margins[edge]*cm).toFixed(2)+' cm'} disabled={disabled}
      className={'absolute z-20 grid place-items-center text-stamp focus-visible:outline-2 focus-visible:outline-stamp disabled:opacity-40 '+(vertical?'cursor-ns-resize':'cursor-ew-resize')}
      style={vertical?{left:0,top:margins[edge]*100+'%',width:thickness,height:14,transform:'translateY(-50%)',touchAction:'none'}:{top:0,left:margins[edge]*100+'%',width:14,height:thickness,transform:'translateX(-50%)',touchAction:'none'}}
      onPointerDown={e=>{if(e.button!==0)return;e.preventDefault();e.stopPropagation();initial.current=margins;e.currentTarget.setPointerCapture(e.pointerId)}}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))update(e,edge)}}
      onPointerUp={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)){update(e,edge);initial.current=null;e.currentTarget.releasePointerCapture(e.pointerId)}}}
      onPointerCancel={e=>{if(initial.current)onChange(initial.current);initial.current=null;if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)}}
      onLostPointerCapture={()=>{if(initial.current){onChange(initial.current);initial.current=null}}}
      onKeyDown={e=>{
        const direction=vertical?(e.key==='ArrowUp'?-1:e.key==='ArrowDown'?1:0):(e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0)
        if(!direction)return;e.preventDefault();e.stopPropagation();onChange(moveMargin(margins,edge,margins[edge]+direction*(e.shiftKey?.5:.1)/cm))
      }}>
      <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" className={vertical?'rotate-[-90deg]':''}><path d="M1 1h10L6 11z" fill="currentColor" stroke="white" strokeWidth=".6"/></svg>
    </button>)}
  </div>
}
export function PageRulers({width,height,pageWidth,pageHeight,margins,onChange,disabled}:Props){
  return <>
    <div className="absolute left-0 top-0 grid h-6 w-6 place-items-center border border-line bg-well text-[8px] text-muted" title="Centímetros">cm</div>
    <Ruler vertical={false} length={width} points={pageWidth} margins={margins} onChange={onChange} disabled={disabled}/>
    <Ruler vertical length={height} points={pageHeight} margins={margins} onChange={onChange} disabled={disabled}/>
  </>
}
export function MarginGuides({margins}:{margins:PageMargins}){
  return <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10">
    <div className="absolute inset-y-0 border-l border-dashed border-stamp/40" style={{left:margins.left*100+'%'}}/>
    <div className="absolute inset-y-0 border-l border-dashed border-stamp/40" style={{left:margins.right*100+'%'}}/>
    <div className="absolute inset-x-0 border-t border-dashed border-stamp/40" style={{top:margins.top*100+'%'}}/>
    <div className="absolute inset-x-0 border-t border-dashed border-stamp/40" style={{top:margins.bottom*100+'%'}}/>
  </div>
}
