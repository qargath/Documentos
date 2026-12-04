export type DirtyRect={x:number;y:number;width:number;height:number}

// Compare the actual RGBA bytes, including antialiasing, transparency and
// all compositing effects. A tile is only dirty if at least one pixel differs.
export function dirtyRasterRects(previous:Uint8ClampedArray,next:Uint8ClampedArray,width:number,height:number,tile=64):DirtyRect[]{
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<=0||height<=0||!Number.isInteger(tile)||tile<=0||previous.length!==width*height*4||next.length!==previous.length)throw Error('Dimensiones de raster inválidas.')
  const aligned=previous.byteOffset%4===0&&next.byteOffset%4===0
  const a=aligned?new Uint32Array(previous.buffer,previous.byteOffset,width*height):null
  const b=aligned?new Uint32Array(next.buffer,next.byteOffset,width*height):null
  const dirty:DirtyRect[]=[]
  for(let y=0;y<height;y+=tile)for(let x=0;x<width;x+=tile){
    const endX=Math.min(width,x+tile),endY=Math.min(height,y+tile)
    let l=endX,t=endY,r=x-1,bottom=y-1
    for(let row=y;row<endY;row++)for(let col=x;col<endX;col++){
      const i=row*width+col,p=i*4
      const differs=a&&b?a[i]!==b[i]:previous[p]!==next[p]||previous[p+1]!==next[p+1]||previous[p+2]!==next[p+2]||previous[p+3]!==next[p+3]
      if(differs){l=Math.min(l,col);r=Math.max(r,col);t=Math.min(t,row);bottom=Math.max(bottom,row)}
    }
    if(r>=l)dirty.push({x:l,y:t,width:r-l+1,height:bottom-t+1})
  }
  return dirty
}
