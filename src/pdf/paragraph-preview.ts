import {viewportRectangle,type Rectangle} from './edit-geometry.ts'
import type {PdfObject} from './edit-inspection.ts'

export type PreviewCrop={x:number;y:number;width:number;height:number}

// Include the former block as well as the new one, so shortening a
// paragraph also shows the area that was cleared. Never crop away text
// that extends past its previous boundaries.
export function paragraphPreviewCrop(before:Pick<PdfObject,'bounds'>[],after:Pick<PdfObject,'bounds'>[],transform:readonly number[],width:number,height:number):PreviewCrop{
  if(!after.length||!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1)throw Error('No se pudo delimitar el párrafo.')
  const rectangles:Rectangle[]=[...before,...after].map(o=>viewportRectangle(o.bounds,transform,width,height))
  const padding=12
  const x=Math.max(0,Math.min(width-1,Math.floor(Math.min(...rectangles.map(r=>r[0]*width)))-padding))
  const y=Math.max(0,Math.min(height-1,Math.floor(Math.min(...rectangles.map(r=>r[1]*height)))-padding))
  const right=Math.min(width,Math.max(x+1,Math.ceil(Math.max(...rectangles.map(r=>(r[0]+r[2])*width))-1e-7)+padding))
  const bottom=Math.min(height,Math.max(y+1,Math.ceil(Math.max(...rectangles.map(r=>(r[1]+r[3])*height))-1e-7)+padding))
  return {x,y,width:right-x,height:bottom-y}
}
