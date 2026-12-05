import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url'
import { createInspectionEngine, inspectPage } from './edit-inspection'
import { editObject, editTextWithFallback, editParagraph, editSelection, deleteSelection, prepareTextDraft, type EditRequest } from './edit-object'

let engine: ReturnType<typeof createInspectionEngine> | undefined
self.addEventListener('message', async (event: MessageEvent<{ id: number; bytes: Uint8Array; pageIndex: number; action?: EditRequest; draftIndex?: number; paragraphPreview?:boolean }>) => {
  const { id, bytes, pageIndex, action, draftIndex, paragraphPreview } = event.data
  try {
    engine ??= fetch(wasmUrl).then(response => {
      if (!response.ok) throw new Error('No se pudo cargar el motor PDFium local.')
      return response.arrayBuffer()
    }).then(createInspectionEngine)
    const instance = await engine
    if (draftIndex !== undefined) self.postMessage({id,draft:prepareTextDraft(instance,bytes,pageIndex,draftIndex)})
    else if(action?.kind==='paragraph') {
      const result=editParagraph(instance,bytes,pageIndex,action)
      self.postMessage({id,bytes:result.bytes,region:result.region,font:result.substitutions.join(', '),strategy:result.substitutions.length?'substitute':'native',...(paragraphPreview?{inspection:inspectPage(instance,result.bytes,pageIndex)}:{})})
    }
    else if(action?.kind==='text') {
      const result=editTextWithFallback(instance,bytes,pageIndex,action)
      self.postMessage({id,bytes:result.bytes,strategy:result.strategy,font:result.font})
    }
    else if (action) self.postMessage({ id, bytes: action.kind==='selection'?editSelection(instance,bytes,pageIndex,action):action.kind==='deleteSelection'?deleteSelection(instance,bytes,pageIndex,action):editObject(instance, bytes, pageIndex, action) })
    else self.postMessage({ id, inspection: inspectPage(instance, bytes, pageIndex) })
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  }
})
