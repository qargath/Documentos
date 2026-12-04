import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { EditInspectionModel, VisualObject } from '../hooks/useEditInspection'

type Props={
  object:VisualObject
  caret:number
  pageWidth:number
  pageHeight:number
  viewportWidth:number
  model:EditInspectionModel
  onFinish:(committed?:boolean)=>void
}

// A native single-line input is positioned on the selected PDF text object's baseline.
// The background image is rendered from a disposable PDF with just that object removed.
export function InlineTextEditor({object,caret,pageWidth,pageHeight,viewportWidth,model,onFinish}:Props) {
  const input=useRef<HTMLInputElement>(null)
  const initial=object.text??''
  const [text,setText]=useState(initial)
  const [background,setBackground]=useState<string|null>(null)
  const [font,setFont]=useState<string|null>(null)
  const [previewError,setPreviewError]=useState('')
  const [saving,setSaving]=useState(false)
  const finished=useRef(false)
  const committing=useRef(false)
  const latest=useRef({model,onFinish})
  latest.current={model,onFinish}
  const originalCaret=useRef(caret)
  const [fontMetrics,setFontMetrics]=useState({ascent:.8,descent:.2,width:1,scale:1})
  const name=(object.font??'').replace(/^[A-Z]{6}\+/,'').replace(/["\\]/g,'')
  const weight= /heavy|black|extrabold/i.test(name)?900:/bold/i.test(name)?700:400
  const style=/italic|oblique/i.test(name)?'italic':'normal'
  const fallback=name?'"'+name+'", "'+name.replace(/[-,].*$/,'')+'", sans-serif':'sans-serif'
  const family=font?'"'+font+'"':fallback
  const px=Math.max(1,(object.fontPixels??object.size??12)*pageWidth/viewportWidth)
  const [left,top,w,h]=object.rect
  const x=(object.baseline?.[0]??left)*pageWidth
  const y=(object.baseline?.[1]??(top+h))*pageHeight
  const initialWidth=Math.max(1,(left+w)*pageWidth-x)
  useLayoutEffect(()=>{
    const el=input.current
    if(el){el.focus({preventScroll:true});el.setSelectionRange(originalCaret.current,originalCaret.current)}
  },[])
  useLayoutEffect(()=>{
    const ctx=document.createElement('canvas').getContext('2d')
    if(!ctx)return
    ctx.font=(font?'normal 400':style+' '+weight)+' '+px+'px '+family
    const m=ctx.measureText(initial)
    const ascent=m.fontBoundingBoxAscent||px*.8,descent=m.fontBoundingBoxDescent||px*.2
    const measured=Math.max(m.width,1)
    // Match the original line's advance/visible width without forcing a fixed-size box.
    const scale=Math.max(.2,Math.min(5,initialWidth/measured))
    setFontMetrics({ascent:ascent/px,descent:descent/px,width:ctx.measureText(text||' ').width,scale})
  },[font,family,style,weight,px,initial,text,initialWidth])
  useEffect(()=>{
    const ctrl=new AbortController()
    let url:string|undefined
    let face:FontFace|undefined
    let disposed=false
    void latest.current.model.draftBackground(object.index,ctrl.signal).then(async result=>{
      if(disposed)return
      url=URL.createObjectURL(result.blob)
      const image=new Image()
      image.src=url
      await image.decode()
      if(disposed)return
      setBackground(url)
      if(result.fontData?.byteLength) {
        try {
          const family='DocumentosDraft-'+crypto.randomUUID()
          const buffer=new Uint8Array(result.fontData).buffer
          face=new FontFace(family,buffer)
          await face.load()
          if(disposed)return
          document.fonts.add(face)
          setFont(family)
        } catch { /* Not every embedded PDF font program can be loaded by a browser. */ }
      }
    }).catch(error=>{if(!disposed)setPreviewError(error instanceof Error?error.message:String(error))})
    return ()=>{
      disposed=true;ctrl.abort()
      if(url)URL.revokeObjectURL(url)
      if(face)document.fonts.delete(face)
    }
  },[object.index])

  function cancel() {
    if(committing.current||finished.current)return
    finished.current=true
    latest.current.onFinish()
  }
  async function commit() {
    if(committing.current||finished.current)return
    if(text===initial){cancel();return}
    committing.current=true;setSaving(true)
    const ok=await latest.current.model.apply(text.trim()?{kind:'text',index:object.index,text}:{kind:'delete',index:object.index},text.trim()?'Modificar texto':'Eliminar texto')
    committing.current=false
    if(ok){finished.current=true;latest.current.onFinish(true)}
    else{setSaving(false);requestAnimationFrame(()=>input.current?.focus({preventScroll:true}))}
  }
  const ascent=fontMetrics.ascent*px,descent=fontMetrics.descent*px
  const lineHeight=ascent+descent
  const scale=fontMetrics.scale
  const inputWidth=Math.max(initialWidth/scale,fontMetrics.width+px*.65,px)
  return <>
    {background&&<img src={background} alt="" aria-hidden="true" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full select-none"/>}
    <input
      ref={input}
      aria-label="Editar texto en la página"
      value={text}
      readOnly={saving}
      spellCheck={false}
      autoComplete="off"
      className="absolute z-20 border-0 bg-transparent p-0 outline-none selection:bg-stamp/25"
      style={{
        left:x,top:y-ascent,width:inputWidth,height:lineHeight,lineHeight:lineHeight+'px',
        fontFamily:family,fontSize:px,fontWeight:font?400:weight,fontStyle:font?'normal':style,
        transform:'scaleX('+scale+')',transformOrigin:'left center',borderRadius:0,
        color:background?(object.color??'#000000'):'transparent',caretColor:object.color??'#c4512c',
        boxShadow:'0 0 0 1px #c4512c',whiteSpace:'pre',
      }}
      onPointerDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}
      onChange={e=>setText(e.target.value)}
      onKeyDown={e=>{
        e.stopPropagation()
        if(e.nativeEvent.isComposing)return
        if(e.key==='Escape'){e.preventDefault();cancel()}
        else if(e.key==='Enter'){e.preventDefault();void commit()}
      }}
      onBlur={()=>{if(!finished.current)void commit()}}
    />
    <div className="pointer-events-none absolute bottom-2 left-2 z-30 max-w-[90%] rounded-lg border border-line bg-card px-2 py-1 text-xs text-ink" role="status">
      {saving?'Aplicando texto…':previewError?'Vista temporal no disponible; Enter aplica el cambio nativo. Escape cancela.':!background?'Preparando vista de edición…':'Enter confirma · Escape cancela'+(font?'':' · tipografía de vista aproximada')}
    </div>
  </>
}
