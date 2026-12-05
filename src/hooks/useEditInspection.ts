import { useEffect, useMemo, useRef, useState } from 'react'
import type { DocFile, DocPage } from '../document'
import {reviseParagraphRegions,type ParagraphEdit,type ParagraphRegion} from '../pdf/paragraph'
import {inferPageMargins,type PageMargins} from '../pdf/page-guides'
import {paragraphPreviewCrop} from '../pdf/paragraph-preview'
import type { EditRequest, TextDraftPreview } from '../pdf/edit-object'
import type { Inspection, PdfObject } from '../pdf/edit-inspection'
import { loadPdf } from '../pdf/thumbs'
import { openWorkingPage, pageWorkingKey, revisionInput, type WorkingPage } from '../pdf/page-cache'
import { viewportRectangle, viewportPoint, inverseLinear, type InverseLinear } from '../pdf/edit-geometry'

export type VisualObject = PdfObject & { rect: [number, number, number, number]; visualGlyphs?: {char:string;rect:[number,number,number,number]}[]; baseline?: [number,number]; horizontal?: boolean; fontPixels?: number }
type Preview = {
  frameId: string
  raster: ImageData
  width: number
  height: number
  objects: VisualObject[]
  total: number
  imageOnly: boolean
  protected: boolean
  inverse: InverseLinear
  transform: number[]
}
type PageResult = { key: string; pageId:string; data: Preview; working: WorkingPage }
type PageError = { key: string; message: string }

