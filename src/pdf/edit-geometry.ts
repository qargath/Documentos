// PDF.js removed PageViewport.convertToViewportRectangle in v6.
// Use its public affine transform: [a,b,c,d,e,f].
export type Rectangle = [number,number,number,number]
export type InverseLinear = [number,number,number,number]

function checkedMatrix(matrix: readonly number[]) {
  if(matrix.length!==6 || !matrix.every(Number.isFinite))
    throw new Error('La matriz de coordenadas del PDF no es válida.')
  return matrix
}

export function viewportRectangle(bounds: Rectangle, matrix: readonly number[], width: number, height: number): Rectangle {
  const [a,b,c,d,e,f]=checkedMatrix(matrix)
  if(!bounds.every(Number.isFinite) || !Number.isFinite(width) || !Number.isFinite(height) || width<=0 || height<=0)
    throw new Error('Las dimensiones de la página no son válidas.')
  const [l,bot,r,t]=bounds
  const points=[[l,bot],[l,t],[r,bot],[r,t]].map(([x,y])=>[a*x+c*y+e,b*x+d*y+f])
  const xs=points.map(p=>p[0]), ys=points.map(p=>p[1])
  const left=Math.min(...xs), top=Math.min(...ys)
  return [left/width,top/height,(Math.max(...xs)-left)/width,(Math.max(...ys)-top)/height]
}

export function inverseLinear(matrix: readonly number[]): InverseLinear {
  const [a,b,c,d]=checkedMatrix(matrix)
  const det=a*d-b*c
  if(!Number.isFinite(det)||det===0)throw new Error('No se pudo invertir la matriz de la página.')
  return [d/det,-b/det,-c/det,a/det]
}

export function viewportDelta(dx:number,dy:number,inverse:InverseLinear,displayWidth:number,displayHeight:number,viewportWidth:number,viewportHeight:number):[number,number] {
  if(![dx,dy,displayWidth,displayHeight,viewportWidth,viewportHeight].every(Number.isFinite)||
    Math.min(displayWidth,displayHeight,viewportWidth,viewportHeight)<=0) throw new Error('No se pudo calcular el desplazamiento.')
  const [a,b,c,d]=inverse
  const x=dx*viewportWidth/displayWidth, y=dy*viewportHeight/displayHeight
  return [a*x+c*y,b*x+d*y]
}


// Offsets are UTF-16, as required by HTMLInputElement.setSelectionRange.
export function caretFromGlyphs(text:string,glyphs:{char:string;rect:Rectangle}[],x:number,y:number,objectRect:Rectangle):number {
  // Synthetic characters, ligatures and ambiguous maps must not corrupt offsets.
  if(glyphs.length&&glyphs.map(g=>g.char).join('')===text) {
    let offset=0,best=0,distance=Infinity
    for(const glyph of glyphs) {
      const [l,t,w,h]=glyph.rect
      const vertical=y<t?t-y:y>t+h?y-t-h:0
      const edges:[[number,number],[number,number]]=[[l,offset],[l+w,offset+glyph.char.length]]
      for(const [edge,index] of edges) {
        const d=Math.abs(x-edge)+vertical*4
        if(d<distance){distance=d;best=index}
      }
      offset+=glyph.char.length
    }
    return best
  }
  const fraction=Math.max(0,Math.min(1,(x-objectRect[0])/Math.max(objectRect[2],1e-8)))
  const chars=Array.from(text),count=Math.round(fraction*chars.length)
  return chars.slice(0,count).join('').length
}

export function viewportPoint(x:number,y:number,matrix:readonly number[],width:number,height:number):[number,number] {
  const [a,b,c,d,e,f]=checkedMatrix(matrix)
  return [(a*x+c*y+e)/width,(b*x+d*y+f)/height]
}


export type DragMotion = {x:number;y:number;duplicate:boolean}
export function dragMotion(dx:number,dy:number,shift:boolean,alt:boolean,duplicate:boolean):DragMotion {
  // Alt is latched once a real drag starts; releasing Alt cannot move the original.
  const copy=duplicate||(alt&&Math.hypot(dx,dy)>=4)
  if(!shift)return {x:dx,y:dy,duplicate:copy}
  return Math.abs(dx)>=Math.abs(dy)?{x:dx,y:0,duplicate:copy}:{x:0,y:dy,duplicate:copy}
}


export function toggleObjectSelection(selection:readonly number[],index:number):number[] {
  return selection.includes(index)?selection.filter(id=>id!==index):[...selection,index].sort((a,b)=>a-b)
}
