import { useEffect, useMemo, useRef, useState, type PointerEvent, type MouseEvent } from 'react'
import { fontPermissionLabel, permitsFontEditing } from '../pdf/font-policy'
import { RasterSurface } from './RasterSurface'
import { InlineTextEditor } from './InlineTextEditor'
import { ParagraphEditor } from './ParagraphEditor'
import {PageRulers,MarginGuides,RULER_THICKNESS} from './PageRulers'
import {ParagraphBox} from './ParagraphBox'
import {horizontalPdfAxis,POINTS_PER_CM,type HorizontalBox} from '../pdf/page-guides'
import { detectParagraph, describeParagraph, type Paragraph } from '../pdf/paragraph'
import { caretFromGlyphs, viewportDelta, dragMotion, toggleObjectSelection, type DragMotion } from '../pdf/edit-geometry'
import type { VisualObject, EditInspectionModel } from '../hooks/useEditInspection'
import { idsInside, marqueeSelection, type Rect } from '../marquee'
import { actionIcons, Icon } from './icons'

const types: Record<number, string> = { 1: 'Texto', 2: 'Trazado', 3: 'Imagen', 4: 'Sombreado', 5: 'Grupo' }
const button = 'rounded-lg border border-line bg-card px-3 py-1.5 text-sm hover:bg-raise disabled:opacity-40'
const heading = 'text-[11px] font-semibold tracking-[0.12em] text-gold uppercase'

