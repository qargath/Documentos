import { PDFDocument, type PDFPage } from 'pdf-lib'
import type { PageRevision } from '../document.ts'

export async function mergePdfs(
  files: { id: string; bytes: Uint8Array }[],
  pages: { fileId: string; sourceIndex: number; revision?: PageRevision }[],
): Promise<Uint8Array> {
  if(!pages.length)throw new Error('No hay páginas para preparar.')
  const loaded=new Map<string,PDFDocument>()
  const sources=new Map(files.map(file=>[file.id,file.bytes]))
  const output=await PDFDocument.create()
  const copied:PDFPage[]=new Array(pages.length)
  // A single copyPages call per source shares the object copier and its
  // resource map, even when the destination order interleaves files.
  const groups=new Map<string,{bytes:Uint8Array;indices:number[];positions:number[];revision:boolean}>()
  for(let position=0;position<pages.length;position++){
    const page=pages[position],bytes=sources.get(page.fileId)
    if(!bytes)throw new Error('Falta un archivo original.')
    let original=loaded.get(page.fileId)
    if(!original){original=await PDFDocument.load(bytes,{updateMetadata:false});loaded.set(page.fileId,original)}
    if(!Number.isInteger(page.sourceIndex)||page.sourceIndex<0||page.sourceIndex>=original.getPageCount())throw new Error('Falta una página original.')
    const key=page.revision?'revision:'+page.revision.id:'file:'+page.fileId
    const input=page.revision?.bytes??bytes
    let group=groups.get(key)
    if(!group){group={bytes:input,indices:[],positions:[],revision:!!page.revision};groups.set(key,group)}
    if(group.bytes!==input)throw new Error('Identificador de revisión duplicado.')
    group.indices.push(page.revision?0:page.sourceIndex)
    group.positions.push(position)
  }
  for(const [key,group] of groups){
    const source=group.revision?await PDFDocument.load(group.bytes,{updateMetadata:false}):loaded.get(key.slice(5))!
    if(group.revision&&source.getPageCount()!==1)throw new Error('Revisión de página inválida.')
    const batch=await output.copyPages(source,group.indices)
    batch.forEach((page,i)=>{copied[group.positions[i]]=page})
  }
  for(let i=0;i<pages.length;i++){
    if(!copied[i])throw new Error('Falta una página en la copia.')
    output.addPage(copied[i])
  }
  const title=loaded.get(files[0]?.id??'')?.getTitle()
  if(title)output.setTitle(title)
  output.setProducer('Document♥s')
  return output.save({useObjectStreams:true})
}
