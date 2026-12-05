import type {PdfObject} from './edit-inspection.ts'
import {permitsFontEditing} from './font-policy.ts'

export type ParagraphAlignment='left'|'center'|'right'|'justify'
export type ParagraphWord={text:string;style:number}
export type ParagraphLine={objects:PdfObject[];baseline:number;left:number;right:number;size:number}
export type ParagraphRegion={id:string;indices:number[];text:string;words:ParagraphWord[];left:number;top:number;width:number;leading:number;alignment:ParagraphAlignment}
export type Paragraph={region?:ParagraphRegion;indices:number[];text:string;words:ParagraphWord[];left:number;top:number;width:number;leading:number;size:number;alignment:ParagraphAlignment;dominant:number}
export type ParagraphEdit={kind:'paragraph';indices:number[];text:string;alignment:ParagraphAlignment;width:number;leading:number;allowOverlap:boolean;left?:number;region?:ParagraphRegion}

const median=(values:number[])=>{const s=values.slice().sort((a,b)=>a-b);return s[Math.floor(s.length/2)]??0}
const em=(o:PdfObject)=>Math.abs((o.size??0)*(o.matrix?.[3]??1))
const baseline=(o:PdfObject)=>o.matrix?.[5]??o.bounds[1]
const left=(o:PdfObject)=>Math.min(o.bounds[0],o.matrix?.[4]??o.bounds[0])
const right=(o:PdfObject)=>o.bounds[2]
function paragraphGeometryEligible(o:PdfObject):boolean{
  const m=o.matrix
  return o.type===1&&!!m&&m[0]>0&&m[3]>0&&Math.abs(m[1])<m[0]*.02&&Math.abs(m[2])<m[3]*.02&&em(o)>0&&em(o)<500&&(o.renderMode??0)<=2&&(!o.embedded||permitsFontEditing(o.fontInfo))
}
export function paragraphEligible(o:PdfObject):boolean{return paragraphGeometryEligible(o)&&!!o.text?.trim()&&!/[\r\n]/.test(o.text)}
function linesOf(objects:PdfObject[]):ParagraphLine[]{
  const rows:PdfObject[][]=[]
  for(const o of objects.slice().sort((a,b)=>baseline(b)-baseline(a)||left(a)-left(b))){
    const row=rows[rows.length-1]
    if(row&&Math.abs(baseline(o)-median(row.map(baseline)))<=Math.max(1,Math.min(em(o),median(row.map(em)))*.25))row.push(o)
    else rows.push([o])
  }
  const result:ParagraphLine[]=[]
  for(const row of rows){
    const sorted=row.sort((a,b)=>left(a)-left(b))
    let group:PdfObject[]=[]
    const flush=()=>{if(group.length){result.push({objects:group,baseline:median(group.map(baseline)),left:Math.min(...group.map(left)),right:Math.max(...group.map(right)),size:median(group.map(em))});group=[]}}
    for(const o of sorted){
      // A large empty horizontal gap normally indicates another column.
      if(group.length&&left(o)-Math.max(...group.map(right))>Math.max(em(o),median(group.map(em)))*4)flush()
      group.push(o)
    }
    flush()
  }
  return result
}
function numbered(line:ParagraphLine){
  return /^\s*(?:\d{1,3}[º°.)]|\([a-z0-9]+\)|[•▪])(?:\s|$)/i.test(line.objects.map(o=>o.text).join(' '))
}
function adjacent(upper:ParagraphLine,lower:ParagraphLine){
  const size=Math.max(upper.size,lower.size),gap=upper.baseline-lower.baseline
  if(gap<size*.65||gap>size*1.85||Math.min(upper.size,lower.size)/size<.72||numbered(lower))return false
  const overlap=Math.min(upper.right,lower.right)-Math.max(upper.left,lower.left)
  return overlap>Math.min(upper.right-upper.left,lower.right-lower.left)*.45&&Math.abs(upper.left-lower.left)<size*4
}
function readLines(lines:ParagraphLine[]){
  const words:ParagraphWord[]=[]
  for(const line of lines){
    let last:PdfObject|undefined
    for(const item of line.objects){
      const raw=item.text??'',tokens=raw.trim().split(/\s+/u).filter(Boolean)
      if(!tokens.length)continue
      const previous=words[words.length-1]
      // PDF generators may split a word by font or glyph; use actual
      // geometric space as well as encoded separators.
      if(last&&previous&&!/\s$/.test(last.text??'')&&!/^\s/.test(raw)&&left(item)-right(last)<Math.min(em(item),em(last))*.12){
        previous.text+=tokens.shift()!
      }
      for(const token of tokens)words.push({text:token,style:item.index})
      last=item
    }
  }
  return words
}
export function describeParagraph(objects:PdfObject[],indices:number[],region?:ParagraphRegion):Paragraph|null{
  if(!indices.length||indices.length>(region?3000:1000)||new Set(indices).size!==indices.length)return null
  const chosen=indices.map(i=>objects.find(o=>o.index===i))
  if(!chosen.every((o):o is PdfObject=>!!o&&(region?paragraphGeometryEligible(o):paragraphEligible(o))))return null
  if(region&&region.indices.length===indices.length&&region.indices.every(i=>indices.includes(i))&&region.words.length&&region.words.every(w=>indices.includes(w.style))&&[region.left,region.top,region.width,region.leading].every(Number.isFinite)){
    const size=median(chosen.map(em)),counts=new Map<string,{index:number;count:number}>()
    for(const w of region.words){const o=chosen.find(item=>item.index===w.style)!;const k=JSON.stringify([o.font,o.fontInfo?.postscriptName,Math.round(em(o)*10),o.color,o.renderMode,o.stroke,o.alpha]);const group=counts.get(k)??{index:o.index,count:0};group.count+=w.text.length;counts.set(k,group)}
    const dominant=[...counts.values()].sort((a,b)=>b.count-a.count)[0].index
    return {...region,region,size,dominant}
  }
  if(region)return null
  const rows=linesOf(chosen)
  if(!rows.length||rows.some((r,i)=>i>0&&Math.abs(rows[i-1].baseline-r.baseline)<r.size*.45))return null
  const words=readLines(rows)
  if(!words.length)return null
  // Group equivalent styles across fragments instead of selecting a short
  // bold heading as the paragraph's default.
  const keys=new Map<string,{index:number;count:number}>()
  for(const w of words){
    const o=chosen.find(o=>o.index===w.style)!
    const k=JSON.stringify([o.font,o.fontInfo?.family,o.fontInfo?.postscriptName,Math.round(em(o)*10),o.color,o.renderMode,o.stroke,o.alpha])
    const group=keys.get(k)??{index:o.index,count:0}
    group.count+=w.text.length;keys.set(k,group)
  }
  const dominant=[...keys.values()].sort((a,b)=>b.count-a.count)[0].index
  const l=Math.min(...rows.map(r=>r.left)),r=Math.max(...rows.map(r=>r.right)),size=median(chosen.map(em))
  const leading=rows.length>1?median(rows.slice(1).map((row,i)=>rows[i].baseline-row.baseline)):size*1.2
  const nonlast=rows.slice(0,-1)
  const alignedLeft=nonlast.length>0&&nonlast.every(row=>Math.abs(row.left-l)<size*.8)
  const alignedRight=nonlast.length>0&&nonlast.every(row=>Math.abs(row.right-r)<size*.8)
  const centered=rows.length>1&&!alignedLeft&&!alignedRight&&rows.every(row=>Math.abs((row.left+row.right-l-r)/2)<size*.8)
  const alignment:ParagraphAlignment=rows.length>1&&alignedLeft&&alignedRight?'justify':centered?'center':rows.length>1&&alignedRight&&!alignedLeft?'right':'left'
  return {indices:chosen.map(o=>o.index).sort((a,b)=>a-b),text:words.map(w=>w.text).join(' '),words,left:l,top:rows[0].baseline,width:Math.max(size,r-l+size*.15),leading:Math.max(size*.8,leading),size,alignment,dominant}
}
export function detectParagraph(objects:PdfObject[],anchor:number,regions:readonly ParagraphRegion[]=[]):Paragraph|null{
  const known=regions.find(r=>r.indices.includes(anchor))
  if(known)return describeParagraph(objects,known.indices,known)

  const reserved=new Set(regions.flatMap(r=>r.indices))
  const lines=linesOf(objects.filter(o=>!reserved.has(o.index)&&paragraphEligible(o)))
  const i=lines.findIndex(row=>row.objects.some(o=>o.index===anchor))
  if(i<0)return null
  const block=[lines[i]]
  for(const direction of [-1,1]){
    let current=lines[i]
    for(let steps=0;steps<100;steps++){
      const next=lines.filter(r=>direction*(current.baseline-r.baseline)>current.size*.55&&!block.includes(r)&& (direction===1?adjacent(current,r):adjacent(r,current))).sort((a,b)=>Math.abs(current.baseline-a.baseline)-Math.abs(current.baseline-b.baseline))[0]
      if(!next)break
      if(direction<0)block.unshift(next);else block.push(next)
      current=next
    }
  }
  return describeParagraph(objects,block.flatMap(row=>row.objects.map(o=>o.index)))
}

