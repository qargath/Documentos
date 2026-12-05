export const POINTS_PER_CM=72/2.54
export type PageMargins={left:number;right:number;top:number;bottom:number}
export type HorizontalBox={left:number;right:number}
export type GuideObject={type:number;rect:readonly [number,number,number,number];horizontal?:boolean}
const clamp=(v:number,min:number,max:number)=>Math.min(max,Math.max(min,v))
const quantile=(a:number[],q:number)=>{const s=a.slice().sort((x,y)=>x-y);return s[Math.round((s.length-1)*q)]}
export function inferPageMargins(objects:readonly GuideObject[],width:number,height:number):PageMargins{
  const mx=clamp(2.5*POINTS_PER_CM/width,.04,.3),my=clamp(2.5*POINTS_PER_CM/height,.04,.3)
  const fallback={left:mx,right:1-mx,top:my,bottom:1-my}
  const text=objects.filter(o=>o.type===1&&o.horizontal!==false&&o.rect.every(Number.isFinite)&&o.rect[2]>0&&o.rect[3]>0&&o.rect[0]>=0&&o.rect[1]>=0&&o.rect[0]+o.rect[2]<=1.001&&o.rect[1]+o.rect[3]<=1.001)
  if(text.length<2)return fallback
  const rows:{y:number;h:number;l:number;r:number;t:number;b:number}[]=[]
  for(const {rect:[x,y,w,h]} of [...text].sort((a,b)=>a.rect[1]+a.rect[3]/2-b.rect[1]-b.rect[3]/2)){
    const center=y+h/2,last=rows[rows.length-1]
    if(last&&Math.abs(center-last.y)<=Math.max(.001,Math.min(h,last.h)*.55)){
      last.l=Math.min(last.l,x);last.r=Math.max(last.r,x+w);last.t=Math.min(last.t,y);last.b=Math.max(last.b,y+h)
    }else rows.push({y:center,h,l:x,r:x+w,t:y,b:y+h})
  }
  const wide=rows.filter(r=>r.r-r.l>=.40)
  if(wide.length>=2){
    fallback.left=clamp(quantile(wide.map(r=>r.l),.2),0,.75)
    fallback.right=clamp(quantile(wide.map(r=>r.r),.8),fallback.left+.2,1)
  }
  if(rows.length>=3){
    const top=clamp(quantile(rows.map(r=>r.t),.05),0,.75),bottom=clamp(quantile(rows.map(r=>r.b),.95),top+.2,1)
    if(bottom-top>.35){fallback.top=top;fallback.bottom=bottom}
  }
  return fallback
}
export function moveMargin(m:PageMargins,edge:keyof PageMargins,value:number):PageMargins{
  if(!Number.isFinite(value))return m
  const minGap=.05
  const next=edge==='left'?clamp(value,0,m.right-minGap):edge==='right'?clamp(value,m.left+minGap,1):edge==='top'?clamp(value,0,m.bottom-minGap):clamp(value,m.top+minGap,1)
  return {...m,[edge]:next}
}
export function resizeTextBox(box:HorizontalBox,edge:'left'|'right',value:number,margins:PageMargins,minWidth:number,snapDistance:number):HorizontalBox{
  if(!Number.isFinite(value))return box
  const snap=[margins.left,margins.right].sort((a,b)=>Math.abs(a-value)-Math.abs(b-value))[0]
  const v=Math.abs(snap-value)<=snapDistance?snap:value
  return edge==='left'?{left:clamp(v,0,Math.max(0,box.right-minWidth)),right:box.right}:{left:box.left,right:clamp(v,Math.min(1,box.left+minWidth),1)}
}
// Horizontal reflow is only enabled when PDF x increases along the display x.
export function horizontalPdfAxis(transform:readonly number[],width:number){
  const [a,b,c,d,e]=transform
  if(transform.length!==6||!transform.every(Number.isFinite)||a<=0||d>=0||Math.abs(b)>1e-6||Math.abs(c)>1e-6||width<=0)return null
  return {toFraction:(x:number)=>(a*x+e)/width,toPdf:(fraction:number)=>(fraction*width-e)/a}
}