export function useEditInspection(files: DocFile[], pages: DocPage[], active: boolean, onCommit: (file: DocFile, page: DocPage, bytes: Uint8Array, label: string, isolated: boolean, paragraphs:DocPage['paragraphs']) => void) {
  const [pageId, setPageId] = useState<string | null>(null)
  const [guides,setGuides]=useState<Record<string,PageMargins>>({})
  const [result, setResult] = useState<PageResult | null>(null)
  const [failure, setFailure] = useState<PageError | null>(null)
  const [selectedIndices, setSelectedIndices] = useState<number[]>([])
  const selectedIndex=selectedIndices.length===1?selectedIndices[0]:null
  const [zoom, setZoom] = useState(100)
  const [mutating, setMutating] = useState(false)
  const [drafting,setDrafting]=useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const mutationLock = useRef(false)
  const pendingSelection=useRef<{pageId:string;sourceKey:string;indices:number[]}|null>(null)
  const context = useRef({files, pages, active, onCommit})
  context.current = {files, pages, active, onCommit}
  const worker = useRef<Worker | null>(null)
  const serial = useRef(0)
  const sourceCache = useRef(new Map<string,WorkingPage>())
  useEffect(()=>()=>sourceCache.current.clear(),[])
  const current = pages.find(p => p.id === pageId) ?? pages[0]
  const file = files.find(f => f.id === current?.fileId)
  const currentId = current?.id
  const activePage = useRef(currentId)
  activePage.current = currentId
  const sourceIndex = current?.sourceIndex
  const pageIndex = current ? pages.findIndex(p => p.id === current.id) : 0
  useEffect(()=>{for(const cachedKey of sourceCache.current.keys())if(!files.some(f=>cachedKey.startsWith(f.id+':')))sourceCache.current.delete(cachedKey)},[files])
  const key=current?pageWorkingKey(current):''
  const visible = active && result?.pageId===currentId ? result : null
  const preview = visible?.data??null
  const ready = !!visible && visible.key===key
  const working = ready ? visible?.working??null : null
  const error = active && failure?.key===key ? failure.message : null
  const loading=!!(active&&file&&!ready&&!error)
  const refreshing=!!preview&&loading
  const margins=useMemo(()=>currentId&&guides[currentId]?guides[currentId]:preview?inferPageMargins(preview.objects,preview.width,preview.height):null,[currentId,guides,preview])
  useEffect(()=>{if(ready&&currentId&&margins&&!guides[currentId])setGuides(prev=>prev[currentId]?prev:{...prev,[currentId]:margins})},[ready,currentId,margins,guides])
  function setMargins(value:PageMargins){if(currentId&&ready)setGuides(prev=>({...prev,[currentId]:value}))}

  useEffect(() => {
    if (!active) return
    return () => { worker.current?.terminate(); worker.current = null }
  }, [active])

  useEffect(() => {
    setFailure(null); setEditError(null)
    if (!active || !file || !current || currentId === undefined || sourceIndex === undefined) {
      setResult(null);setSelectedIndices([]);setDrafting(false);pendingSelection.current=null
      return
    }
    // The previous frame remains visible while its successor is prepared.
    // Keep selection until publication, but never expose stale working bytes.
    let stopped = false
    let task: ReturnType<typeof loadPdf> | undefined
    let cleanupWorker = () => {}
    const id = ++serial.current
    const targetFile = file
    const targetId = currentId
    const targetKey=key
    const revision=current.revision
    const originalIndex=sourceIndex

    async function inspect() {
      try {
        const cached=sourceCache.current.get(targetKey)
        const input=revision?revisionInput(revision):cached??await openWorkingPage(targetFile.bytes,originalIndex)
        if(stopped)return
        if(!revision&&input.isolated) {
          sourceCache.current.delete(targetKey)
          sourceCache.current.set(targetKey,input)
          while(sourceCache.current.size>3)sourceCache.current.delete(sourceCache.current.keys().next().value!)
        }
        const index=input.pageIndex
        const w = worker.current ?? (worker.current = new Worker(
          new URL('../pdf/edit-inspection.worker.ts', import.meta.url), { type: 'module' },
        ))
        const inspection = new Promise<Inspection>((resolve, reject) => {
          const onMessage = (event: MessageEvent<{ id: number; inspection?: Inspection; error?: string }>) => {
            if (event.data.id !== id) return
            cleanupWorker()
            if (event.data.inspection) resolve(event.data.inspection)
            else reject(new Error(event.data.error ?? 'No se pudo inspeccionar el PDF.'))
          }
          const onError = (event: ErrorEvent) => {
            cleanupWorker()
            w.terminate()
            if (worker.current === w) worker.current = null
            reject(new Error(event.message || 'El motor de inspección no pudo iniciarse.'))
          }
          cleanupWorker = () => {
            w.removeEventListener('message', onMessage)
            w.removeEventListener('error', onError)
          }
          w.addEventListener('message', onMessage)
          w.addEventListener('error', onError)
          w.postMessage({ id, bytes: input.bytes, pageIndex: index })
        })
        // Attach the rejection handler immediately; PDF.js renders independently.
        const render = async () => {
          task = loadPdf(input.bytes)
          const pdf = await task.promise
          const sheet = await pdf.getPage(index + 1)
          const base = sheet.getViewport({ scale: 1 })
          const viewport = sheet.getViewport({ scale: Math.min(2, 1800 / Math.max(base.width, base.height)) })
          const canvas = document.createElement('canvas')
          canvas.width = Math.ceil(viewport.width)
          canvas.height = Math.ceil(viewport.height)
          try{
            await sheet.render({ canvas, viewport }).promise
            const ctx=canvas.getContext('2d')
            if(!ctx)throw new Error('No se pudo dibujar la página.')
            const raster=ctx.getImageData(0,0,canvas.width,canvas.height)
            return { raster, base }
          }finally{canvas.width=0;canvas.height=0;sheet.cleanup()}
        }
        const [data, rendered] = await Promise.all([inspection, render()])
        if (stopped) return
        const { base, raster } = rendered
        const objects: VisualObject[] = data.objects.map(o => {
          const rect=viewportRectangle(o.bounds,base.transform,base.width,base.height)
          const visualGlyphs=o.glyphs?.map(g=>({char:g.char,rect:viewportRectangle(g.bounds,base.transform,base.width,base.height)}))
          const first=o.glyphs?.[0]?.origin
          const matrix=o.matrix
          const baseline=first?viewportPoint(first[0],first[1],base.transform,base.width,base.height):matrix?viewportPoint(matrix[4],matrix[5],base.transform,base.width,base.height):undefined
          const [a,b,c,d]=base.transform
          const direction=matrix?[a*matrix[0]+c*matrix[1],b*matrix[0]+d*matrix[1]]:undefined
          const horizontal=!!direction&&direction[0]>0&&Math.abs(direction[1])<Math.abs(direction[0])*.02
          const fontPixels=matrix&&o.size?o.size*Math.hypot(a*matrix[2]+c*matrix[3],b*matrix[2]+d*matrix[3]):undefined
          return {...o,rect,visualGlyphs,baseline,horizontal,fontPixels}
        })
        const nextSelection=pendingSelection.current
        pendingSelection.current=null
        setSelectedIndices(nextSelection&&nextSelection.pageId===targetId&&nextSelection.sourceKey!==targetKey?nextSelection.indices.filter(index=>objects.some(o=>o.index===index)):[])
        setResult({ key:targetKey, pageId:targetId, working:input, data: {
          frameId:targetKey+':'+id, raster, width: base.width, height: base.height, objects, total: data.total, imageOnly: data.imageOnly, protected: data.protected,
          inverse: inverseLinear(base.transform), transform:[...base.transform],
        } })
      } catch (err) {
        if (!stopped) setFailure({ key:targetKey, message: err instanceof Error ? err.message : String(err) })
      } finally {
        cleanupWorker()
        if (task) void task.destroy().catch(() => {})
      }
    }
    void inspect()
    return () => {
      stopped = true
      // Stop in-flight inspections rather than queue large, obsolete PDF buffers.
      cleanupWorker()
      if (worker.current) { worker.current.terminate(); worker.current = null }
      if (task) void task.destroy().catch(() => {})
    }
  }, [active, file, currentId, sourceIndex, key])

  useEffect(() => {
    if (!active) return
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !(event.target instanceof HTMLInputElement)) setSelectedIndices([])
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [active])

  function move(index: number) {
    if (mutationLock.current || drafting) return
    const next = pages[index]
    if (next) { setPageId(next.id); setSelectedIndices([]) }
  }

  async function apply(action: EditRequest, label: string):Promise<boolean> {
    if (activePage.current !== currentId || context.current.files !== files || context.current.pages !== pages || !context.current.active || mutationLock.current || !active || !file || !current || !ready || !working || !preview || preview.protected || preview.imageOnly || sourceIndex===undefined) return false
    const indices=action.kind==='selection'||action.kind==='deleteSelection'||action.kind==='paragraph'?action.indices:[action.index]
    if (!indices.length||!indices.every(index=>preview.objects.some(o=>o.index===index && [1,2,3].includes(o.type)))) return false
    mutationLock.current=true
    setMutating(true);setEditError(null)
    let w: Worker | null=null
    try {
      const result=await new Promise<{bytes:Uint8Array;strategy?:'native'|'reencoded'|'substitute';font?:string;region?:Omit<ParagraphRegion,'id'>}>((resolve,reject)=>{
        w=new Worker(new URL('../pdf/edit-inspection.worker.ts',import.meta.url),{type:'module'})
        w.onmessage=(event:MessageEvent<{id:number;bytes?:Uint8Array;strategy?:'native'|'reencoded'|'substitute';font?:string;region?:Omit<ParagraphRegion,'id'>;error?:string}>)=>{
          if(event.data.bytes) resolve({...event.data,bytes:event.data.bytes})
          else reject(new Error(event.data.error??'No se pudo editar el objeto.'))
        }
        w.onerror=event=>reject(new Error(event.message||'Error del motor de edición.'))
        w.onmessageerror=()=>reject(new Error('Respuesta inválida del motor de edición.'))
        w.postMessage({id:1,bytes:working.bytes,pageIndex:working.pageIndex,action})
      })
      const now=context.current
      if(activePage.current!==currentId||!now.active||!now.files.includes(file)||now.pages!==pages) throw new Error('El documento cambió durante la edición. No se aplicó la copia.')
      const replacement=action.kind==='paragraph'&&result.region?{...result.region,id:action.region?.id??crypto.randomUUID()}:undefined
      if(action.kind==='paragraph'&&!replacement)throw Error('El motor no devolvió la caja del párrafo.')
      const duplicate=action.kind==='duplicate'||(action.kind==='selection'&&action.duplicate)
      const removed=action.kind==='paragraph'||action.kind==='delete'||action.kind==='deleteSelection'?indices:[]
      const translation=action.kind==='selection'&&!action.duplicate||action.kind==='transform'&&action.sx===1&&action.sy===1&&action.angle===0?{dx:action.dx,dy:action.dy}:undefined
      const paragraphs=reviseParagraphRegions(current.paragraphs??[],duplicate?[]:indices,removed,replacement,translation)
      if(currentId!==undefined) {
        const indices=replacement?replacement.indices:action.kind==='selection'?(action.duplicate?action.indices.map((_,i)=>preview.total+i):action.indices):action.kind==='duplicate'?[preview.total]:action.kind==='transform'?[action.index]:[]
        pendingSelection.current={pageId:currentId,sourceKey:key,indices}
      }
      now.onCommit(file,current,result.bytes,result.strategy==='substitute'?label+' · Fuente alternativa: '+(result.font??'estándar'):result.strategy==='reencoded'?label+' · Fuente recodificada':label,working.isolated,paragraphs)
      return true
    } catch(error) {setEditError(error instanceof Error?error.message:String(error)); return false}
    finally {
      if(w) (w as Worker).terminate()
      mutationLock.current=false
      setMutating(false)
    }
  }

  async function previewParagraph(action:ParagraphEdit,signal:AbortSignal):Promise<{raster:ImageData;font?:string}>{
    if(!ready||!working||!preview||signal.aborted)throw Error('La página ya no está disponible.')
    const selected=new Set(action.indices)
    const before=preview.objects.filter(o=>selected.has(o.index))
    if(before.length!==selected.size||!before.length)throw Error('La selección ya no está disponible.')
    const w=new Worker(new URL('../pdf/edit-inspection.worker.ts',import.meta.url),{type:'module'})
    let task:ReturnType<typeof loadPdf>|undefined
    let rejectPending:((reason:Error)=>void)|undefined
    const abort=()=>{
      w.terminate()
      rejectPending?.(Error('Vista previa cancelada.'))
      if(task)void task.destroy().catch(()=>{})
    }
    signal.addEventListener('abort',abort,{once:true})
    try{
      const result=await new Promise<{bytes:Uint8Array;inspection:Inspection;font?:string}>((resolve,reject)=>{
        rejectPending=reject
        if(signal.aborted){abort();return}
        w.onmessage=(event:MessageEvent<{id:number;bytes?:Uint8Array;inspection?:Inspection;font?:string;error?:string}>)=>{
          const {bytes,inspection,font,error}=event.data
          if(bytes&&inspection)resolve({bytes,inspection,font})
          else reject(Error(error??'No se pudo componer la vista previa.'))
        }
        w.onerror=event=>reject(Error(event.message||'Error del motor de vista previa.'))
        w.onmessageerror=()=>reject(Error('Respuesta inválida de vista previa.'))
        w.postMessage({id:1,bytes:working.bytes,pageIndex:working.pageIndex,action,paragraphPreview:true})
      })
      rejectPending=undefined
      w.terminate()
      if(signal.aborted)throw Error('Vista previa cancelada.')
      const first=Math.min(...selected)
      const count=result.inspection.total-preview.total+selected.size
      const after=result.inspection.objects.filter(o=>o.index>=first&&o.index<first+count)
      if(count<=0||after.length!==count||after.some(o=>o.type!==1))throw Error('No se pudo delimitar el párrafo compuesto.')
      task=loadPdf(result.bytes)
      const pdf=await task.promise,sheet=await pdf.getPage(working.pageIndex+1)
      const base=sheet.getViewport({scale:1})
      const viewport=sheet.getViewport({scale:Math.min(2,1800/Math.max(base.width,base.height))})
      const canvas=document.createElement('canvas')
      canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height)
      try{
        await sheet.render({canvas,viewport}).promise
        if(signal.aborted)throw Error('Vista previa cancelada.')
        const ctx=canvas.getContext('2d')
        if(!ctx)throw Error('No se pudo dibujar la vista previa.')
        const crop=paragraphPreviewCrop(before,after,viewport.transform,canvas.width,canvas.height)
        return {raster:ctx.getImageData(crop.x,crop.y,crop.width,crop.height),font:result.font}
      }finally{
        canvas.width=0;canvas.height=0;sheet.cleanup()
      }
    }finally{
      signal.removeEventListener('abort',abort)
      w.terminate()
      if(task)void task.destroy().catch(()=>{})
    }
  }

  async function draftBackground(index:number,signal:AbortSignal):Promise<{blob:Blob;fontData?:Uint8Array}> {
    if(!ready||!working||!preview)throw new Error('La página ya no está disponible.')
    const w=new Worker(new URL('../pdf/edit-inspection.worker.ts',import.meta.url),{type:'module'})
    let task:ReturnType<typeof loadPdf>|undefined
    const abort=()=>{w.terminate();if(task)void task.destroy().catch(()=>{})}
    signal.addEventListener('abort',abort,{once:true})
    try {
      const draft=await new Promise<TextDraftPreview>((resolve,reject)=>{
        if(signal.aborted){reject(new Error('Edición cancelada.'));return}
        signal.addEventListener('abort',()=>reject(new Error('Edición cancelada.')),{once:true})
        w.onmessage=(event:MessageEvent<{draft?:TextDraftPreview;error?:string}>)=>event.data.draft?resolve(event.data.draft):reject(new Error(event.data.error??'No se pudo preparar la vista.'))
        w.onerror=event=>reject(new Error(event.message||'No se pudo preparar la vista.'))
        w.onmessageerror=()=>reject(new Error('Respuesta inválida.'))
        w.postMessage({id:1,bytes:working.bytes,pageIndex:working.pageIndex,draftIndex:index})
      })
      if(signal.aborted)throw new Error('Edición cancelada.')
      task=loadPdf(draft.bytes)
      const pdf=await task.promise,sheet=await pdf.getPage(working.pageIndex+1)
      const base=sheet.getViewport({scale:1})
      const viewport=sheet.getViewport({scale:Math.min(2,1800/Math.max(base.width,base.height))})
      const canvas=document.createElement('canvas')
      canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height)
      await sheet.render({canvas,viewport}).promise
      const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'))
      canvas.width=0;canvas.height=0
      if(!blob||signal.aborted)throw new Error('No se pudo preparar la vista temporal.')
      return {blob,fontData:draft.fontData}
    } finally {
      signal.removeEventListener('abort',abort)
      w.terminate()
      if(task)void task.destroy().catch(()=>{})
    }
  }

  return {
    preview, error, editError, mutating, drafting, setDrafting, draftBackground, previewParagraph, apply, pageIndex, move, zoom, setZoom,
    loading, refreshing, ready, pageId:currentId, margins,setMargins, paragraphs:ready?current?.paragraphs??[]:[],
    selectedIndex, selectedIndices,
    setSelection: (indices:number[])=>{if(ready&&!mutationLock.current&&!drafting)setSelectedIndices([...new Set(indices)].sort((a,b)=>a-b))},
    select: (index: number | null) => { if (ready && !mutationLock.current && !drafting) setSelectedIndices(index===null?[]:[index]) },
    selected: preview?.objects.find(o => o.index === selectedIndex) ?? null,
  }
}

export type EditInspectionModel = ReturnType<typeof useEditInspection>
