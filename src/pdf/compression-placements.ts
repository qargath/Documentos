import type { ImagePlacement } from './compression.ts'
import { withDocumentPage,withMemory,readBytes,type Engine } from './edit-inspection.ts'

type Linear=[number,number,number,number]
function compose(parent:Linear,child:Linear):Linear {
  const [a,b,c,d]=parent,[x,y,z,w]=child
  return [a*x+c*y,b*x+d*y,a*z+c*w,b*z+d*w]
}
export function placements(e:Engine,bytes:Uint8Array,lengths:Set<number>):ImagePlacement[]|null {
  if(!lengths.size)return []
  return withDocumentPage(e,bytes,0,(doc,first)=>{
    if(e.FPDF_GetSecurityHandlerRevision(doc)>=0)throw new Error('El PDF está protegido.')
    const result:ImagePlacement[]=[]
    const byLength=new Map<number,ImagePlacement[]>()
    let stored=0,visited=0
    function matrix(obj:number):Linear|null{
      return withMemory(e,24,p=>{
        if(!e.FPDFPageObj_GetMatrix(obj,p))return null
        const values=[0,4,8,12].map(n=>e.pdfium.getValue(p+n,'float')) as Linear
        return values.every(Number.isFinite)?values:null
      })
    }
    function visit(obj:number,parent:Linear,depth:number):boolean{
      if(!obj||depth>32||++visited>1_000_000)return false
      const type=e.FPDFPageObj_GetType(obj)
      if(type!==3&&type!==5)return true
      if(type===5){
        const local=matrix(obj),count=e.FPDFFormObj_CountObjects(obj)
        if(!local||count<0)return false
        const combined=compose(parent,local)
        for(let i=0;i<count;i++)if(!visit(e.FPDFFormObj_GetObject(obj,i),combined,depth+1))return false
        return true
      }
      const length=e.FPDFImageObj_GetImageDataRaw(obj,0,0)
      if(!lengths.has(length))return true
      if(!length||length>64*1024*1024)return false
      const local=matrix(obj)
      if(!local)return false
      const [a,b,c,d]=compose(parent,local)
      const widthPt=Math.hypot(a,b),heightPt=Math.hypot(c,d)
      if(![widthPt,heightPt].every(n=>Number.isFinite(n)&&n>0))return false
      const raw=withMemory(e,length,p=>e.FPDFImageObj_GetImageDataRaw(obj,p,length)===length?readBytes(e,p,length):null)
      if(!raw)return false
      const same=(byLength.get(length)??[]).find(p=>p.raw.every((v,i)=>v===raw[i]))
      if(same){
        same.widthPt=Math.max(same.widthPt,widthPt)
        same.heightPt=Math.max(same.heightPt,heightPt)
        return true
      }
      if(stored+length>192*1024*1024)return false
      const placement={raw,widthPt,heightPt}
      result.push(placement)
      const bucket=byLength.get(length)??[]
      bucket.push(placement);byLength.set(length,bucket);stored+=length
      return true
    }
    for(let i=0;i<e.FPDF_GetPageCount(doc);i++){
      const page=i===0?first:e.FPDF_LoadPage(doc,i)
      if(!page)return null
      try{
        const count=e.FPDFPage_CountObjects(page)
        if(count<0)return null
        for(let j=0;j<count;j++)if(!visit(e.FPDFPage_GetObject(page,j),[1,0,0,1],0))return null
      }finally{if(i!==0)e.FPDF_ClosePage(page)}
    }
    return result
  })
}
