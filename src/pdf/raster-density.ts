import {MAX_PIXELS,type RasterFormat} from './conversion-layout.ts'
import {tiffMetadata,type Density} from './tiff.ts'
const ascii=(b:Uint8Array,p:number,n:number)=>String.fromCharCode(...b.subarray(p,p+n))
function join(parts:Uint8Array[]){const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let offset=0;for(const p of parts){out.set(p,offset);offset+=p.length}return out}
function crc32(bytes:Uint8Array){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let j=0;j<8;j++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}return (crc^0xffffffff)>>>0}
function pngChunks(b:Uint8Array){
  if(b.length<8||b[0]!==137||ascii(b,1,3)!=='PNG')throw new Error('PNG inválido.')
  const v=new DataView(b.buffer,b.byteOffset,b.length),out:{kind:string;start:number;end:number;data:Uint8Array}[]=[]
  for(let p=8;p+12<=b.length;){
    const n=v.getUint32(p),end=p+12+n,kind=ascii(b,p+4,4)
    if(end>b.length)throw new Error('Bloque PNG incompleto.')
    out.push({kind,start:p,end,data:b.subarray(p+8,p+8+n)});p=end
    if(kind==='IEND')return out
  }
  throw new Error('PNG incompleto.')
}
function pngChunk(kind:string,data:Uint8Array){
  const b=new Uint8Array(12+data.length),v=new DataView(b.buffer)
  v.setUint32(0,data.length);b.set(new TextEncoder().encode(kind),4);b.set(data,8);v.setUint32(b.length-4,crc32(b.subarray(4,b.length-4)));return b
}
function jpegSegments(b:Uint8Array){
  if(b[0]!==255||b[1]!==216)throw new Error('JPEG inválido.')
  const out:{marker:number;data:number;end:number}[]=[]
  for(let p=2;p+4<=b.length;){
    if(b[p++]!==255)break
    while(b[p]===255)p++
    const marker=b[p++]
    if(marker===0xda||marker===0xd9)break
    if(marker===1||(marker>=0xd0&&marker<=0xd7))continue
    const n=b[p]*256+b[p+1],end=p+n
    if(n<2||end>b.length)throw new Error('Segmento JPEG incompleto.')
    out.push({marker,data:p+2,end});p=end
  }
  return out
}
function webpChunks(b:Uint8Array){
  if(b.length<12||ascii(b,0,4)!=='RIFF'||ascii(b,8,4)!=='WEBP')throw new Error('WebP inválido.')
  const v=new DataView(b.buffer,b.byteOffset,b.length),end=v.getUint32(4,true)+8,out:{kind:string;data:Uint8Array;chunk:Uint8Array}[]=[]
  if(end!==b.length)throw new Error('WebP incompleto.')
  for(let p=12;p+8<=end;){
    const n=v.getUint32(p+4,true),next=p+8+n+(n&1)
    if(next>end)throw new Error('Bloque WebP incompleto.')
    out.push({kind:ascii(b,p,4),data:b.subarray(p+8,p+8+n),chunk:b.subarray(p,next)});p=next
  }
  return out
}
function webpChunk(kind:string,data:Uint8Array){
  const b=new Uint8Array(8+data.length+(data.length&1))
  b.set(new TextEncoder().encode(kind));new DataView(b.buffer).setUint32(4,data.length,true);b.set(data,8);return b
}
function exifDensity(dpi:number){
  const b=new Uint8Array(66),v=new DataView(b.buffer)
  v.setUint16(0,0x4949,true);v.setUint16(2,42,true);v.setUint32(4,8,true);v.setUint16(8,3,true)
  ;[[282,5,50],[283,5,58],[296,3,2]].forEach(([tag,type,value],i)=>{const p=10+i*12;v.setUint16(p,tag,true);v.setUint16(p+2,type,true);v.setUint32(p+4,1,true);v.setUint32(p+8,value,true)})
  for(const p of [50,58]){v.setUint32(p,dpi,true);v.setUint32(p+4,1,true)}
  return b
}
export function assertStaticRaster(bytes:Uint8Array,format:RasterFormat){
  let width=0,height=0
  if(format==='tiff')return // The TIFF decoder validates the directory before allocating.
  if(format==='png'){
    const chunks=pngChunks(bytes)
    if(chunks.some(c=>c.kind==='acTL'))throw new Error('PNG animado no compatible.')
    const header=chunks[0]
    if(header?.kind!=='IHDR'||header.data.length!==13)throw new Error('Cabecera PNG inválida.')
    const v=new DataView(header.data.buffer,header.data.byteOffset,header.data.length)
    width=v.getUint32(0);height=v.getUint32(4)
  }else if(format==='jpeg'){
    const sof=jpegSegments(bytes).find(s=>[0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(s.marker))
    if(!sof||sof.end-sof.data<6)throw new Error('Dimensiones JPEG no disponibles.')
    const v=new DataView(bytes.buffer,bytes.byteOffset+sof.data,sof.end-sof.data)
    height=v.getUint16(1);width=v.getUint16(3)
  }else{
    const chunks=webpChunks(bytes)
    if(chunks.some(c=>c.kind==='ANIM'||c.kind==='ANMF'))throw new Error('WebP animado no compatible.')
    const extended=chunks.find(c=>c.kind==='VP8X')?.data
    const lossy=chunks.find(c=>c.kind==='VP8 ')?.data
    const lossless=chunks.find(c=>c.kind==='VP8L')?.data
    if(extended?.length===10){width=1+extended[4]+(extended[5]<<8)+(extended[6]<<16);height=1+extended[7]+(extended[8]<<8)+(extended[9]<<16)}
    else if(lossy&&lossy.length>=10&&lossy[3]===157&&lossy[4]===1&&lossy[5]===42){width=(lossy[6]+(lossy[7]<<8))&0x3fff;height=(lossy[8]+(lossy[9]<<8))&0x3fff}
    else if(lossless&&lossless.length>=5&&lossless[0]===47){const v=new DataView(lossless.buffer,lossless.byteOffset,lossless.length).getUint32(1,true);width=1+(v&0x3fff);height=1+((v>>>14)&0x3fff)}
  }
  if(![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=32767)||width*height>MAX_PIXELS)throw new Error('Dimensiones de imagen fuera de los límites.')
}
export function readRasterMetadata(bytes:Uint8Array,format:RasterFormat):{density?:Density;orientation:number}{
  let density:Density|undefined,orientation=1
  try{
    if(format==='tiff')return tiffMetadata(bytes)
    if(format==='png'){
      const chunks=pngChunks(bytes),phys=chunks.find(c=>c.kind==='pHYs')?.data
      if(phys?.length===9&&phys[8]===1){const v=new DataView(phys.buffer,phys.byteOffset,9);density={x:v.getUint32(0)*.0254,y:v.getUint32(4)*.0254}}
      const exif=chunks.find(c=>c.kind==='eXIf')?.data
      if(exif){const m=tiffMetadata(exif);orientation=m.orientation;density=m.density??density}
    }else if(format==='jpeg'){
      for(const s of jpegSegments(bytes)){
        if(s.marker===0xe0&&s.end-s.data>=14&&ascii(bytes,s.data,5)==='JFIF\0'){
          const unit=bytes[s.data+7],v=new DataView(bytes.buffer,bytes.byteOffset+s.data,s.end-s.data)
          if([1,2].includes(unit))density??={x:v.getUint16(8)*(unit===2?2.54:1),y:v.getUint16(10)*(unit===2?2.54:1)}
        }
        if(s.marker===0xe1&&ascii(bytes,s.data,6)==='Exif\0\0'){try{const m=tiffMetadata(bytes.subarray(s.data+6,s.end));orientation=m.orientation;density=m.density??density}catch{/* malformed optional metadata */}}
      }
    }else{
      const chunks=webpChunks(bytes),exif=chunks.find(c=>c.kind==='EXIF')?.data
      if(exif){const m=tiffMetadata(exif,ascii(exif,0,6)==='Exif\0\0'?6:0);density=m.density;orientation=m.orientation}
    }
  }catch{/* unsupported optional metadata uses configured fallback */}
  if(density&&(![density.x,density.y].every(n=>Number.isFinite(n)&&n>0)))density=undefined
  return {density,orientation}
}
export function writeRasterDensity(bytes:Uint8Array,format:Exclude<RasterFormat,'tiff'>,dpi:number,width:number,height:number){
  if(!Number.isInteger(dpi)||dpi<1||dpi>2400)throw new Error('DPI inválidos.')
  if(format==='png'){
    const chunks=pngChunks(bytes),data=new Uint8Array(9),v=new DataView(data.buffer),ppm=Math.round(dpi/.0254)
    v.setUint32(0,ppm);v.setUint32(4,ppm);data[8]=1
    const parts=[bytes.subarray(0,8)]
    for(const c of chunks){if(c.kind==='pHYs'||c.kind==='eXIf')continue;parts.push(bytes.subarray(c.start,c.end));if(c.kind==='IHDR')parts.push(pngChunk('pHYs',data))}
    return join(parts)
  }
  if(format==='jpeg'){
    const segment=jpegSegments(bytes).find(s=>s.marker===0xe0&&s.end-s.data>=14&&ascii(bytes,s.data,5)==='JFIF\0')
    if(segment){const out=bytes.slice(),v=new DataView(out.buffer);out[segment.data+7]=1;v.setUint16(segment.data+8,dpi);v.setUint16(segment.data+10,dpi);return out}
    const jfif=Uint8Array.of(255,224,0,16,74,70,73,70,0,1,1,1,0,0,0,0,0,0),v=new DataView(jfif.buffer)
    v.setUint16(12,dpi);v.setUint16(14,dpi)
    return join([bytes.subarray(0,2),jfif,bytes.subarray(2)])
  }
  const chunks=webpChunks(bytes),old=chunks.find(c=>c.kind==='VP8X')?.data,extended=old?old.slice():new Uint8Array(10)
  if(extended.length!==10||width<1||height<1||width>0x1000000||height>0x1000000||extended[0]&2)throw new Error('WebP no compatible.')
  extended[0]|=8
  for(let i=0;i<3;i++){extended[4+i]=((width-1)>>(8*i))&255;extended[7+i]=((height-1)>>(8*i))&255}
  const parts=[webpChunk('VP8X',extended),...chunks.filter(c=>c.kind!=='VP8X'&&c.kind!=='EXIF').map(c=>c.chunk),webpChunk('EXIF',exifDensity(dpi))]
  const header=new Uint8Array(12);header.set(new TextEncoder().encode('RIFF'));header.set(new TextEncoder().encode('WEBP'),8)
  new DataView(header.buffer).setUint32(4,4+parts.reduce((n,p)=>n+p.length,0),true)
  return join([header,...parts])
}
