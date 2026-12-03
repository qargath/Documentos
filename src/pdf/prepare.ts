import { PDFDocument } from 'pdf-lib'
import type { DocFile,DocPage } from '../document.ts'
import { mergePdfs } from './merge.ts'
import { materializeRevisions } from './page-cache.ts'

export async function prepareDocument(files:DocFile[],pages:DocPage[]):Promise<Uint8Array>{
  if(!files.length||!pages.length)throw new Error('No hay páginas para preparar.')
  const first=files[0]
  // Keep the original structure when the order is intact.
  const same=files.length===1&&pages.every((p,i)=>p.fileId===first.id&&p.sourceIndex===i)&&pages.length===(await PDFDocument.load(first.bytes,{updateMetadata:false})).getPageCount()
  const bytes=same?await materializeRevisions(first.bytes,pages):await mergePdfs(files,pages)
  const result=await PDFDocument.load(bytes,{updateMetadata:false})
  if(result.getPageCount()!==pages.length)throw new Error('El PDF preparado no tiene la cantidad de páginas esperada.')
  return bytes
}
