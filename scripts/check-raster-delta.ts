import assert from 'node:assert/strict'
import {dirtyRasterRects} from '../src/pdf/raster-delta.ts'

const width=131,height=75
const old=new Uint8ClampedArray(width*height*4).fill(255)
const next=old.slice()
const at=(x:number,y:number)=>(y*width+x)*4
assert.deepEqual(dirtyRasterRects(old,next,width,height),[])
next[at(3,4)]=0
next[at(4,4)+3]=0
next[at(129,74)+1]=17
assert.deepEqual(dirtyRasterRects(old,next,width,height),[{x:3,y:4,width:2,height:1},{x:129,y:74,width:1,height:1}])
const patched=old.slice()
for(const rect of dirtyRasterRects(old,next,width,height)){
  for(let y=rect.y;y<rect.y+rect.height;y++){
    const start=at(rect.x,y)
    patched.set(next.subarray(start,start+rect.width*4),start)
  }
}
assert.deepEqual(patched,next)
// Moving or deleting a mark changes both its former and its new location.
const moved=next.slice()
moved.set(old.subarray(at(3,4),at(3,4)+8),at(3,4))
moved[at(66,10)]=0
const regions=dirtyRasterRects(next,moved,width,height)
assert.deepEqual(regions,[{x:3,y:4,width:2,height:1},{x:66,y:10,width:1,height:1}])
assert.deepEqual(dirtyRasterRects(old,old,width,height),[])
assert.throws(()=>dirtyRasterRects(old,next,1,height),/Dimensiones/)
const unaligned=new Uint8ClampedArray(9).subarray(1)
const other=unaligned.slice();other[7]=255
assert.deepEqual(dirtyRasterRects(unaligned,other,2,1),[{x:1,y:0,width:1,height:1}])
console.log('raster diferencial: regiones exactas, movimiento, eliminación y alfa ok')
