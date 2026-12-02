import type { Engine } from './edit-inspection.ts'

// Font pointers are comparable only within the same open PDFium document.
// Keep the edited page open throughout the search. Never match by font name:
// different subsets of one family may have different encodings and glyphs.
export function missingFontCharacters(e:Engine,doc:number,openPage:number,openIndex:number,font:number,text:string):string[] {
  const missing=new Set([...text])
  function inspect(page:number) {
    if(!missing.size)return
    const textPage=e.FPDFText_LoadPage(page)
    if(!textPage)return
    const fonts=new Map<number,number>()
    try {
      const count=e.FPDFText_CountChars(textPage)
      for(let i=0;i<count&&missing.size;i++) {
        const code=e.FPDFText_GetUnicode(textPage,i)
        if(!Number.isInteger(code)||code<=0||code>0x10ffff)continue
        const char=String.fromCodePoint(code)
        if(!missing.has(char)||e.FPDFText_HasUnicodeMapError(textPage,i)!==0)continue
        const object=e.FPDFText_GetTextObject(textPage,i)
        if(!object)continue
        let resource=fonts.get(object)
        if(resource===undefined) {
          resource=e.FPDFTextObj_GetFont(object)
          fonts.set(object,resource)
        }
        if(resource===font)missing.delete(char)
      }
    } finally {e.FPDFText_ClosePage(textPage)}
  }
  inspect(openPage)
  const total=e.FPDF_GetPageCount(doc)
  for(let i=0;i<total&&missing.size;i++) {
    if(i===openIndex)continue
    const page=e.FPDF_LoadPage(doc,i)
    if(!page)continue
    try {inspect(page)} finally {e.FPDF_ClosePage(page)}
  }
  return [...missing]
}
