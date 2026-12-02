import { useEffect, useRef, useState } from 'react'
import type { DocFile, DocPage } from '../document'
import type { EditAction } from '../pdf/edit-object'
import type { Inspection, PdfObject } from '../pdf/edit-inspection'
import { loadPdf } from '../pdf/thumbs'

export type VisualObject = PdfObject & { rect: [number, number, number, number] }
type Preview = {
  url: string
  width: number
  height: number
  objects: VisualObject[]
  total: number
  imageOnly: boolean
  protected: boolean
  inverse: [number, number, number, number]
}
type PageResult = { file: DocFile; pageId: string; data: Preview }
type PageError = { file: DocFile; pageId: string; message: string }

export function useEditInspection(files: DocFile[], pages: DocPage[], active: boolean, onCommit: (file: DocFile, bytes: Uint8Array, label: string) => void) {
  const [pageId, setPageId] = useState<string | null>(null)
  const [result, setResult] = useState<PageResult | null>(null)
  const [failure, setFailure] = useState<PageError | null>(null)
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null)
  const [zoom, setZoom] = useState(100)
  const [mutating, setMutating] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  const mutationLock = useRef(false)
  const context = useRef({files, pages, active, onCommit})
  context.current = {files, pages, active, onCommit}
  const worker = useRef<Worker | null>(null)
  const serial = useRef(0)
  const current = pages.find(p => p.id === pageId) ?? pages[0]
  const file = files.find(f => f.id === current?.fileId)
  const currentId = current?.id
  const activePage = useRef(currentId)
  activePage.current = currentId
  const sourceIndex = current?.sourceIndex
  const pageIndex = current ? pages.findIndex(p => p.id === current.id) : 0
  const preview = active && result && result.file === file && result.pageId === currentId ? result.data : null
  const error = active && failure && failure.file === file && failure.pageId === currentId ? failure.message : null

  useEffect(() => {
    if (!active) return
    return () => { worker.current?.terminate(); worker.current = null }
  }, [active])

  useEffect(() => {
    setResult(null); setFailure(null); setSelectedIndex(null); setEditError(null)
    if (!active || !file || currentId === undefined || sourceIndex === undefined) return
    let stopped = false
    let objectUrl: string | null = null
    let task: ReturnType<typeof loadPdf> | undefined
    let cleanupWorker = () => {}
    const id = ++serial.current
    const targetFile = file
    const targetId = currentId
    const index = sourceIndex

    async function inspect() {
      try {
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
          w.postMessage({ id, bytes: targetFile.bytes, pageIndex: index })
        })
        // Attach the rejection handler immediately; PDF.js renders independently.
        const render = async () => {
          task = loadPdf(targetFile.bytes)
          const pdf = await task.promise
          const sheet = await pdf.getPage(index + 1)
          const base = sheet.getViewport({ scale: 1 })
          const viewport = sheet.getViewport({ scale: Math.min(2, 1800 / Math.max(base.width, base.height)) })
          const canvas = document.createElement('canvas')
          canvas.width = Math.ceil(viewport.width)
          canvas.height = Math.ceil(viewport.height)
          await sheet.render({ canvas, viewport }).promise
          const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
          canvas.width = 0; canvas.height = 0
          if (!blob) throw new Error('No se pudo dibujar la página.')
          return { blob, base, viewport }
        }
        const [data, rendered] = await Promise.all([inspection, render()])
        if (stopped) return
        const { base, viewport, blob } = rendered
        const objects = data.objects.map(o => {
          const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(o.bounds)
          const rect: VisualObject['rect'] = [
            Math.min(x1,x2)/viewport.width, Math.min(y1,y2)/viewport.height,
            Math.abs(x2-x1)/viewport.width, Math.abs(y2-y1)/viewport.height,
          ]
          return { ...o, rect }
        })
        objectUrl = URL.createObjectURL(blob)
        setResult({ file: targetFile, pageId: targetId, data: {
          url: objectUrl, width: base.width, height: base.height, objects, total: data.total, imageOnly: data.imageOnly, protected: data.protected,
          inverse: (() => { const [a,b,c,d] = viewport.transform; const det=a*d-b*c; return [d/det,-b/det,-c/det,a/det].map(v=>v) as Preview['inverse'] })(),
        } })
      } catch (err) {
        if (!stopped) setFailure({ file: targetFile, pageId: targetId, message: err instanceof Error ? err.message : String(err) })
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
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [active, file, currentId, sourceIndex])

  useEffect(() => {
    if (!active) return
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedIndex(null)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [active])

  function move(index: number) {
    if (mutationLock.current) return
    const next = pages[index]
    if (next) { setPageId(next.id); setSelectedIndex(null) }
  }

  async function apply(action: EditAction, label: string) {
    if (activePage.current !== currentId || context.current.files !== files || context.current.pages !== pages || !context.current.active || mutationLock.current || !active || !file || !preview || preview.protected || preview.imageOnly || sourceIndex===undefined) return
    if (!preview.objects.some(o=>o.index===action.index && [1,2,3].includes(o.type))) return
    mutationLock.current=true
    setMutating(true);setEditError(null)
    let w: Worker | null=null
    try {
      const result=await new Promise<Uint8Array>((resolve,reject)=>{
        w=new Worker(new URL('../pdf/edit-inspection.worker.ts',import.meta.url),{type:'module'})
        w.onmessage=(event:MessageEvent<{id:number;bytes?:Uint8Array;error?:string}>)=>{
          if(event.data.bytes) resolve(event.data.bytes)
          else reject(new Error(event.data.error??'No se pudo editar el objeto.'))
        }
        w.onerror=event=>reject(new Error(event.message||'Error del motor de edición.'))
        w.onmessageerror=()=>reject(new Error('Respuesta inválida del motor de edición.'))
        w.postMessage({id:1,bytes:file.bytes,pageIndex:sourceIndex,action})
      })
      const now=context.current
      if(activePage.current!==currentId||!now.active||!now.files.includes(file)||now.pages!==pages) throw new Error('El documento cambió durante la edición. No se aplicó la copia.')
      now.onCommit(file,result,label)
    } catch(error) {setEditError(error instanceof Error?error.message:String(error))}
    finally {
      if(w) (w as Worker).terminate()
      mutationLock.current=false
      setMutating(false)
    }
  }

  return {
    preview, error, editError, mutating, apply, pageIndex, move, zoom, setZoom,
    loading: !!(active && file && !preview && !error),
    selectedIndex,
    select: (index: number | null) => { if (!mutationLock.current) setSelectedIndex(index) },
    selected: preview?.objects.find(o => o.index === selectedIndex) ?? null,
  }
}

export type EditInspectionModel = ReturnType<typeof useEditInspection>
