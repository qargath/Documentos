import { MAX_OUTPUT, MAX_PIXELS } from './conversion-layout.ts'
export type Density={x:number;y:number}
type Entry={tag:number;type:number;values:number[]}
const sizes:Record<number,number>={1:1,2:1,3:2,4:4,5:8}
export function tiffDirectory(bytes:Uint8Array,offset=0){
  if(offset<0||bytes.length-offset<8)throw new Error('Cabecera TIFF incompleta.')
  const d=new DataView(bytes.buffer,bytes.byteOffset+offset,bytes.length-offset)
  const little=d.getUint16(0)===0x4949
  if(!little&&d.getUint16(0)!==0x4d4d||d.getUint16(2,little)!==42)throw new Error('TIFF clásico no válido (BigTIFF no compatible).')
  const u16=(p:number)=>d.getUint16(p,little),u32=(p:number)=>d.getUint32(p,little)
  const ifd=u32(4)
  if(ifd<8||ifd+2>d.byteLength)throw new Error('Directorio TIFF inválido.')
  const count=u16(ifd)
  if(count>4096||ifd+2+count*12+4>d.byteLength)throw new Error('Directorio TIFF incompleto.')
  const tags=new Map<number,Entry>()
  for(let i=0;i<count;i++){
    const p=ifd+2+i*12,tag=u16(p),type=u16(p+2),n=u32(p+4),size=sizes[type]
    if(!size||n>1_000_000)continue
    const start=n*size<=4?p+8:u32(p+8)
    if(start+n*size>d.byteLength)throw new Error('Datos TIFF fuera del archivo.')
    const values:number[]=[]
    for(let j=0;j<n;j++){
      const q=start+j*size
      values.push(type===3?u16(q):type===4?u32(q):type===5?u32(q)/u32(q+4):d.getUint8(q))
    }
    tags.set(tag,{tag,type,values})
  }
  return {tags,next:u32(ifd+2+count*12),little}
}
export function tiffMetadata(bytes:Uint8Array,offset=0){
  const {tags}=tiffDirectory(bytes,offset)
  const unit=tags.get(296)?.values[0]??2,x=tags.get(282)?.values[0],y=tags.get(283)?.values[0]
  return {orientation:tags.get(274)?.values[0]??1,density:x&&y&&[2,3].includes(unit)&&Number.isFinite(x)&&Number.isFinite(y)?{x:x*(unit===3?2.54:1),y:y*(unit===3?2.54:1)}:undefined}
}
// RGB 8-bit classic TIFF, one contiguous uncompressed strip. Rows can be
// written incrementally so a large TIFF never needs a second full RGBA buffer.
export function createTiffWriter(width:number,height:number,dpi:number){
  if(![width,height].every(n=>Number.isInteger(n)&&n>0)||!Number.isFinite(dpi)||dpi<=0||width*height>MAX_PIXELS)throw new Error('TIFF fuera de los límites.')
  const count=14,ifd=8,extra=ifd+2+count*12+4,bits=extra,xres=bits+6,yres=xres+8,start=yres+8
  const length=width*height*3
  if(start+length>MAX_OUTPUT)throw new Error('El TIFF supera el límite de 512 MiB.')
  const out=new Uint8Array(start+length),v=new DataView(out.buffer)
  v.setUint16(0,0x4949,true);v.setUint16(2,42,true);v.setUint32(4,ifd,true);v.setUint16(ifd,count,true)
  const entries=[[256,4,1,width],[257,4,1,height],[258,3,3,bits],[259,3,1,1],[262,3,1,2],[273,4,1,start],[274,3,1,1],[277,3,1,3],[278,4,1,height],[279,4,1,length],[282,5,1,xres],[283,5,1,yres],[284,3,1,1],[296,3,1,2]]
  entries.forEach(([tag,type,n,value],i)=>{const p=ifd+2+i*12;v.setUint16(p,tag,true);v.setUint16(p+2,type,true);v.setUint32(p+4,n,true);v.setUint32(p+8,value,true)})
  for(let i=0;i<3;i++)v.setUint16(bits+i*2,8,true)
  for(const p of [xres,yres]){v.setUint32(p,Math.round(dpi*1000),true);v.setUint32(p+4,1000,true)}
  let written=0
  return {writeRows(rgba:Uint8Array|Uint8ClampedArray){
    if(rgba.length%(width*4)||written+rgba.length/4>width*height)throw new Error('Filas TIFF inválidas.')
    let dest=start+written*3
    for(let i=0;i<rgba.length;i+=4){const a=rgba[i+3]/255;out[dest++]=Math.round(rgba[i]*a+255*(1-a));out[dest++]=Math.round(rgba[i+1]*a+255*(1-a));out[dest++]=Math.round(rgba[i+2]*a+255*(1-a))}
    written+=rgba.length/4
  },finish(){if(written!==width*height)throw new Error('TIFF incompleto.');return out}}
}
function unpackBits(input:Uint8Array,length:number){
  const out=new Uint8Array(length);let i=0,j=0
  while(i<input.length&&j<length){
    const n=(input[i++]<<24)>>24
    if(n>=0){const count=n+1;if(i+count>input.length||j+count>length)throw new Error('PackBits inválido.');out.set(input.subarray(i,i+count),j);i+=count;j+=count}
    else if(n!==-128){const count=1-n;if(i>=input.length||j+count>length)throw new Error('PackBits inválido.');out.fill(input[i++],j,j+count);j+=count}
  }
  if(j!==length)throw new Error('Tira TIFF incompleta.')
  return out
}
async function inflate(input:Uint8Array,length:number){
  const reader=new Blob([new Uint8Array(input)]).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
  const out=new Uint8Array(length);let offset=0
  try{while(true){const {done,value}=await reader.read();if(done)break;if(offset+value.length>length){await reader.cancel();throw new Error('Tira TIFF excede el tamaño esperado.')}out.set(value,offset);offset+=value.length}}
  finally{reader.releaseLock()}
  if(offset!==length)throw new Error('Tira TIFF incompleta.')
  return out
}
// TIFF LZW uses MSB-first codes and early-change dictionary growth.
function lzw(input:Uint8Array,length:number){
  const out=new Uint8Array(length),prefix=new Int16Array(4096),suffix=new Uint8Array(4096),stack=new Uint8Array(4096)
  let bit=0,pos=0,next=258,bits=9,old=-1,first=0
  while(bit+bits<=input.length*8){
    let code=0
    for(let j=0;j<bits;j++,bit++)code=(code<<1)|((input[bit>>3]>>(7-(bit&7)))&1)
    if(code===256){next=258;bits=9;old=-1;continue}
    if(code===257)break
    const current=code;let n=0
    if(code===next&&old>=0){stack[n++]=first;code=old}
    else if(code>=next)throw new Error('LZW TIFF inválido.')
    while(code>=258){if(code>=next||n>=4095)throw new Error('LZW TIFF inválido.');stack[n++]=suffix[code];code=prefix[code]}
    if(code>255)throw new Error('LZW TIFF inválido.')
    first=code;stack[n++]=first
    if(pos+n>length)throw new Error('Tira LZW excede el tamaño esperado.')
    while(n)out[pos++]=stack[--n]
    if(old>=0&&next<4096){prefix[next]=old;suffix[next]=first;next++;if(next===(1<<bits)-1&&bits<12)bits++}
    old=current
  }
  if(pos!==length)throw new Error('Tira LZW incompleta.')
  return out
}
export async function decodeTiff(bytes:Uint8Array){
  const {tags,next}=tiffDirectory(bytes)
  const get=(tag:number,fallback=0)=>tags.get(tag)?.values[0]??fallback
  const vals=(tag:number)=>tags.get(tag)?.values??[]
  const width=get(256),height=get(257),samples=get(277,1),photo=get(262),compression=get(259,1),predictor=get(317,1),rows=get(278,height)
  if(next)throw new Error('TIFF multipágina no compatible en esta versión. Separa sus páginas antes de importar.')
  if(![width,height,rows].every(n=>Number.isInteger(n)&&n>0)||width*height>MAX_PIXELS||width>32767||height>32767)throw new Error('Dimensiones TIFF fuera de los límites.')
  if(get(274,1)!==1||get(284,1)!==1||tags.has(322)||tags.has(34675)||get(339,1)!==1||get(266,1)!==1||![1,2].includes(predictor)||!vals(258).length||!vals(258).every(n=>n===8))throw new Error('TIFF no compatible: se requiere 8 bits, tiras contiguas, orientación normal y sin perfil ICC.')
  if(!((photo===2&&samples===3)||([0,1].includes(photo)&&samples===1))||![1,5,8,32946,32773].includes(compression))throw new Error('TIFF no compatible: RGB o gris sin alfa, con tiras sin compresión, LZW, Deflate o PackBits.')
  const offsets=vals(273),lengths=vals(279),strips=Math.ceil(height/rows)
  if(offsets.length!==strips||lengths.length!==strips)throw new Error('Tiras TIFF incompletas.')
  const rgba=new Uint8ClampedArray(width*height*4)
  for(let s=0;s<strips;s++){
    const offset=offsets[s],length=lengths[s],expected=Math.min(rows,height-s*rows)*width*samples
    if(offset<0||length<1||offset+length>bytes.length)throw new Error('Tira TIFF fuera del archivo.')
    const input=bytes.subarray(offset,offset+length)
    const data=compression===1?input.slice():compression===32773?unpackBits(input,expected):compression===5?lzw(input,expected):await inflate(input,expected)
    if(data.length!==expected)throw new Error('Tira TIFF con longitud incorrecta.')
    if(predictor===2)for(let j=0;j<data.length;j+=width*samples)for(let i=samples;i<width*samples;i++)data[j+i]=(data[j+i]+data[j+i-samples])&255
    for(let i=0,j=s*rows*width*4;i<data.length;i+=samples,j+=4){
      const g=photo===0?255-data[i]:data[i]
      rgba[j]=g;rgba[j+1]=samples===3?data[i+1]:g;rgba[j+2]=samples===3?data[i+2]:g;rgba[j+3]=255
    }
  }
  return {width,height,rgba,density:tiffMetadata(bytes).density}
}
