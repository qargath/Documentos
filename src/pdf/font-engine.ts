import fontkit from '@pdf-lib/fontkit'
import { readFontPermission, permitsFontEditing, type FontInfo } from './font-policy.ts'
export { readFontPermission, permitsFontEditing, fontPermissionLabel, type FontInfo } from './font-policy.ts'

export function analyzeFont(bytes:Uint8Array):{info:FontInfo;hasGlyph:(char:string)=>boolean} {
  const info=readFontPermission(bytes)
  try {
    const font=fontkit.create(bytes)
    info.postscriptName=font.postscriptName||undefined
    info.family=font.familyName||undefined
    info.glyphCount=font.numGlyphs
    info.unicodeCount=font.characterSet.length
    return {info,hasGlyph:char=>{
      try {
        const code=char.codePointAt(0)
        return code!==undefined&&font.hasGlyphForCodePoint(code)&&font.glyphForCodePoint(code).id!==0
      }catch{return false}
    }}
  }catch{return {info,hasGlyph:()=>false}}
}


// Build a fresh CID encoding from the actual TrueType cmap, not the PDF's
// potentially broken or incomplete ToUnicode mapping. Each Unicode scalar
// gets its own CID, even if several scalars share one glyph.
export function buildTextEncoding(bytes:Uint8Array,text:string):{cmap:string;cidToGid:Uint8Array;codes:number[]}|undefined {
  const info=readFontPermission(bytes)
  if(info.format!=='TTF'||!permitsFontEditing(info))return
  try{
    const font=fontkit.create(bytes)
    const chars=[...new Set([...text])]
    if(!chars.length||chars.length>65534)return
    const gids=new Uint8Array((chars.length+1)*2)
    const view=new DataView(gids.buffer)
    const map=new Map<string,number>()
    const entries:string[]=[]
    const hex=(n:number)=>n.toString(16).toUpperCase().padStart(4,'0')
    for(let i=0;i<chars.length;i++){
      const char=chars[i],cp=char.codePointAt(0)!
      if(!font.hasGlyphForCodePoint(cp))return
      const gid=font.glyphForCodePoint(cp).id
      if(!Number.isInteger(gid)||gid<=0||gid>65535)return
      const cid=i+1
      view.setUint16(cid*2,gid,false)
      map.set(char,cid)
      let unicode=''
      for(let j=0;j<char.length;j++)unicode+=hex(char.charCodeAt(j))
      entries.push('<'+hex(cid)+'> <'+unicode+'>')
    }
    const groups:string[]=[]
    for(let i=0;i<entries.length;i+=100){
      const chunk=entries.slice(i,i+100)
      groups.push(chunk.length+' beginbfchar\n'+chunk.join('\n')+'\nendbfchar')
    }
    const cmap=['/CIDInit /ProcSet findresource begin','12 dict begin','begincmap','/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def','/CMapName /DocumentosUnicode def','/CMapType 2 def','1 begincodespacerange','<0000> <FFFF>','endcodespacerange',...groups,'endcmap','CMapName currentdict /CMap defineresource pop','end','end'].join('\n')
    return {cmap,cidToGid:gids,codes:[...text].map(c=>map.get(c)!)}
  }catch{return undefined}
}