// Match unchanged words in reading order (bounded LCS). New words inherit
// the closest retained style, or the dominant paragraph style.
export function styleWords(original:ParagraphWord[],text:string,dominant:number):{text:string;style:number;breakBefore:boolean}[]{
  const tokens:{text:string;style:number;breakBefore:boolean}[]=[]
  let hard=false
  for(const line of text.replace(/\r\n?/g,'\n').split('\n')){
    for(const word of line.trim().split(/\s+/u).filter(Boolean)){tokens.push({text:word,style:dominant,breakBefore:hard&&tokens.length>0});hard=false}
    hard=true
  }
  const n=original.length,m=tokens.length
  if(!n||!m||n*m>1_500_000)return tokens
  const table=new Uint16Array((n+1)*(m+1)),stride=m+1
  for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)table[i*stride+j]=original[i].text===tokens[j].text?1+table[(i+1)*stride+j+1]:Math.max(table[(i+1)*stride+j],table[i*stride+j+1])
  let i=0,j=0
  const matches=new Map<number,number>()
  while(i<n&&j<m){
    if(original[i].text===tokens[j].text){matches.set(j,original[i].style);i++;j++}
    else if(table[(i+1)*stride+j]>=table[i*stride+j+1])i++
    else j++
  }
  for(let k=0;k<m;k++){
    const match=matches.get(k)
    if(match!==undefined)tokens[k].style=match
    else {
      const before=matches.get(k-1),after=matches.get(k+1)
      if(before!==undefined&&before===after)tokens[k].style=before
    }
  }
  return tokens
}
export type MeasuredWord={text:string;style:number;breakBefore:boolean;width:number;space:number}
export type PlacedWord=MeasuredWord&{x:number;y:number}
export function layoutParagraph(words:MeasuredWord[],left:number,top:number,width:number,leading:number,alignment:ParagraphAlignment):PlacedWord[]{
  if(![left,top,width,leading].every(Number.isFinite)||width<=0||leading<=0||!['left','center','right','justify'].includes(alignment))throw Error('Geometría de párrafo no válida.')
  const lines:{words:MeasuredWord[];width:number;hardEnd:boolean}[]=[]
  let line:MeasuredWord[]=[],used=0
  const flush=(hardEnd:boolean)=>{if(line.length){lines.push({words:line,width:used,hardEnd});line=[];used=0}}
  for(const word of words){
    if(!Number.isFinite(word.width)||word.width<0||!Number.isFinite(word.space)||word.space<0)throw Error('No se pudo medir el texto.')
    if(word.width>width+.01)throw Error('Una palabra supera el ancho del párrafo. Aumenta el ancho disponible.')
    if(word.breakBefore)flush(true)
    const gap=line.length?line[line.length-1].space:0
    if(line.length&&used+gap+word.width>width+.01)flush(false)
    used+=(line.length?line[line.length-1].space:0)+word.width;line.push(word)
  }
  flush(true)
  return lines.flatMap((row,i)=>{
    const extra=Math.max(0,width-row.width)
    let x=left+(alignment==='right'?extra:alignment==='center'?extra/2:0)
    const spread=alignment==='justify'&&!row.hardEnd&&row.words.length>1?extra/(row.words.length-1):0
    return row.words.map(word=>{const p={...word,x,y:top-i*leading};x+=word.width+word.space+spread;return p})
  })
}


// Metadata travels with immutable page history, never with the exported PDF.
// Invalidate an individually edited group rather than reusing stale indices.
export function reviseParagraphRegions(regions:readonly ParagraphRegion[],changed:readonly number[],removed:readonly number[],replacement?:ParagraphRegion,translation?:{dx:number;dy:number}):ParagraphRegion[]{
  const touched=new Set(changed),sorted=[...removed].sort((a,b)=>a-b),first=sorted[0]??Infinity
  const map=(index:number)=>index-sorted.filter(i=>i<index).length+(index>first?(replacement?.indices.length??0):0)
  const next=regions.filter(r=>!r.indices.some(i=>touched.has(i))||(translation&&r.indices.every(i=>touched.has(i)))).map(r=>{
    const moved=translation&&r.indices.every(i=>touched.has(i))
    return {...r,left:r.left+(moved?translation.dx:0),top:r.top+(moved?translation.dy:0),indices:r.indices.map(map),words:r.words.map(w=>({...w,style:map(w.style)}))}
  })
  if(replacement)next.push(replacement)
  return next
}
