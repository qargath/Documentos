import * as fontkit from '@pdf-lib/fontkit'

export type FontPermission = 'installable'|'editable'|'preview-print'|'restricted'|'unknown'
export type FontInfo = {
  format: 'TTF'|'OTF'|'unknown'
  permission: FontPermission
  fsType?: number
  noSubsetting: boolean
  bitmapOnly: boolean
  postscriptName?: string
  family?: string
  glyphCount?: number
  unicodeCount?: number
}
export function readFontPermission(bytes:Uint8Array):FontInfo {
  const info:FontInfo={format:'unknown',permission:'unknown',noSubsetting:false,bitmapOnly:false}
  if(bytes.length<12)return info
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const signature=view.getUint32(0)
  if(signature===0x00010000||signature===0x74727565)info.format='TTF'
  else if(signature===0x4f54544f)info.format='OTF'
  else return info
  const count=view.getUint16(4)
  if(count>4096||12+count*16>bytes.length)return info
  for(let i=0;i<count;i++) {
    const p=12+i*16
    if(view.getUint32(p)!==0x4f532f32)continue // OS/2
    const offset=view.getUint32(p+8),length=view.getUint32(p+12)
    if(length<10||offset>bytes.length||length>bytes.length-offset)return info
    const version=view.getUint16(offset),flags=view.getUint16(offset+8)
    const level=flags&0x000e
    info.fsType=flags
    info.noSubsetting=!!(flags&0x0100)
    info.bitmapOnly=!!(flags&0x0200)
    if(flags&~0x030e)return info
    if(level===0)info.permission='installable'
    else if(level===2)info.permission='restricted'
    else if(level===4)info.permission='preview-print'
    else if(level===8||(version<=2&&level===12))info.permission='editable'
    return info
  }
  return info
}
export function permitsFontEditing(info:FontInfo|undefined):boolean {
  return !!info&&!info.bitmapOnly&&(info.permission==='installable'||info.permission==='editable')
}
export function fontPermissionLabel(info:FontInfo|undefined):string {
  if(!info)return 'Permiso no verificable'
  if(info.bitmapOnly)return 'Solo incrustación de mapas de bits'
  return ({installable:'Edición permitida',editable:'Edición permitida', 'preview-print':'Solo vista e impresión',restricted:'Incrustación restringida',unknown:'Permiso no verificable'})[info.permission]
}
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
