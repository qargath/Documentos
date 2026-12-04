import {useLayoutEffect,useRef} from 'react'
import {dirtyRasterRects} from '../pdf/raster-delta'

// This canvas stays mounted across revisions of the same page. The incoming
// raster is already complete; update the visible pixels synchronously before
// the browser paints the new object overlays. Never clear it between frames.
export function RasterSurface({frame,label}:{frame:ImageData;label:string}){
  const ref=useRef<HTMLCanvasElement>(null)
  const previous=useRef<ImageData|null>(null)
  useLayoutEffect(()=>{
    const canvas=ref.current
    if(!canvas||previous.current===frame)return
    const old=previous.current
    const ctx=canvas.getContext('2d')
    if(!ctx)return
    if(!old||canvas.width!==frame.width||canvas.height!==frame.height){
      canvas.width=frame.width
      canvas.height=frame.height
      ctx.putImageData(frame,0,0)
    }else{
      for(const rect of dirtyRasterRects(old.data,frame.data,frame.width,frame.height)){
        ctx.putImageData(frame,0,0,rect.x,rect.y,rect.width,rect.height)
      }
    }
    previous.current=frame
  },[frame])
  return <canvas ref={ref} role="img" aria-label={label} className="pointer-events-none absolute inset-0 h-full w-full select-none"/>
}
