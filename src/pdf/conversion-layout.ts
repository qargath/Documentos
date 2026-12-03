export type RasterFormat='png'|'jpeg'|'tiff'|'webp'
export type ExportSettings={format:RasterFormat;dpi:number;quality:number;scope:'all'|'selected'}
export type Paper='natural'|'a4'|'a3'|'a3plus'|'letter'|'oficio'|'legal'|'custom'
export type ImportSettings={paper:Paper;orientation:'auto'|'portrait'|'landscape';margin:number;fit:'contain'|'stretch'|'actual';dpi:number;useMetadata:boolean;width:number;height:number}
export const defaultExport:ExportSettings={format:'png',dpi:300,quality:.95,scope:'all'}
export const defaultImport:ImportSettings={paper:'natural',orientation:'auto',margin:0,fit:'contain',dpi:300,useMetadata:true,width:210,height:297}
export const MAX_OUTPUT=512*1024*1024
export const MAX_PIXELS=150_000_000
export function validDpi(dpi:number){return Number.isInteger(dpi)&&dpi>=36&&dpi<=2400}
export function rasterDimensions(widthPt:number,heightPt:number,dpi:number):[number,number]{
  if(!validDpi(dpi)||![widthPt,heightPt].every(n=>Number.isFinite(n)&&n>0))throw new Error('Dimensiones o DPI no válidos.')
  const width=Math.ceil(widthPt*dpi/72),height=Math.ceil(heightPt*dpi/72)
  if(width>32767||height>32767||width*height>MAX_PIXELS)throw new Error('La página supera el límite de 150 megapíxeles o 32.767 px por lado. Selecciona menos DPI.')
  return [width,height]
}
const papers:Record<Exclude<Paper,'natural'|'custom'>,[number,number]>={a4:[210,297],a3:[297,420],a3plus:[329,483],letter:[215.9,279.4],oficio:[215.9,330.2],legal:[215.9,355.6]}
export function imageLayout(w:number,h:number,density:{x:number;y:number}|undefined,s:ImportSettings){
  if(![w,h].every(n=>Number.isInteger(n)&&n>0)||!validDpi(s.dpi)||!Number.isFinite(s.margin)||s.margin<0||s.margin>100)throw new Error('Configuración de papel o resolución no válida.')
  const mm=72/25.4,m=s.margin*mm
  const native=s.useMetadata&&density&&[density.x,density.y].every(n=>Number.isFinite(n)&&n>=1&&n<=100000)?density:{x:s.dpi,y:s.dpi}
  const iw=w*72/native.x,ih=h*72/native.y
  let pw:number,ph:number
  if(s.paper==='natural'){pw=iw+2*m;ph=ih+2*m}
  else {
    const pair=s.paper==='custom'?[s.width,s.height]:papers[s.paper]
    if(!pair||!pair.every(n=>Number.isFinite(n)&&n>=10&&n<=5080))throw new Error('Tamaño de papel no válido.')
    ;[pw,ph]=pair.map(n=>n*mm)
    const landscape=s.orientation==='landscape'||s.orientation==='auto'&&iw>ih
    if((pw>ph)!==landscape)[pw,ph]=[ph,pw]
  }
  if(s.paper==='natural'&&s.orientation!=='auto'&&((pw>ph)!==(s.orientation==='landscape')))[pw,ph]=[ph,pw]
  const aw=pw-2*m,ah=ph-2*m
  if(!(aw>0&&ah>0)||pw>14400||ph>14400)throw new Error('El margen o el tamaño de página excede los límites del PDF.')
  let width=iw,height=ih
  if(s.fit==='stretch'){width=aw;height=ah}
  else if(s.fit==='contain'){const scale=Math.min(aw/iw,ah/ih);width=iw*scale;height=ih*scale}
  else if(s.fit!=='actual'||iw>aw+.001||ih>ah+.001)throw new Error('La imagen a tamaño real no cabe en el papel. Cambia el tamaño o el ajuste.')
  return {pageWidth:pw,pageHeight:ph,x:(pw-width)/2,y:(ph-height)/2,width,height}
}
