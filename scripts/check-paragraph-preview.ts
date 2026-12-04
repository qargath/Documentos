import assert from 'node:assert/strict'
import {paragraphPreviewCrop} from '../src/pdf/paragraph-preview.ts'
import type {PdfBounds} from '../src/pdf/edit-inspection.ts'
const obj=(bounds:PdfBounds)=>({bounds})
const transform=[2,0,0,-2,0,400]
assert.deepEqual(paragraphPreviewCrop([obj([20,120,120,150])],[obj([20,130,110,150])],transform,400,400),{x:28,y:88,width:224,height:84})
assert.deepEqual(paragraphPreviewCrop([obj([20,120,120,150])],[obj([20,90,140,150])],transform,400,400),{x:28,y:88,width:264,height:144})
assert.deepEqual(paragraphPreviewCrop([],[obj([0,0,200,200])],transform,400,400),{x:0,y:0,width:400,height:400})
assert.throws(()=>paragraphPreviewCrop([],[],transform,400,400),/delimitar/)
console.log('recorte de vista de párrafo: extensión, reducción y límites ok')