export function EditStage({ model, pageCount, busy, canDelete, onDelete }: { model: EditInspectionModel; pageCount: number; busy: boolean; canDelete:boolean; onDelete:()=>void }) {
  const { preview, error, loading, pageIndex, move, zoom, setZoom, selectedIndices, select, setSelection } = model
  const objectBusy=busy||!model.ready
  const scroll = useRef<HTMLDivElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const drag = useRef<{index:number;indices:number[];x:number;y:number;pid:number;url:string;target:HTMLButtonElement;lastX:number;lastY:number;copy:boolean}|null>(null)
  const [offset,setOffset]=useState<({indices:number[]}&DragMotion)|null>(null)
  const band=useRef<{pid:number;x:number;y:number;base:number[];additive:boolean;active:boolean;target:HTMLDivElement;url:string}|null>(null)
  const [bandRect,setBandRect]=useState<Rect|null>(null)
  const latest=useRef(model);latest.current=model
  const [available, setAvailable] = useState(600)
  const [draft,setDraft]=useState<{url:string;object:VisualObject;caret:number}|null>(null)
  const [paragraphMode,setParagraphMode]=useState(false)
  const [showRulers,setShowRulers]=useState(true)
  const [paragraphDraft,setParagraphDraft]=useState<{url:string;block:Paragraph}|null>(null)
  const activeParagraph=paragraphDraft&&paragraphDraft.url===preview?.frameId?paragraphDraft:null
  useEffect(()=>{if(paragraphDraft&&paragraphDraft.url!==preview?.frameId){setParagraphDraft(null);model.setDrafting(false)}},[paragraphDraft,preview?.frameId,model.setDrafting])
  const activeDraft=draft&&draft.url===preview?.frameId?draft:null
  useEffect(()=>{ if(draft&&(draft.url!==preview?.frameId||(!model.ready&&!!error))) {setDraft(null);model.setDrafting(false)} },[draft,preview?.frameId,model.ready,error,model.setDrafting])
  useEffect(() => {
    const element = scroll.current
    if (!element) return
    const observer = new ResizeObserver(entries => {
      const size = entries[0]?.contentRect
      if (size) setAvailable(Math.max(120, size.width - 32))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const rulerSpace=showRulers&&model.margins?RULER_THICKNESS:0
  const width = preview ? Math.min(Math.max(100,available-rulerSpace), preview.width * 96 / 72) * zoom / 100 : 0
  const height=preview?width*preview.height/preview.width:0
  const axis=preview?horizontalPdfAxis(preview.transform,preview.width):null
  const margins=model.margins
  const marginBox=axis&&margins?{left:axis.toPdf(margins.left),width:axis.toPdf(margins.right)-axis.toPdf(margins.left)}:undefined
  const objects = preview && !preview.imageOnly && !activeDraft ? [...preview.objects].sort((a,b) =>
    b.rect[2]*b.rect[3]-a.rect[2]*a.rect[3] || a.index-b.index,
  ) : []
  function beginParagraph(anchor?:number){
    if(objectBusy||!preview||preview.protected||preview.imageOnly)return
    const found=anchor!==undefined?detectParagraph(preview.objects,anchor,model.paragraphs):selectedBlock
    if(!found)return
    // Adopt the page's right guide for ordinary body text, but preserve
    // custom containers and blocks belonging to a narrower column.
    const block=!found.region&&marginBox&&Math.abs(found.left-marginBox.left)<POINTS_PER_CM*.6&&found.left+found.width<=marginBox.left+marginBox.width+4?{...found,width:Math.max(found.width,marginBox.left+marginBox.width-found.left)}:found
    cancelDrag();cancelBand(false)
    setSelection(block.indices)
    setParagraphMode(true)
    setParagraphDraft({url:preview.frameId,block})
    model.setDrafting(true)
  }
  function finishParagraph(){setParagraphDraft(null);model.setDrafting(false)}
  const selectedBlock=useMemo(()=>{
    if(!preview||preview.protected||preview.imageOnly||!selectedIndices.length)return null
    const known=model.paragraphs.find(r=>r.indices.length===selectedIndices.length&&r.indices.every(i=>selectedIndices.includes(i)))
    return known?describeParagraph(preview.objects,known.indices,known):selectedIndices.length>1?describeParagraph(preview.objects,selectedIndices):detectParagraph(preview.objects,selectedIndices[0],model.paragraphs)
  },[preview,selectedIndices,model.paragraphs])
  const paragraphReady=!!selectedBlock
  const resizeBlock=paragraphMode&&selectedBlock&&preview&&axis&&margins&&model.ready&&!activeDraft&&!activeParagraph?selectedBlock:null
  const resizeObjects=resizeBlock?preview?.objects.filter(o=>resizeBlock.indices.includes(o.index))??[]:[]
  const resizeBox=resizeBlock&&axis?{left:axis.toFraction(resizeBlock.left),right:axis.toFraction(resizeBlock.left+resizeBlock.width)}:null
  function resizeParagraph(box:HorizontalBox){
    model.setDrafting(false)
    if(!resizeBlock||!axis||!model.ready)return
    const left=axis.toPdf(box.left),newWidth=axis.toPdf(box.right)-left
    void model.apply({kind:'paragraph',indices:resizeBlock.indices,text:resizeBlock.text,alignment:resizeBlock.alignment,leading:resizeBlock.leading,width:newWidth,left,region:resizeBlock.region,allowOverlap:false},'Ajustar ancho del párrafo')
  }
  function beginText(e:MouseEvent<HTMLButtonElement>,o:VisualObject) {
    e.stopPropagation()
    if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||objectBusy||!preview||preview.protected||preview.imageOnly||!sheet.current||o.type!==1||!o.text)return
    if(!o.horizontal||/[\r\n]/.test(o.text)||(o.embedded&&!permitsFontEditing(o.fontInfo)))return
    if(paragraphMode){beginParagraph(o.index);return}
    const rect=sheet.current.getBoundingClientRect()
    const caret=caretFromGlyphs(o.text,o.visualGlyphs??[],(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height,o.rect)
    drag.current=null;setOffset(null)
    select(o.index)
    setDraft({url:preview.frameId,object:o,caret})
    model.setDrafting(true)
  }
  function finishText(committed=false){if(!committed)setDraft(null);model.setDrafting(false)}
  function cancelDrag() {
    const d=drag.current
    drag.current=null
    setOffset(null)
    if(d&&d.target.hasPointerCapture(d.pid))d.target.releasePointerCapture(d.pid)
  }
  function cancelBand(restore:boolean) {
    const d=band.current
    band.current=null;setBandRect(null)
    if(d) {
      if(restore)latest.current.setSelection(d.base)
      if(d.target.hasPointerCapture(d.pid))d.target.releasePointerCapture(d.pid)
    }
  }
  function startBand(e:PointerEvent<HTMLDivElement>) {
    if(objectBusy||activeDraft||!preview||preview.imageOnly||e.button!==0||drag.current)return
    if(e.target instanceof Element&&e.target.closest('button,input,textarea,select,a,[data-editor-control]'))return
    e.preventDefault()
    band.current={pid:e.pointerId,x:e.clientX,y:e.clientY,base:[...selectedIndices],additive:e.ctrlKey||e.metaKey||e.shiftKey,active:false,target:e.currentTarget,url:preview.frameId}
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function updateBand(e:PointerEvent<HTMLDivElement>) {
    const d=band.current
    if(!d||d.pid!==e.pointerId||!sheet.current||!preview||d.url!==preview.frameId)return
    if(Math.hypot(e.clientX-d.x,e.clientY-d.y)<4&&!d.active)return
    d.active=true
    const rect={left:Math.min(d.x,e.clientX),top:Math.min(d.y,e.clientY),right:Math.max(d.x,e.clientX),bottom:Math.max(d.y,e.clientY)}
    setBandRect(rect)
    const box=sheet.current.getBoundingClientRect()
    const hits=idsInside(objects.map(o=>({id:String(o.index),left:box.left+o.rect[0]*box.width,top:box.top+o.rect[1]*box.height,right:box.left+(o.rect[0]+o.rect[2])*box.width,bottom:box.top+(o.rect[1]+o.rect[3])*box.height})),rect)
    setSelection(marqueeSelection(d.base.map(String),hits,d.additive).map(Number))
  }
  function endBand(e:PointerEvent<HTMLDivElement>) {
    const d=band.current
    if(!d||d.pid!==e.pointerId)return
    if(Math.hypot(e.clientX-d.x,e.clientY-d.y)>=4||d.active)updateBand(e)
    else if(!d.additive)setSelection([])
    cancelBand(false)
  }
  useEffect(()=>{
    // Abort rather than commit on lost focus, Escape or an obsolete page.
    function key(e:KeyboardEvent) {
      if(e.key==='Escape'&&band.current){e.preventDefault();e.stopImmediatePropagation();cancelBand(true);return}
      const d=drag.current
      if(!d)return
      if(e.key==='Escape') {
        e.preventDefault();e.stopImmediatePropagation();cancelDrag();return
      }
      if(e.key!=='Alt'&&e.key!=='Shift')return
      if(e.key==='Alt')e.preventDefault()
      const motion=dragMotion(d.lastX,d.lastY,e.shiftKey,e.altKey,d.copy)
      d.copy=motion.duplicate
      if(Math.hypot(d.lastX,d.lastY)>=4)setOffset({indices:d.indices,...motion})
    }
    function blur(){cancelDrag();cancelBand(true)}
    window.addEventListener('keydown',key,true)
    window.addEventListener('keyup',key,true)
    window.addEventListener('blur',blur)
    return ()=>{
      window.removeEventListener('keydown',key,true)
      window.removeEventListener('keyup',key,true)
      window.removeEventListener('blur',blur)
    }
  },[])
  useEffect(()=>{if(drag.current&&drag.current.url!==preview?.frameId)cancelDrag();if(band.current&&band.current.url!==preview?.frameId)cancelBand(false)},[preview?.frameId])
  useEffect(()=>{
    function deleteKey(event:KeyboardEvent){
      if(event.key!=='Delete'||event.repeat||event.isComposing||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||event.defaultPrevented||objectBusy||!canDelete||drag.current||band.current)return
      const target=event.target
      if(target instanceof Element&&target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="slider"],[data-editor-control],dialog'))return
      if(document.querySelector('dialog[open]'))return
      event.preventDefault()
      onDelete()
    }
    window.addEventListener('keydown',deleteKey)
    return()=>window.removeEventListener('keydown',deleteKey)
  },[objectBusy,canDelete,onDelete])

  function startDrag(e:PointerEvent<HTMLButtonElement>,o:VisualObject) {
    if(objectBusy||!preview||e.button!==0||band.current)return
    e.stopPropagation()
    if(e.ctrlKey||e.metaKey)return
    const paragraph=paragraphMode&&o.type===1?detectParagraph(preview.objects,o.index,model.paragraphs):null
    const indices=selectedIndices.includes(o.index)&&selectedIndices.length>1?[...selectedIndices]:paragraph?.indices??[o.index]
    setSelection(indices)
    if(preview.protected||!indices.every(index=>{
      const item=preview.objects.find(obj=>obj.index===index)
      return item&&[1,2,3].includes(item.type)&&!(item.type===1&&item.embedded&&!permitsFontEditing(item.fontInfo))
    }))return
    drag.current={index:o.index,indices,x:e.clientX,y:e.clientY,pid:e.pointerId,url:preview.frameId,target:e.currentTarget,lastX:0,lastY:0,copy:false}
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function moveDrag(e:PointerEvent<HTMLButtonElement>) {
    const d=drag.current
    if(!d||d.pid!==e.pointerId)return
    d.lastX=e.clientX-d.x;d.lastY=e.clientY-d.y
    const motion=dragMotion(d.lastX,d.lastY,e.shiftKey,e.altKey,d.copy)
    d.copy=motion.duplicate
    if(Math.hypot(d.lastX,d.lastY)>=4)setOffset({indices:d.indices,...motion})
    else setOffset(null)
  }
  function endDrag(e:PointerEvent<HTMLButtonElement>) {
    const d=drag.current
    if(!d||d.pid!==e.pointerId)return
    const dx=e.clientX-d.x,dy=e.clientY-d.y
    const motion=dragMotion(dx,dy,e.shiftKey,e.altKey,d.copy)
    cancelDrag()
    if(objectBusy||!preview||preview.frameId!==d.url||!sheet.current||Math.hypot(dx,dy)<4)return
    const box=sheet.current.getBoundingClientRect()
    const [pdfX,pdfY]=viewportDelta(motion.x,motion.y,preview.inverse,box.width,box.height,preview.width,preview.height)
    if(d.indices.length>1)void model.apply({kind:'selection',indices:d.indices,dx:pdfX,dy:pdfY,duplicate:motion.duplicate},(motion.duplicate?'Duplicar ':'Mover ')+d.indices.length+' objetos')
    else if(motion.duplicate)void model.apply({kind:'duplicate',index:d.index,dx:pdfX,dy:pdfY},'Duplicar objeto')
    else void model.apply({kind:'transform',index:d.index,dx:pdfX,dy:pdfY,sx:1,sy:1,angle:0},'Mover objeto')
  }
  const ghosts=offset?objects.filter(o=>offset.indices.includes(o.index)):[]
  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button className={button} type="button" disabled={busy || pageIndex <= 0} onClick={() => move(pageIndex-1)} aria-label="Página anterior"><Icon svg={actionIcons.antes}/></button>
          <span className="text-sm text-muted">Página {pageIndex+1} de {pageCount}</span>
          <button className={button} type="button" disabled={busy || pageIndex+1 >= pageCount} onClick={() => move(pageIndex+1)} aria-label="Página siguiente"><Icon svg={actionIcons.despues}/></button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-line bg-well p-0.5" role="group" aria-label="Modo de edición">
            <button type="button" disabled={busy} aria-pressed={!paragraphMode} className={'rounded-md px-2 py-1.5 text-xs '+(!paragraphMode?'bg-card font-semibold text-stamp shadow-sm':'text-muted')} onClick={()=>{setParagraphMode(false);setSelection([])}}>Objeto</button>
            <button type="button" disabled={busy} aria-pressed={paragraphMode} className={'rounded-md px-2 py-1.5 text-xs '+(paragraphMode?'bg-card font-semibold text-stamp shadow-sm':'text-muted')} onClick={()=>setParagraphMode(true)}>Párrafo</button>
          </div>
          <button type="button" className={button+(showRulers?' text-stamp':'')} aria-pressed={showRulers} disabled={busy} onClick={()=>setShowRulers(v=>!v)} title="Mostrar u ocultar reglas y guías">Reglas</button>
          <button type="button" className={button} disabled={objectBusy||!paragraphReady} onClick={()=>beginParagraph()} title="Editar párrafo detectado o selección de textos">Editar párrafo</button>
          <button className={button+' inline-flex items-center gap-2 text-stamp'} type="button" disabled={objectBusy||!canDelete} onClick={()=>{if(!drag.current&&!band.current)onDelete()}} title="Eliminar selección (Supr / DEL)" aria-label="Eliminar selección" aria-keyshortcuts="Delete"><Icon svg={actionIcons.limpiar}/><span>Eliminar{selectedIndices.length>1?' ('+selectedIndices.length+')':''}</span></button>
          <span className="h-6 border-l border-line" aria-hidden="true"/>
          <button className={button} type="button" disabled={busy||zoom<=50} onClick={() => setZoom(z => Math.max(50,z-25))} aria-label="Reducir zoom">−</button>
          <button className={button} type="button" disabled={busy} onClick={() => setZoom(100)} title="Ajustar zoom">{zoom}%</button>
          <button className={button} type="button" disabled={busy||zoom>=250} onClick={() => setZoom(z => Math.min(250,z+25))} aria-label="Aumentar zoom">+</button>
        </div>
      </div>
      {offset&&<p className="sr-only" role="status">{offset.duplicate?'Duplicando objeto':'Moviendo objeto'}</p>}
      <div ref={scroll} className="min-h-0 flex-1 overflow-auto select-none" aria-busy={model.refreshing} onPointerDown={startBand} onPointerMove={updateBand} onPointerUp={endBand} onPointerCancel={()=>cancelBand(true)} onLostPointerCapture={e=>{if(band.current?.pid===e.pointerId)cancelBand(true)}}>
        {preview ? (
          <div className="relative mx-auto my-2" style={{width:width+rulerSpace,paddingLeft:rulerSpace,paddingTop:rulerSpace}}>
            {showRulers&&margins&&<PageRulers width={width} height={height} pageWidth={preview.width} pageHeight={preview.height} margins={margins} onChange={model.setMargins} disabled={objectBusy}/>}
          <div ref={sheet} className="relative overflow-hidden bg-white shadow-md" style={{ width, aspectRatio: preview.width / preview.height }}>
            <RasterSurface frame={preview.raster} label={'Página '+(pageIndex+1)}/>
            {showRulers&&margins&&!activeDraft&&<MarginGuides margins={margins}/>}
            {objects.map(o => (
              <button
                key={o.index}
                type="button"
                aria-label={(types[o.type] ?? 'Objeto')+' '+(o.index+1)}
                aria-pressed={selectedIndices.includes(o.index)}
                disabled={!model.ready}
                title={o.type===1&&o.text&&o.horizontal&&!/[\r\n]/.test(o.text)?(paragraphMode?'Doble clic para editar párrafo':'Doble clic para editar texto'):(types[o.type] ?? 'Objeto')+(o.text ? ': '+o.text.slice(0,80) : '')}
                onClick={event => { event.stopPropagation(); if(objectBusy)return; if(event.ctrlKey||event.metaKey)setSelection(toggleObjectSelection(selectedIndices,o.index)); else if(event.detail===0){const block=paragraphMode?detectParagraph(preview.objects,o.index,model.paragraphs):null;if(block)setSelection(block.indices);else select(o.index)} }}
                onDoubleClick={e=>beginText(e,o)}
                onPointerDown={e=>startDrag(e,o)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={cancelDrag}
                onLostPointerCapture={()=>{if(drag.current?.index===o.index)cancelDrag()}}
                className={'absolute border focus-visible:outline-2 focus-visible:outline-stamp '+(selectedIndices.includes(o.index) ? (resizeBlock?'border-transparent':'border-stamp bg-stamp/15') : 'border-transparent hover:border-stamp hover:bg-stamp/10')}
                style={{ left:o.rect[0]*100+'%',top:o.rect[1]*100+'%',width:Math.max(.2,o.rect[2]*100)+'%',height:Math.max(.2,o.rect[3]*100)+'%',touchAction:'none',cursor:!objectBusy&&!preview.protected&&[1,2,3].includes(o.type)?'move':'default',transform:undefined }}
              />
            ))}
            {offset&&ghosts.map((ghost,i)=><div key={ghost.index} aria-hidden="true" className="pointer-events-none absolute z-30 border-2 border-dashed border-stamp bg-stamp/10" style={{left:ghost.rect[0]*100+'%',top:ghost.rect[1]*100+'%',width:Math.max(.2,ghost.rect[2]*100)+'%',height:Math.max(.2,ghost.rect[3]*100)+'%',transform:'translate('+offset.x+'px,'+offset.y+'px)'}}>{offset.duplicate&&i===0&&<span className="absolute -right-2 -top-2 grid h-5 w-5 place-items-center rounded-full bg-stamp text-xs font-bold text-white">+</span>}</div>)}
            {resizeBlock&&resizeBox&&margins&&resizeObjects.length>0&&resizeBox.left>=-.001&&resizeBox.right<=1.001&&<ParagraphBox key={preview.frameId+'-'+resizeBlock.indices.join(',')} box={resizeBox} top={Math.min(...resizeObjects.map(o=>o.rect[1]))} bottom={Math.max(...resizeObjects.map(o=>o.rect[1]+o.rect[3]))} margins={margins} pageWidth={preview.width} displayWidth={width} minWidth={Math.max(.01,resizeBlock.size/preview.width)} disabled={objectBusy} onStart={()=>model.setDrafting(true)} onCancel={()=>model.setDrafting(false)} onResize={resizeParagraph}/>}
            {activeDraft&&<InlineTextEditor key={activeDraft.url+'-'+activeDraft.object.index} object={activeDraft.object} caret={activeDraft.caret} pageWidth={width} pageHeight={width*preview.height/preview.width} viewportWidth={preview.width} model={model} onFinish={finishText} />}
          </div>
          </div>
        ) : (
          <p className="mt-16 text-center text-sm text-muted" role="status">{loading ? 'Inspeccionando la página…' : error ?? 'No hay una página disponible.'}</p>
        )}
      </div>
      {activeParagraph&&<ParagraphEditor key={activeParagraph.url+'-'+activeParagraph.block.indices.join(',')} block={activeParagraph.block} model={model} marginBox={marginBox} onFinish={finishParagraph}/>}
      {bandRect&&<div aria-hidden="true" className="pointer-events-none fixed z-30 border border-stamp bg-stamp/15" style={{left:bandRect.left,top:bandRect.top,width:bandRect.right-bandRect.left,height:bandRect.bottom-bandRect.top}}/>}
    </section>
  )
}

export function EditDesk({ model, busy }: { model: EditInspectionModel; busy: boolean }) {
  const { preview, selected, selectedIndices, select, setSelection, error } = model
  const locked=busy||!model.ready
  return (
    <div className="space-y-4">
      {error&&preview&&<p role="alert" className="rounded-lg border border-note-line bg-note-bg p-3 text-sm text-note">No se pudo actualizar la vista. Se muestra la revisión anterior; puedes deshacer el cambio o cambiar de página. {error}</p>}
      {model.editError && <p role="alert" className="rounded-lg border border-note-line bg-note-bg p-3 text-sm text-note">{model.editError}</p>}
      {preview?.protected && <p className="text-sm text-note">PDF protegido: solo inspección.</p>}
      <section>
        <h2 className={heading}>Propiedades</h2>
        {selectedIndices.length>1 ? (
          <div className="mt-2 space-y-2 text-sm">
            <p className="font-medium">{selectedIndices.length} objetos seleccionados</p>
            <p className="text-xs text-muted">Puedes moverlos, duplicarlos o eliminarlos como conjunto. Selecciona un solo objeto para editar sus propiedades.</p>
            {preview?.objects.some(o=>selectedIndices.includes(o.index)&&(![1,2,3].includes(o.type)||(o.type===1&&o.embedded&&!permitsFontEditing(o.fontInfo))))&&<p className="text-xs text-stamp">La selección contiene objetos de solo lectura. Quítalos con Ctrl + clic antes de mover o duplicar.</p>}
            <button type="button" className={button} disabled={locked} onClick={()=>setSelection([])}>Deseleccionar</button>
          </div>
        ) : selected && !preview?.imageOnly ? (
          <div className="mt-2 space-y-3 text-sm">
            <p className="font-medium">{types[selected.type] ?? 'Objeto'} {selected.index+1}</p>

            <dl className="grid grid-cols-2 gap-2">
              {[
                ['X',selected.bounds[0]], ['Y',selected.bounds[1]],
                ['Ancho',selected.bounds[2]-selected.bounds[0]], ['Alto',selected.bounds[3]-selected.bounds[1]],
              ].map(([label,value]) => <div key={label}><dt className="text-xs text-muted">{label}</dt><dd>{Number(value).toFixed(2)} pt</dd></div>)}
              {selected.font && <div className="col-span-2"><dt className="text-xs text-muted">Fuente</dt><dd className="break-all">{selected.font}</dd></div>}

              {selected.color && <div><dt className="text-xs text-muted">Relleno</dt><dd className="flex items-center gap-2"><span className="inline-block h-4 w-4 rounded border border-line" style={{background:selected.color}}/>{selected.color}</dd></div>}
            </dl>
            <ObjectControls key={preview?.frameId+'-'+selected.index} object={selected} model={model} disabled={locked||!!preview?.protected} />
          </div>
        ) : <p className="mt-2 text-sm text-muted">Selecciona un elemento en el lienzo o en la lista.</p>}
      </section>
      <details className="border-t border-line pt-3">
        <summary className={heading+' cursor-pointer'}>Objetos de la página</summary>
        {!preview ? <p className="mt-2 text-sm text-muted">{error ?? 'Abre un PDF digital para inspeccionar sus elementos.'}</p> : (
          <>
            <p className="mt-2 text-sm text-muted">{preview.objects.length} de {preview.total} objetos con límites disponibles.</p>
            {preview.imageOnly ? (
              <p className="mt-2 rounded-lg border border-note-line bg-note-bg p-3 text-sm text-note">La página solo contiene imágenes. Puede ser un escaneo; la selección está desactivada. No se utiliza OCR.</p>
            ) : (
              <ol className="mt-2 max-h-52 space-y-1 overflow-y-auto">
                {preview.objects.map(o => (
                  <li key={o.index}>
                    <button
                      type="button"
                      aria-pressed={selectedIndices.includes(o.index)}
                      className={'block w-full truncate rounded-lg px-3 py-2 text-left text-sm '+(selectedIndices.includes(o.index)?'bg-stamp text-white':'bg-well hover:bg-raise')}
                      disabled={locked}
                      onClick={e => e.ctrlKey||e.metaKey?setSelection(toggleObjectSelection(selectedIndices,o.index)):select(o.index)}
                      title={o.text}
                    >{o.index+1}. {types[o.type] ?? 'Objeto'}{o.text ? ' · '+o.text : ''}</button>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </details>
      <p className="border-t border-line pt-3 text-xs text-muted">Trabajamos en caché. Prepara y descarga una copia nueva; el original no cambia.</p>
    </div>
  )
}


const inputClass='w-full rounded-lg border border-line bg-well px-2 py-1.5 text-sm text-ink'
function ObjectControls({object,model,disabled}:{object:VisualObject;model:EditInspectionModel;disabled:boolean}) {
  const effectiveSize=object.size===undefined?undefined:object.size*(object.matrix?Math.hypot(object.matrix[2],object.matrix[3]):1)
  const [fontSize,setFontSize]=useState(String(effectiveSize??12))
  const [fill,setFill]=useState(object.color??'#000000')
  const [stroke,setStroke]=useState(object.stroke??'#000000')
  const [strokeWidth,setStrokeWidth]=useState(String(object.strokeWidth??1))
  const [dx,setDx]=useState('0'),[dy,setDy]=useState('0')
  const [sx,setSx]=useState('100'),[sy,setSy]=useState('100'),[angle,setAngle]=useState('0')
  const [imageError,setImageError]=useState('')
  const [decoding,setDecoding]=useState(false)
  const imageInput=useRef<HTMLInputElement>(null)
  const fontLocked=object.type===1&&!!object.embedded&&!permitsFontEditing(object.fontInfo)
  const locked=disabled||decoding||fontLocked
  const editable=[1,2,3].includes(object.type)
  if(!editable)return <p className="text-xs text-muted">Los grupos y sombreados todavía son de solo lectura.</p>
  const validTransform=[dx,dy,sx,sy,angle].every(v=>v.trim()!==''&&Number.isFinite(Number(v)))&&Number(sx)>0&&Number(sy)>0
  async function replace(file:File) {
    setImageError('');setDecoding(true)
    let bitmap: ImageBitmap|undefined
    try {
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Elige PNG, JPEG o WebP.')
      if(file.size>40*1024*1024)throw new Error('La imagen supera los 40 MB.')
      bitmap=await createImageBitmap(file)
      if(bitmap.width*bitmap.height>20_000_000)throw new Error('La imagen supera los 20 megapíxeles.')
      const canvas=document.createElement('canvas')
      canvas.width=bitmap.width;canvas.height=bitmap.height
      const ctx=canvas.getContext('2d',{willReadFrequently:true})
      if(!ctx)throw new Error('No se pudo decodificar la imagen.')
      ctx.drawImage(bitmap,0,0)
      const rgba=new Uint8Array(ctx.getImageData(0,0,canvas.width,canvas.height).data)
      const width=canvas.width,height=canvas.height
      canvas.width=0;canvas.height=0
      await model.apply({kind:'image',index:object.index,width,height,rgba},'Reemplazar imagen')
    }catch(error){setImageError(error instanceof Error?error.message:String(error))}
    finally{bitmap?.close();setDecoding(false)}
  }
  return <div className="space-y-3 border-t border-line pt-3">
    {object.type===1&&<section className="space-y-2">
      <h3 className={heading}>Tipografía</h3>
      <p className="text-xs text-muted">{object.embedded?'Fuente original incrustada':'Fuente original no incrustada'}</p>
      {object.embedded&&<div className="rounded-lg border border-line bg-well p-2 text-xs">
        <p className={fontLocked?'text-stamp':'text-muted'}>{fontPermissionLabel(object.fontInfo)}</p>
        {object.fontInfo&&<p className="mt-1 text-muted">{object.fontInfo.format==='unknown'?'Formato no identificado':object.fontInfo.format}{object.fontInfo.unicodeCount!==undefined?' · '+object.fontInfo.unicodeCount+' caracteres Unicode disponibles':''}</p>}
        {object.fontInfo?.noSubsetting&&<p className="mt-1 text-muted">No se permite crear subconjuntos nuevos.</p>}
        {fontLocked&&<p className="mt-1 text-muted">La fuente se conserva sin modificar. No se instala ni se exporta por separado.</p>}
      </div>}
      {effectiveSize!==undefined&&<label className="block text-xs text-muted">Tamaño (pt)<div className="mt-1 flex gap-2"><input className={inputClass} type="number" min="1" max="500" step=".1" value={fontSize} disabled={locked} onChange={e=>setFontSize(e.target.value)}/><button type="button" className={button} disabled={locked||!Number.isFinite(Number(fontSize))||Number(fontSize)<1||Number(fontSize)>500||Number(fontSize)===effectiveSize} onClick={()=>void model.apply({kind:'fontSize',index:object.index,size:Number(fontSize)},'Cambiar tamaño de texto')}>Aplicar</button></div></label>}
      <p className="text-xs text-muted">{fontLocked?'Fuente de solo lectura.':object.text&&object.horizontal&&!/[\r\n]/.test(object.text)?'Doble clic sobre el texto para escribir directamente en la página.':'Este objeto no admite todavía escritura directa (texto girado, compuesto o sin Unicode).'}</p>
    </section>}
    {(object.type===1||object.type===2)&&object.filled&&object.color&&<section>
      <h3 className={heading}>Relleno</h3>
      <div className="mt-2 flex items-center gap-2"><input type="color" aria-label="Color de relleno" value={fill} disabled={locked} onChange={e=>setFill(e.target.value)}/><button className={button} type="button" disabled={locked||fill===object.color} onClick={()=>void model.apply({kind:'fill',index:object.index,color:fill},'Cambiar relleno')}>Aplicar</button></div>
    </section>}
    {(object.type===1||object.type===2)&&object.stroked&&object.stroke&&<section className="space-y-2">
      <h3 className={heading}>Contorno</h3>
      <div className="flex items-center gap-2"><input type="color" aria-label="Color de contorno" value={stroke} disabled={locked} onChange={e=>setStroke(e.target.value)}/><label className="flex-1 text-xs text-muted">Grosor (pt)<input className={inputClass} type="number" min="0" step=".1" value={strokeWidth} disabled={locked} onChange={e=>setStrokeWidth(e.target.value)}/></label></div>
      <button type="button" className={button} disabled={locked||!strokeWidth.trim()||Number(strokeWidth)<0||!Number.isFinite(Number(strokeWidth))} onClick={()=>void model.apply({kind:'stroke',index:object.index,color:stroke,width:Number(strokeWidth)},'Cambiar contorno')}>Aplicar contorno</button>
    </section>}
    {object.type===3&&<section className="space-y-2">
      <h3 className={heading}>Imagen</h3>
      {object.pixels&&<p className="text-xs text-muted">{object.pixels[0]} × {object.pixels[1]} px</p>}
      <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void replace(f)}}/>
      <button type="button" className={button} disabled={locked} onClick={()=>imageInput.current?.click()}>Reemplazar imagen</button>
      {imageError&&<p className="text-xs text-stamp">{imageError}</p>}
      <p className="text-xs text-muted">Conserva la posición y la caja de la imagen; otra proporción puede deformarla.</p>
    </section>}
    <section className="space-y-2">
      <h3 className={heading}>Transformar</h3>
      <div className="grid grid-cols-2 gap-2">
        {([[dx,setDx,'Mover X (pt)'],[dy,setDy,'Mover Y (pt)'],[sx,setSx,'Escala X (%)'],[sy,setSy,'Escala Y (%)'],[angle,setAngle,'Rotación (°)']] as [string,(v:string)=>void,string][]).map(([value,set,label])=><label key={label} className="text-xs text-muted">{label}<input type="number" step="any" className={inputClass} value={value} disabled={locked} onChange={e=>set(e.target.value)}/></label>)}
      </div>
      <button type="button" className={button} disabled={locked||!validTransform} onClick={()=>void model.apply({kind:'transform',index:object.index,dx:Number(dx),dy:Number(dy),sx:Number(sx)/100,sy:Number(sy)/100,angle:Number(angle)},'Transformar objeto')}>Aplicar transformación</button>
      <p className="text-xs text-muted">Y positivo hacia arriba.</p>
    </section>
  </div>
}
