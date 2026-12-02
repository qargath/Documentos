import fontkit from '@pdf-lib/fontkit'
import { readFontPermission, type FontInfo } from './font-policy.ts'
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
