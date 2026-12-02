import { PDFDocument } from 'pdf-lib'
import type { PageRevision } from '../document.ts'

export async function mergePdfs(
  files: { id: string; bytes: Uint8Array }[],
  pages: { fileId: string; sourceIndex: number; revision?: PageRevision }[],
): Promise<Uint8Array> {
  const loaded = new Map<string, PDFDocument>()
  for (const file of files) {
    loaded.set(file.id, await PDFDocument.load(file.bytes, { updateMetadata: false }))
  }

  const output = await PDFDocument.create()
  for (const page of pages) {
    const original = loaded.get(page.fileId)
    if (!original || !Number.isInteger(page.sourceIndex) || page.sourceIndex < 0 || page.sourceIndex >= original.getPageCount()) throw new Error('Falta una página original.')
    const source = page.revision ? await PDFDocument.load(page.revision.bytes,{updateMetadata:false}) : original
    const index = page.revision ? 0 : page.sourceIndex
    const count = source.getPageCount()
    if (index >= count || (page.revision && count!==1)) {
      throw new Error('Falta una página de alguno de los archivos.')
    }
    const [copied] = await output.copyPages(source, [index])
    if (!copied) throw new Error('Falta una página de alguno de los archivos.')
    output.addPage(copied)
  }

  const first = files[0] ? loaded.get(files[0].id) : undefined
  const title = first?.getTitle()
  if (title) output.setTitle(title)
  output.setProducer('Document♥s')
  return output.save({ useObjectStreams: true })
}
