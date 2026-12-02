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
