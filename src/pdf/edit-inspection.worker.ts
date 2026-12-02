import wasmUrl from '@embedpdf/pdfium/pdfium.wasm?url'
import { createInspectionEngine, inspectPage } from './edit-inspection'
import { editObject, type EditAction } from './edit-object'

let engine: ReturnType<typeof createInspectionEngine> | undefined
self.addEventListener('message', async (event: MessageEvent<{ id: number; bytes: Uint8Array; pageIndex: number; action?: EditAction }>) => {
  const { id, bytes, pageIndex, action } = event.data
  try {
    engine ??= fetch(wasmUrl).then(response => {
      if (!response.ok) throw new Error('No se pudo cargar el motor PDFium local.')
      return response.arrayBuffer()
    }).then(createInspectionEngine)
    const instance = await engine
    if (action) self.postMessage({ id, bytes: editObject(instance, bytes, pageIndex, action) })
    else self.postMessage({ id, inspection: inspectPage(instance, bytes, pageIndex) })
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  }
})
