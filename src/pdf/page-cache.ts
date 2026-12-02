import { PDFArray, PDFDocument, PDFName } from 'pdf-lib'
import type { DocPage, PageRevision } from '../document.ts'

export type WorkingPage = { bytes: Uint8Array; pageIndex: number; isolated: boolean }

// Preserve the existing full-document path for PDFs whose semantics may
// depend on catalog-level resources, annotations or cross-page structure.
function canIsolate(doc: PDFDocument): boolean {
  if (['AcroForm','OCProperties','StructTreeRoot','Perms','Collection','Extensions','NeedsRendering'].some(key=>doc.catalog.has(PDFName.of(key)))) return false
  return doc.getPages().every(page=>{
    const annots=page.node.lookupMaybe(PDFName.of('Annots'),PDFArray)
    return !annots?.size()&&!page.node.has(PDFName.of('StructParents'))
  })
}

export async function openWorkingPage(bytes:Uint8Array,pageIndex:number):Promise<WorkingPage> {
  const source=await PDFDocument.load(bytes,{updateMetadata:false})
  if(!Number.isInteger(pageIndex)||pageIndex<0||pageIndex>=source.getPageCount())throw new Error('La página no existe.')
  if(!canIsolate(source))return {bytes,pageIndex,isolated:false}
  if(source.getPageCount()===1)return {bytes,pageIndex:0,isolated:true}
  const single=await PDFDocument.create({updateMetadata:false})
  const [page]=await single.copyPages(source,[pageIndex])
  single.addPage(page)
  return {bytes:await single.save({useObjectStreams:true}),pageIndex:0,isolated:true}
}

export function pageWorkingKey(page:Pick<DocPage,'fileId'|'sourceIndex'|'revision'>):string {
  return page.fileId+':'+page.sourceIndex+':'+(page.revision?.id??'original')
}

export function revisionInput(revision:PageRevision):WorkingPage {
  return {bytes:revision.bytes,pageIndex:0,isolated:true}
}

// Reassemble an intact source without replacing its page tree or catalog.
// Only the edited page's content and resource dictionary are transplanted;
// untouched pages keep their own content streams and indirect references.
export async function materializeRevisions(bytes:Uint8Array,pages:Pick<DocPage,'sourceIndex'|'revision'>[]):Promise<Uint8Array> {
  const edited=pages.filter(p=>p.revision)
  if(!edited.length)return new Uint8Array(bytes)
  const target=await PDFDocument.load(bytes,{updateMetadata:false})
  if(!canIsolate(target))throw new Error('La estructura del documento requiere edición completa.')
  const count=target.getPageCount()
  const seen=new Set<number>()
  for(const entry of edited) {
    if(!Number.isInteger(entry.sourceIndex)||entry.sourceIndex<0||entry.sourceIndex>=count||seen.has(entry.sourceIndex))throw new Error('Revisión de página inválida.')
    seen.add(entry.sourceIndex)
    const source=await PDFDocument.load(entry.revision!.bytes,{updateMetadata:false})
    if(source.getPageCount()!==1||!canIsolate(source))throw new Error('La revisión no contiene una página compatible.')
    const original=target.getPage(entry.sourceIndex)
    const [copy]=await target.copyPages(source,[0])
    const contents=PDFName.of('Contents'),resources=PDFName.of('Resources')
    const content=copy.node.get(contents)
    if(content)original.node.set(contents,content)
    else original.node.delete(contents)
    const dictionary=copy.node.Resources()
    if(dictionary)original.node.set(resources,dictionary)
    else original.node.set(resources,target.context.obj({}))
    // copyPages registers a leaf; it was never added to the page tree.
    target.context.delete(copy.ref)
  }
  const result=await target.save({useObjectStreams:true})
  const reopened=await PDFDocument.load(result,{updateMetadata:false})
  if(reopened.getPageCount()!==count)throw new Error('La cantidad de páginas cambió durante el armado.')
  return result
}
