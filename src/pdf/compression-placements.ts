import type { ImagePlacement } from './compression.ts'
import { withDocumentPage,withMemory,readBytes,type Engine } from './edit-inspection.ts'

export function placements(e:Engine,bytes:Uint8Array,lengths:Set<number>):ImagePlacement[]|null {
  if(!lengths.size)return []
  return withDocumentPage(e,bytes,0,(doc,first)=>{
    if(e.FPDF_GetSecurityHandlerRevision(doc)>=0)throw new Error('El PDF está protegido.')
    const result:ImagePlacement[]=[]
    let stored=0
    for(let i=0;i<e.FPDF_GetPageCount(doc);i++) {
      const page=i===0?first:e.FPDF_LoadPage(doc,i)
      if(!page)return null
      try {
        const count=e.FPDFPage_CountObjects(page)
        if(count<0)return null
        for(let j=0;j<count;j++) {
          const obj=e.FPDFPage_GetObject(page,j)
          if(!obj)return null
          const type=e.FPDFPageObj_GetType(obj)
          if(type===5)return null
          if(type!==3)continue
          const length=e.FPDFImageObj_GetImageDataRaw(obj,0,0)
          if(!lengths.has(length))continue
          if(!length||length>64*1024*1024||stored+length>128*1024*1024)return null
          const size=withMemory(e,24,p=>{
            if(!e.FPDFPageObj_GetMatrix(obj,p))return null
            const [a,b,c,d]=[0,4,8,12].map(n=>e.pdfium.getValue(p+n,'float'))
            // Lengths of the transformed unit-square axes, including rotation.
            return [Math.hypot(a,b),Math.hypot(c,d)]
          })
          if(!size||!size.every(n=>Number.isFinite(n)&&n>0))return null
          const raw=withMemory(e,length,p=>e.FPDFImageObj_GetImageDataRaw(obj,p,length)===length?readBytes(e,p,length):null)
          if(!raw)return null
          result.push({raw,widthPt:size[0],heightPt:size[1]})
          stored+=length
        }
      }finally{if(i!==0)e.FPDF_ClosePage(page)}
    }
    return result
  })
}

