import assert from 'node:assert/strict'
import { compressPdf } from '../src/pdf/compression.ts'
import { placements } from '../src/pdf/compression-placements.ts'
import fontkit from '@pdf-lib/fontkit'
import { readFontPermission, permitsFontEditing, analyzeFont, buildTextEncoding } from '../src/pdf/font-engine.ts'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument, PDFName, StandardFonts, rgb } from 'pdf-lib'
import { viewportRectangle, inverseLinear, viewportDelta, caretFromGlyphs, dragMotion, toggleObjectSelection } from '../src/pdf/edit-geometry.ts'
import { detectParagraph, describeParagraph, layoutParagraph, styleWords, reviseParagraphRegions } from '../src/pdf/paragraph.ts'
import { missingFontCharacters } from '../src/pdf/edit-fonts.ts'
import { createInspectionEngine, inspectPage, readIsolatedText, withDocumentPage } from '../src/pdf/edit-inspection.ts'
import { openWorkingPage, materializeRevisions, pageWorkingKey } from '../src/pdf/page-cache.ts'
import { mergePdfs } from '../src/pdf/merge.ts'
import { editObject, editTextWithFallback, replaceTextObject, editParagraph, editSelection, deleteSelection, prepareTextDraft } from '../src/pdf/edit-object.ts'

// Regression: the editor must not depend on removed PDF.js viewport methods.
assert.deepEqual(viewportRectangle([10,20,30,40],[1,0,0,-1,0,100],100,100),[.1,.6,.2,.2])
assert.deepEqual(viewportRectangle([10,20,30,40],[0,1,1,0,0,0],100,100),[.2,.1,.2,.2])
assert.deepEqual(viewportRectangle([30,40,50,60],[2,0,0,-2,-40,160],160,120),[.125,1/3,.25,1/3])
assert.deepEqual(viewportRectangle([10,20,30,40],[-1,0,0,1,100,0],100,100),[.7,.2,.2,.2])
assert.deepEqual(viewportRectangle([10,20,30,40],[0,-1,-1,0,100,100],100,100),[.6,.7,.2,.2])
assert.deepEqual(viewportDelta(20,40,inverseLinear([1,0,0,-1,0,100]),200,200,100,100),[10,-20])
assert.deepEqual(viewportDelta(20,40,inverseLinear([0,1,1,0,0,0]),200,200,100,100),[20,10])
assert.throws(()=>inverseLinear([0,0,0,0,0,0]))
console.log('coordenadas del editor ok')

const wasm = new Uint8Array(readFileSync(new URL('../node_modules/@embedpdf/pdfium/dist/pdfium.wasm', import.meta.url)))
// Regression: Windows installations may have Unicode paths, e.g. Document♥s.
const originalArgv=process.argv.slice()
const engine=await (async()=>{
  try {
    process.argv[1]='D:/SCRIPTS/Document♥s/scripts/check-editor.ts'
    return await createInspectionEngine(wasm.buffer)
  } finally {
    process.argv.splice(0,process.argv.length,...originalArgv)
  }
})()
console.log('inicialización de PDFium con ruta Unicode ok')
const doc = await PDFDocument.create()
const font = await doc.embedFont(StandardFonts.Helvetica)
const sheet = doc.addPage([400,300])
sheet.drawText('Hola mundo', {font, size:20, x:50, y:200})
sheet.drawRectangle({x:30,y:30,width:70,height:50,color:rgb(1,0,0),borderColor:rgb(0,0,0),borderWidth:1})
doc.addPage([210,310])
const bytes = await doc.save()
const original = bytes.slice()
const result = inspectPage(engine,bytes,0)
const text = result.objects.find(o => o.type===1)
const vector = result.objects.find(o => o.type===2)
assert.ok(text)
assert.equal(text.text,'Hola mundo')
assert.ok(Math.abs((text.size ?? 0)-20)<0.01)
assert.ok(text.font)
assert.ok(vector)
assert.equal(vector.color,'#ff0000')
// FPDFPageObj_GetBounds includes the native stroke envelope, not just path
// vertices. PDFium may conservatively use the full line width at joins.
assert.equal(vector.stroked,true)
assert.ok(Math.abs((vector.strokeWidth??-1)-1)<0.01)
const expectedBounds=[30,30,100,80]
const strokeExpansion=vector.bounds.map((v,i)=>i<2?expectedBounds[i]-v:v-expectedBounds[i])
assert.ok(strokeExpansion.every(v=>v>=-0.01&&v<=2.01),
  'Límites de trazado con contorno: '+JSON.stringify(vector.bounds)+'; geometría: '+JSON.stringify(expectedBounds)+'; expansión: '+JSON.stringify(strokeExpansion))
// Independently verify exact path coordinates without a stroke.
const plainDoc=await PDFDocument.create()
plainDoc.addPage([400,300]).drawRectangle({x:30,y:30,width:70,height:50,color:rgb(1,0,0),borderWidth:0})
const plainBytes=await plainDoc.save()
const plain=inspectPage(engine,plainBytes,0).objects.find(o=>o.type===2)
assert.ok(plain)
assert.equal(plain.stroked,false)
assert.ok(plain.bounds.every((v,i)=>Math.abs(v-expectedBounds[i])<0.01),
  'Límites sin contorno: '+JSON.stringify(plain.bounds)+'; esperados: '+JSON.stringify(expectedBounds))
assert.equal(result.imageOnly,false)
assert.equal(inspectPage(engine,bytes,1).total,0)
assert.equal(inspectPage(engine,bytes,1).imageOnly,false)
assert.throws(()=>inspectPage(engine,bytes,2))
assert.deepEqual(bytes,original)
assert.deepEqual(inspectPage(engine,bytes,0),result)
console.log('inspección nativa de PDF ok')

const newText=editObject(engine,bytes,0,{kind:'text',index:text.index,text:'Hola mundo!'})
assert.equal(inspectPage(engine,newText,0).objects.find(o=>o.type===1)?.text,'Hola mundo!')
// Extending a short text into the space of another native object is valid.
// Extraction of an entire page may suppress the now-overlapping glyphs.
// The isolated serialized text must be identical to the requested change.
const adjacentDoc=await PDFDocument.create()
const adjacentFont=await adjacentDoc.embedFont(StandardFonts.Helvetica)
const adjacentPage=adjacentDoc.addPage([400,300])
const editSize=20,editX=30,editY=180
const replacementText='POETA PEDRO PRADO'
adjacentPage.drawText('X',{font:adjacentFont,size:editSize,x:editX,y:editY})
adjacentPage.drawText('PEDRO PRADO',{font:adjacentFont,size:editSize,x:editX+adjacentFont.widthOfTextAtSize('POETA ',editSize),y:editY})
adjacentDoc.addPage([210,310])
const adjacentBytes=await adjacentDoc.save()
const adjacentSnapshot=adjacentBytes.slice()
const adjacentBefore=inspectPage(engine,adjacentBytes,0)
assert.equal(adjacentBefore.total,2)
const extendedText=editObject(engine,adjacentBytes,0,{kind:'text',index:0,text:replacementText})
assert.equal(readIsolatedText(engine,extendedText,0,0),replacementText)
assert.equal(readIsolatedText(engine,extendedText,0,1),'PEDRO PRADO')
assert.deepEqual(inspectPage(engine,extendedText,0).objects[1].bounds,adjacentBefore.objects[1].bounds)
assert.deepEqual(inspectPage(engine,extendedText,1),inspectPage(engine,adjacentBytes,1))
assert.deepEqual(adjacentBytes,adjacentSnapshot)
const shortenedText=editObject(engine,adjacentBytes,0,{kind:'text',index:1,text:'PRADO'})
assert.equal(readIsolatedText(engine,shortenedText,0,1),'PRADO')
assert.equal(readIsolatedText(engine,shortenedText,0,0),'X')
console.log('edición de texto verificada de forma aislada, incluso con solapamiento ok')
const moved=editObject(engine,bytes,0,{kind:'transform',index:vector.index,dx:10,dy:20,sx:1,sy:1,angle:0})
const movedVector=inspectPage(engine,moved,0).objects.find(o=>o.type===2)
assert.ok(movedVector)
assert.ok(Math.abs(movedVector.bounds[0]-vector.bounds[0]-10)<0.1)
assert.ok(Math.abs(movedVector.bounds[1]-vector.bounds[1]-20)<0.1)
const colored=editObject(engine,bytes,0,{kind:'fill',index:vector.index,color:'#00ff00'})
assert.equal(inspectPage(engine,colored,0).objects.find(o=>o.type===2)?.color,'#00ff00')
const stroked=editObject(engine,bytes,0,{kind:'stroke',index:vector.index,color:'#0000ff',width:2})
assert.equal(inspectPage(engine,stroked,0).objects.find(o=>o.type===2)?.stroke,'#0000ff')
const deleted=editObject(engine,bytes,0,{kind:'delete',index:vector.index})
assert.equal(inspectPage(engine,deleted,0).total,result.total-1)
assert.deepEqual(inspectPage(engine,deleted,1),inspectPage(engine,bytes,1))
assert.equal((await PDFDocument.load(deleted)).getPageCount(),2)
// PDF-lib 1.17.1 caches encoded content streams on save. Appending
// operators to an already serialized PDFPage does not invalidate that cache.
// Load the serialized source so drawImage creates a new content stream.
const imageDoc=await PDFDocument.load(bytes.slice())
const image=await imageDoc.embedPng('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC')
imageDoc.getPage(0).drawImage(image,{x:200,y:100,width:50,height:50})
const withImage=await imageDoc.save()
const imageBefore=withImage.slice()
const imageInfo=inspectPage(engine,withImage,0)
const im=imageInfo.objects.find(o=>o.type===3)
assert.ok(im,'La muestra debe contener una imagen nativa. Objetos: '+JSON.stringify(imageInfo.objects.map(o=>({index:o.index,type:o.type,bounds:o.bounds}))))
assert.equal(imageInfo.total,result.total+1,'La muestra debe conservar los objetos originales y añadir exactamente una imagen.')
assert.deepEqual(im.pixels,[1,1])
assert.ok(im.bounds.every((v,i)=>Math.abs(v-[200,100,250,150][i])<0.01),'Geometría de la imagen de prueba: '+JSON.stringify(im.bounds))
assert.deepEqual(bytes,original)
console.log('muestra de imagen nativa ok')
const imageChanged=editObject(engine,withImage,0,{kind:'image',index:im.index,width:2,height:1,rgba:new Uint8Array([255,0,0,255,0,255,0,255])})
assert.deepEqual(inspectPage(engine,imageChanged,0).objects.find(o=>o.type===3)?.pixels,[2,1])
assert.deepEqual(withImage,imageBefore)
const scan=await PDFDocument.create()
const scanImage=await scan.embedPng('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC')
scan.addPage([100,100]).drawImage(scanImage,{x:0,y:0,width:100,height:100})
const scanBytes=await scan.save()
assert.equal(inspectPage(engine,scanBytes,0).imageOnly,true)
assert.throws(()=>editObject(engine,scanBytes,0,{kind:'delete',index:0}),/OCR/)
assert.deepEqual(bytes,original)
console.log('edición nativa y original inmutable ok')

const fontDoc=await PDFDocument.create()
const sameFace=await fontDoc.embedFont(StandardFonts.Helvetica)
const otherFace=await fontDoc.embedFont(StandardFonts.Courier)
fontDoc.addPage([300,300]).drawText('ABC',{font:sameFace,x:10,y:200})
const otherPage=fontDoc.addPage([300,300])
otherPage.drawText('XYZ',{font:sameFace,x:10,y:200})
otherPage.drawText('Q',{font:otherFace,x:10,y:150})
const fontBytes=await fontDoc.save()
const fontOriginal=fontBytes.slice()
withDocumentPage(engine,fontBytes,0,(nativeDoc,page)=>{
  const object=engine.FPDFPage_GetObject(page,0)
  const font=engine.FPDFTextObj_GetFont(object)
  assert.ok(font)
  assert.deepEqual(missingFontCharacters(engine,nativeDoc,page,0,font,'AXZQ'),['Q'])
})
assert.deepEqual(fontBytes,fontOriginal)
console.log('cobertura del recurso tipográfico ok')

const draftSource=bytes.slice()
const draft=prepareTextDraft(engine,bytes,0,text.index)
assert.equal(inspectPage(engine,draft.bytes,0).objects.some(o=>o.type===1),false)
assert.equal(inspectPage(engine,draft.bytes,0).objects.some(o=>o.type===2),true)
assert.deepEqual(bytes,draftSource)
assert.ok(text.glyphs?.length)
const sized=editObject(engine,bytes,0,{kind:'fontSize',index:text.index,size:24})
const resized=inspectPage(engine,sized,0).objects.find(o=>o.type===1)
assert.ok(resized?.size&&resized.matrix)
assert.ok(Math.abs(resized.size*Math.hypot(resized.matrix[2],resized.matrix[3])-24)<0.1)
assert.equal(resized.text,text.text)
assert.deepEqual(bytes,original)
const glyphs=[{char:'A',rect:[0,.1,.1,.1] as [number,number,number,number]},{char:'B',rect:[.1,.1,.1,.1] as [number,number,number,number]},{char:'C',rect:[.2,.1,.1,.1] as [number,number,number,number]}]
assert.equal(caretFromGlyphs('ABC',glyphs,.02,.15,[0,.1,.3,.1]),0)
assert.equal(caretFromGlyphs('ABC',glyphs,.16,.15,[0,.1,.3,.1]),2)
assert.equal(caretFromGlyphs('ABC',glyphs,.29,.15,[0,.1,.3,.1]),3)
assert.equal(caretFromGlyphs('A😀B',[],.66,.1,[0,0,1,1]),3)
console.log('edición en lienzo, cursor y tamaño tipográfico ok')


assert.deepEqual(dragMotion(30,12,true,false,false),{x:30,y:0,duplicate:false})
assert.deepEqual(dragMotion(-12,-30,true,false,false),{x:0,y:-30,duplicate:false})
assert.deepEqual(dragMotion(30,12,false,true,false),{x:30,y:12,duplicate:true})
assert.deepEqual(dragMotion(12,30,true,true,false),{x:0,y:30,duplicate:true})
assert.deepEqual(dragMotion(12,30,false,false,true),{x:12,y:30,duplicate:true})
assert.deepEqual(dragMotion(1,1,false,true,false),{x:1,y:1,duplicate:false})
assert.deepEqual(dragMotion(-12,12,true,true,false),{x:-12,y:0,duplicate:true})
for(const index of [text.index,vector.index]) {
  const output=editObject(engine,bytes,0,{kind:'duplicate',index,dx:80,dy:0})
  const objects=inspectPage(engine,output,0)
  assert.equal(objects.total,result.total+1)
  assert.equal((await PDFDocument.load(output)).getPageCount(),2)
  assert.deepEqual(inspectPage(engine,output,1),inspectPage(engine,bytes,1))
  const srcObj=result.objects.find(o=>o.index===index)!
  const retained=objects.objects.find(o=>o.index===index)!
  const copy=objects.objects.find(o=>o.index===result.total)!
  assert.deepEqual(retained.bounds,srcObj.bounds)
  assert.equal(copy.type,srcObj.type)
  if(srcObj.type===1) {
    const expected=readIsolatedText(engine,bytes,0,index)
    assert.equal(expected,'Hola mundo')
    assert.equal(readIsolatedText(engine,output,0,index),expected)
    assert.equal(readIsolatedText(engine,output,0,result.total),expected)
  } else assert.equal(copy.text,srcObj.text)
  assert.equal(copy.font,srcObj.font)
  assert.ok(Math.abs(copy.bounds[0]-srcObj.bounds[0]-80)<.1)
  assert.ok(Math.abs(copy.bounds[1]-srcObj.bounds[1])<.1)
  assert.deepEqual(bytes,original)
}
// Close and overlapping copies must remain independently readable, even
// when the page-wide reading-order algorithm suppresses duplicate glyphs.
for(const dx of [5,160]) {
  const output=editObject(engine,bytes,0,{kind:'duplicate',index:text.index,dx,dy:0})
  const objects=inspectPage(engine,output,0)
  assert.equal(objects.total,result.total+1)
  assert.equal(readIsolatedText(engine,output,0,text.index),'Hola mundo')
  assert.equal(readIsolatedText(engine,output,0,result.total),'Hola mundo')
  assert.deepEqual(objects.objects.find(o=>o.index===text.index)?.bounds,text.bounds)
  assert.ok(Math.abs(objects.objects.find(o=>o.index===result.total)!.bounds[0]-text.bounds[0]-dx)<.1)
  assert.deepEqual(bytes,original)
}
console.log('duplicación de texto verificada por objeto ok')
const imageCopy=editObject(engine,withImage,0,{kind:'duplicate',index:im.index,dx:0,dy:60})
const imageCopyInfo=inspectPage(engine,imageCopy,0)
assert.equal(imageCopyInfo.total,inspectPage(engine,withImage,0).total+1)
const duplicatedImage=imageCopyInfo.objects.at(-1)!
assert.equal(duplicatedImage.type,3)
assert.deepEqual(duplicatedImage.pixels,im.pixels)
assert.ok(Math.abs(duplicatedImage.bounds[1]-im.bounds[1]-60)<.1)
assert.deepEqual(withImage,imageBefore)
console.log('modificadores de arrastre y duplicación nativa ok')


assert.equal(typeof fontkit.create,'function')
// Synthetic SFNT directory tests licensing without distributing any font program.
function sfnt(flags:number,version=4):Uint8Array {
  const bytes=new Uint8Array(38),view=new DataView(bytes.buffer)
  view.setUint32(0,0x00010000);view.setUint16(4,1)
  view.setUint32(12,0x4f532f32);view.setUint32(20,28);view.setUint32(24,10)
  view.setUint16(28,version);view.setUint16(36,flags)
  return bytes
}
assert.equal(permitsFontEditing(readFontPermission(sfnt(0))),true)
assert.equal(permitsFontEditing(readFontPermission(sfnt(8))),true)
assert.equal(permitsFontEditing(readFontPermission(sfnt(4))),false)
assert.equal(permitsFontEditing(readFontPermission(sfnt(2))),false)
assert.equal(permitsFontEditing(readFontPermission(sfnt(0x208))),false)
assert.equal(readFontPermission(sfnt(0x108)).noSubsetting,true)
assert.equal(permitsFontEditing(readFontPermission(sfnt(12,2))),true)
assert.equal(permitsFontEditing(readFontPermission(sfnt(12,4))),false)
assert.equal(permitsFontEditing(readFontPermission(new Uint8Array(3))),false)
assert.equal(analyzeFont(new Uint8Array(4)).hasGlyph('A'),false)
console.log('permisos tipográficos ok')


assert.deepEqual(toggleObjectSelection([1,3],2),[1,2,3])
assert.deepEqual(toggleObjectSelection([1,3],3),[1])
assert.deepEqual(toggleObjectSelection([1],1),[])
const groupIndices=[text.index,vector.index].sort((a,b)=>a-b)
const groupBefore=inspectPage(engine,withImage,0)
for(const duplicate of [false,true]) {
  const output=editSelection(engine,withImage,0,{kind:'selection',indices:[...groupIndices].reverse(),dx:12,dy:-10,duplicate})
  const after=inspectPage(engine,output,0)
  assert.equal(after.total,groupBefore.total+(duplicate?2:0))
  for(const [i,index] of groupIndices.entries()) {
    const before=groupBefore.objects.find(o=>o.index===index)!
    const changed=after.objects.find(o=>o.index===(duplicate?groupBefore.total+i:index))!
    assert.equal(changed.type,before.type)
    assert.ok(changed.bounds.every((v,j)=>Math.abs(v-before.bounds[j]-(j%2===0?12:-10))<.1))
    if(duplicate)assert.deepEqual(after.objects.find(o=>o.index===index)?.bounds,before.bounds)
  }
  assert.equal(readIsolatedText(engine,output,0,duplicate?groupBefore.total+groupIndices.indexOf(text.index):text.index),'Hola mundo')
  assert.deepEqual(after.objects.find(o=>o.index===im.index)?.bounds,im.bounds)
  assert.equal((await PDFDocument.load(output)).getPageCount(),2)
  assert.deepEqual(withImage,imageBefore)
}
const mixedIndices=[text.index,vector.index,im.index].sort((a,b)=>a-b)
const mixedCopy=editSelection(engine,withImage,0,{kind:'selection',indices:mixedIndices,dx:0,dy:20,duplicate:true})
const mixedInfo=inspectPage(engine,mixedCopy,0)
assert.equal(mixedInfo.total,groupBefore.total+3)
assert.deepEqual(mixedInfo.objects.find(o=>o.index===groupBefore.total+mixedIndices.indexOf(im.index))?.pixels,im.pixels)
assert.throws(()=>editSelection(engine,withImage,0,{kind:'selection',indices:[text.index,999999],dx:12,dy:0,duplicate:false}),/no editables/)
assert.throws(()=>editSelection(engine,withImage,0,{kind:'selection',indices:[text.index,text.index],dx:12,dy:0,duplicate:true}),/Selección/)
assert.deepEqual(withImage,imageBefore)
console.log('selección múltiple y transacciones de grupo ok')


// Edit isolated pages without generating a full document for each revision.
const lazyDoc=await PDFDocument.create()
const lazyFont=await lazyDoc.embedFont(StandardFonts.Helvetica)
lazyDoc.setTitle('Prueba de caché por página')
lazyDoc.addPage([400,300]).drawText('Primera',{font:lazyFont,x:30,y:100,size:20})
lazyDoc.addPage([210,310]).drawText('Segunda',{font:lazyFont,x:20,y:100,size:18})
lazyDoc.addPage([500,200]).drawText('Tercera',{font:lazyFont,x:30,y:100,size:12})
const lazyBytes=await lazyDoc.save()
const lazyOriginal=lazyBytes.slice()
const first=await openWorkingPage(lazyBytes,0)
const third=await openWorkingPage(lazyBytes,2)
assert.equal(first.isolated,true)
assert.equal(first.pageIndex,0)
assert.equal((await PDFDocument.load(first.bytes)).getPageCount(),1)
assert.equal(inspectPage(engine,third.bytes,0).objects[0].text,'Tercera')
const firstEdit=editObject(engine,first.bytes,0,{kind:'text',index:0,text:'Primera editada'})
const thirdEdit=editObject(engine,third.bytes,0,{kind:'text',index:0,text:'Tercera editada'})
const lazyPages=[{fileId:'lazy',sourceIndex:0,revision:{id:'r1',bytes:firstEdit}},{fileId:'lazy',sourceIndex:1},{fileId:'lazy',sourceIndex:2,revision:{id:'r3',bytes:thirdEdit}}]
const full=await materializeRevisions(lazyBytes,lazyPages)
const fullDoc=await PDFDocument.load(full)
assert.equal(fullDoc.getTitle(),'Prueba de caché por página')
assert.equal(fullDoc.getPageCount(),3)
assert.equal(inspectPage(engine,full,0).objects[0].text,'Primera editada')
assert.deepEqual(inspectPage(engine,full,1),inspectPage(engine,lazyBytes,1))
assert.equal(inspectPage(engine,full,2).objects[0].text,'Tercera editada')
assert.deepEqual(fullDoc.getPages().map(p=>p.getSize()),[{width:400,height:300},{width:210,height:310},{width:500,height:200}])
assert.notEqual(pageWorkingKey(lazyPages[0]),pageWorkingKey({fileId:'lazy',sourceIndex:0}))
const reordered=await mergePdfs([{id:'lazy',bytes:lazyBytes}],[lazyPages[2],lazyPages[0]])
assert.equal(inspectPage(engine,reordered,0).objects[0].text,'Tercera editada')
assert.equal(inspectPage(engine,reordered,1).objects[0].text,'Primera editada')
assert.deepEqual(lazyBytes,lazyOriginal)
const forms=await PDFDocument.create()
forms.addPage()
forms.addPage()
forms.getForm().createTextField('campo').addToPage(forms.getPage(0),{x:10,y:10,width:100,height:20})
const formBytes=await forms.save()
const formPage=await openWorkingPage(formBytes,1)
assert.equal(formPage.isolated,false)
assert.equal(formPage.pageIndex,1)
assert.equal(formPage.bytes,formBytes)
console.log('caché por página, armado diferido y compatibilidad ok')


const compressedNative=await compressPdf(withImage,{mode:'lossless',dpi:300,quality:.85})
assert.ok(compressedNative.after<=compressedNative.before)
assert.deepEqual(inspectPage(engine,compressedNative.bytes,0),inspectPage(engine,withImage,0))
assert.deepEqual(withImage,imageBefore)
const imagePlacements=placements(engine,withImage,new Set(Array.from({length:4096},(_,i)=>i+1)))
assert.ok(imagePlacements)
assert.ok(imagePlacements.some(p=>Math.abs(p.widthPt-50)<.01&&Math.abs(p.heightPt-50)<.01),'La matriz de una imagen debe representar su tamaño colocado en puntos.')
console.log('compresión: conservación de objetos y resolución colocada ok')


// Exercise replacement of a shared RGB image using a deterministic JPEG
// fixture. The actual browser encoder is tested interactively.
const rgbDoc=await PDFDocument.create()
const rgbPage=rgbDoc.addPage([400,300])
const rgbRaw=new Uint8Array(128*64*3)
let seed=12345
for(let i=0;i<rgbRaw.length;i++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0
  rgbRaw[i]=[100,120,140][i%3]+(seed>>>24)%31-15
}
const rgbImage=rgbDoc.context.register(rgbDoc.context.stream(rgbRaw,{Type:'XObject',Subtype:'Image',Width:128,Height:64,ColorSpace:'DeviceRGB',BitsPerComponent:8}))
rgbPage.node.set(PDFName.of('Resources'),rgbDoc.context.obj({XObject:{I0:rgbImage}}))
rgbPage.node.set(PDFName.of('Contents'),rgbDoc.context.register(rgbDoc.context.stream('q 24 0 0 12 20 20 cm /I0 Do Q\nq 12 0 0 6 70 20 cm /I0 Do Q\n')))
const rgbPdf=await rgbDoc.save({useObjectStreams:false,updateFieldAppearances:false})
const rgbOriginal=rgbPdf.slice()
const jpegFixture=Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAQACADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDPooorvOEKKKKAP//Z','base64'))
let requested:[number,number]|undefined
const rgbCompressed=await compressPdf(rgbPdf,{mode:'images',dpi:96,quality:.8},(b,l)=>placements(engine,b,l),async(_image,w,h)=>{
  requested=[w,h]
  return jpegFixture
})
assert.deepEqual(requested,[32,16])
assert.equal(rgbCompressed.images,1)
assert.ok(rgbCompressed.after<rgbCompressed.before)
const rgbBefore=inspectPage(engine,rgbPdf,0),rgbAfter=inspectPage(engine,rgbCompressed.bytes,0)
assert.equal(rgbAfter.total,2)
assert.ok(rgbAfter.objects.every(o=>o.type===3&&o.pixels?.[0]===32&&o.pixels?.[1]===16))
assert.deepEqual(rgbAfter.objects.map(o=>o.bounds),rgbBefore.objects.map(o=>o.bounds))
assert.deepEqual(rgbPdf,rgbOriginal)
console.log('compresión de imagen compartida y geometría conservada ok')


// Form XObject nested placement: the child's 24x12 matrix is scaled twice
// by the outer form's placement. Tagged structure alone must not block it.
const nestedDoc=await PDFDocument.create()
const nestedPage=nestedDoc.addPage([400,300])
const nestedRaw=rgbRaw.slice()
const nestedImage=nestedDoc.context.register(nestedDoc.context.stream(nestedRaw,{Type:'XObject',Subtype:'Image',Width:128,Height:64,ColorSpace:'DeviceRGB',BitsPerComponent:8}))
const nestedForm=nestedDoc.context.register(nestedDoc.context.stream('q 24 0 0 12 0 0 cm /Im Do Q',{Type:'XObject',Subtype:'Form',BBox:[0,0,24,12],Resources:{XObject:{Im:nestedImage}}}))
nestedPage.node.set(PDFName.of('Resources'),nestedDoc.context.obj({XObject:{Fm:nestedForm}}))
nestedPage.node.set(PDFName.of('Contents'),nestedDoc.context.register(nestedDoc.context.stream('q 2 0 0 2 20 20 cm /Fm Do Q')))
const nestedPdf=await nestedDoc.save({useObjectStreams:false,updateFieldAppearances:false})
const nestedPlacement=placements(engine,nestedPdf,new Set([nestedRaw.length]))
assert.ok(nestedPlacement)
assert.equal(nestedPlacement.length,1)
assert.ok(Math.abs(nestedPlacement[0].widthPt-48)<.01)
assert.ok(Math.abs(nestedPlacement[0].heightPt-24)<.01)
console.log('compresión: colocación dentro de formulario gráfico ok')


// Delete non-adjacent objects in a single native transaction and verify the
// object between them is not deleted by shifting indices.
const deleteBefore=inspectPage(engine,withImage,0)
const deleteTargets=[im.index,text.index]
const deletedGroup=deleteSelection(engine,withImage,0,{kind:'deleteSelection',indices:deleteTargets})
const deleteAfter=inspectPage(engine,deletedGroup,0)
assert.equal(deleteAfter.total,deleteBefore.total-2)
assert.equal(deleteAfter.objects.length,1)
assert.equal(deleteAfter.objects[0].type,vector.type)
assert.deepEqual(deleteAfter.objects[0].bounds,vector.bounds)
assert.equal(deleteAfter.objects[0].color,vector.color)
assert.deepEqual(inspectPage(engine,deletedGroup,1),inspectPage(engine,withImage,1))
assert.equal((await PDFDocument.load(deletedGroup)).getPageCount(),2)
const deleteSingle=deleteSelection(engine,withImage,0,{kind:'deleteSelection',indices:[vector.index]})
assert.equal(inspectPage(engine,deleteSingle,0).total,deleteBefore.total-1)
assert.equal(readIsolatedText(engine,deleteSingle,0,text.index),'Hola mundo')
const blank=deleteSelection(engine,withImage,0,{kind:'deleteSelection',indices:deleteBefore.objects.map(o=>o.index)})
assert.equal(inspectPage(engine,blank,0).total,0)
assert.equal((await PDFDocument.load(blank)).getPageCount(),2)
assert.throws(()=>deleteSelection(engine,withImage,0,{kind:'deleteSelection',indices:[text.index,999999]}),/no editables/)
assert.throws(()=>deleteSelection(engine,withImage,0,{kind:'deleteSelection',indices:[text.index,text.index]}),/Selección/)
assert.throws(()=>deleteSelection(engine,withImage,0,{kind:'deleteSelection',indices:[]}),/Selección/)
assert.deepEqual(withImage,imageBefore)
console.log('eliminación individual y múltiple, objetos restantes y original inmutable ok')


// Force the real reconstruction route independently from the normal mutation.
// The old object must disappear, the replacement must remain native text,
// and unrelated objects must retain their index and geometry.
const fallbackBefore=inspectPage(engine,withImage,0)
const forced=replaceTextObject(engine,withImage,0,{kind:'text',index:text.index,text:'POETA PEDRO PRADO'},'substitute')
assert.equal(forced.strategy,'substitute')
assert.equal(readIsolatedText(engine,forced.bytes,0,text.index),'POETA PEDRO PRADO')
const fallbackAfter=inspectPage(engine,forced.bytes,0)
assert.equal(fallbackAfter.total,fallbackBefore.total)
assert.equal(fallbackAfter.objects[text.index].type,1)
assert.deepEqual(fallbackAfter.objects[text.index].matrix,fallbackBefore.objects[text.index].matrix)
assert.deepEqual(fallbackAfter.objects[vector.index].bounds,fallbackBefore.objects[vector.index].bounds)
assert.deepEqual(fallbackAfter.objects[im.index].bounds,fallbackBefore.objects[im.index].bounds)
assert.deepEqual(inspectPage(engine,forced.bytes,1),inspectPage(engine,withImage,1))
assert.deepEqual(withImage,imageBefore)
assert.equal(readIsolatedText(engine,editTextWithFallback(engine,forced.bytes,0,{kind:'text',index:text.index,text:'Árbol, niño y corazón'}).bytes,0,text.index),'Árbol, niño y corazón')
console.log('reemplazo nativo de texto y fuente alternativa editable ok')


// Exercise a genuine embedded TrueType/CID resource when an editable local
// font is available. No font program is committed to the repository.
const localFontPaths=[
  ...(process.env.WINDIR?[join(process.env.WINDIR,'Fonts','arial.ttf'),join(process.env.WINDIR,'Fonts','calibri.ttf')]:[]),
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf'
]
const fixtureText='POETA PEDRO PRADO'
const fixtureFont=localFontPaths.filter(p=>existsSync(p)).map(p=>new Uint8Array(readFileSync(p))).find(data=>!!buildTextEncoding(data,fixtureText))
if(fixtureFont){
  const fixture=await PDFDocument.create()
  fixture.registerFontkit(fontkit)
  const face=await fixture.embedFont(fixtureFont,{subset:false})
  const page=fixture.addPage([400,300])
  page.drawText('Texto anterior',{font:face,size:12,x:30,y:200})
  page.drawRectangle({x:30,y:30,width:20,height:20,color:rgb(0,0,0)})
  const input=await fixture.save()
  const snapshot=input.slice()
  const target=inspectPage(engine,input,0).objects.find(o=>o.type===1)
  assert.ok(target?.embedded)
  const encoding=buildTextEncoding(fixtureFont,fixtureText)!
  assert.equal(encoding.codes.length,fixtureText.length)
  const rebuilt=replaceTextObject(engine,input,0,{kind:'text',index:target.index,text:fixtureText},'reencoded')
  assert.equal(rebuilt.strategy,'reencoded')
  assert.equal(readIsolatedText(engine,rebuilt.bytes,0,target.index),fixtureText)
  assert.equal(inspectPage(engine,rebuilt.bytes,0).objects.find(o=>o.index===target.index)?.embedded,true)
  assert.deepEqual(input,snapshot)
  console.log('recodificación CID TrueType con fuente local ok')
}else console.log('recodificación CID: sin fuente de prueba local compatible; prueba omitida')


const paragraphDoc=await PDFDocument.create()
const paraRegular=await paragraphDoc.embedFont(StandardFonts.Helvetica)
const paraBold=await paragraphDoc.embedFont(StandardFonts.HelveticaBold)
const paraPage=paragraphDoc.addPage([400,400])
paraPage.drawText('1º',{font:paraBold,size:12,x:30,y:350})
paraPage.drawText('Primera',{font:paraRegular,size:12,x:53,y:350})
paraPage.drawText('línea',{font:paraRegular,size:12,x:115,y:350})
paraPage.drawText('segunda línea del texto.',{font:paraRegular,size:12,x:30,y:335})
paraPage.drawText('2º Otro párrafo independiente.',{font:paraRegular,size:12,x:30,y:300})
paragraphDoc.addPage([210,310])
const paragraphBytes=await paragraphDoc.save()
const paragraphSnapshot=paragraphBytes.slice()
const paragraphBefore=inspectPage(engine,paragraphBytes,0)
const detected=detectParagraph(paragraphBefore.objects,1)
assert.ok(detected)
assert.deepEqual(detected.indices,[0,1,2,3])
assert.equal(detected.text,'1º Primera línea segunda línea del texto.')
assert.equal(detected.dominant,1)
const manual=describeParagraph(paragraphBefore.objects,[1,2,3])
assert.ok(manual)
assert.ok(!manual.indices.includes(0))
const styled=styleWords(detected.words,'1º Primera línea nueva.',detected.dominant)
assert.equal(styled[0].style,0)
assert.equal(styled[3].style,detected.dominant)
const metrics=['uno','dos','tres'].map(text=>({text,style:0,breakBefore:false,width:20,space:5}))
assert.deepEqual(layoutParagraph(metrics,10,100,50,14,'justify').map(w=>[w.x,w.y]),[[10,100],[40,100],[10,86]])
assert.deepEqual(layoutParagraph(metrics.slice(0,2),10,100,50,14,'right').map(w=>w.x),[15,40])
assert.deepEqual(layoutParagraph(metrics.slice(0,2),10,100,50,14,'center').map(w=>w.x),[12.5,37.5])
for(const alignment of ['left','center','right','justify'] as const){
  const changed=editParagraph(engine,paragraphBytes,0,{kind:'paragraph',indices:detected.indices,text:'1º Primera línea nueva. Ahora se puede editar el párrafo completo.',alignment,width:230,leading:15,allowOverlap:false})
  const output=inspectPage(engine,changed.bytes,0)
  const remaining=output.objects.find(o=>o.text?.includes('Otro párrafo independiente.'))
  assert.ok(remaining)
  assert.deepEqual(remaining.bounds,paragraphBefore.objects[4].bounds)
  assert.equal((await PDFDocument.load(changed.bytes)).getPageCount(),2)
  assert.deepEqual(inspectPage(engine,changed.bytes,1),inspectPage(engine,paragraphBytes,1))
  const newRuns=output.objects.filter(o=>o.index<remaining.index).map(o=>readIsolatedText(engine,changed.bytes,0,o.index))
  assert.equal(newRuns.join(' '),'1º Primera línea nueva. Ahora se puede editar el párrafo completo.')
  assert.match(output.objects[0].font??'',/Bold/)
}
assert.deepEqual(paragraphBytes,paragraphSnapshot)
assert.throws(()=>editParagraph(engine,paragraphBytes,0,{kind:'paragraph',indices:detected.indices,text:'Una palabra demasiado larga para el ancho',alignment:'left',width:12,leading:15,allowOverlap:false}),/supera el ancho/)
console.log('detección, estilos y edición de párrafos con cuatro alineaciones ok')


// A right-aligned paragraph's actual ink does not start at its container
// origin. Repeated resizing must use the saved box, not the ink bounds.
const firstBox=editParagraph(engine,paragraphBytes,0,{kind:'paragraph',indices:detected.indices,text:'1º Primera línea nueva.',alignment:'right',width:240,left:35,leading:15,allowOverlap:false})
const region={...firstBox.region,id:'paragraph-test'}
assert.equal(region.left,35)
assert.equal(region.width,240)
assert.equal(region.alignment,'right')
const readBox=describeParagraph(inspectPage(engine,firstBox.bytes,0).objects,region.indices,region)
assert.ok(readBox)
assert.equal(readBox.left,35)
assert.equal(readBox.width,240)
assert.equal(readBox.text,'1º Primera línea nueva.')
const secondBox=editParagraph(engine,firstBox.bytes,0,{kind:'paragraph',indices:region.indices,text:region.text,alignment:region.alignment,width:190,left:55,leading:region.leading,allowOverlap:false,region})
assert.equal(secondBox.region.left,55)
assert.equal(secondBox.region.width,190)
assert.equal(secondBox.region.leading,15)
assert.equal(secondBox.region.alignment,'right')
assert.equal(secondBox.region.text,region.text)
assert.deepEqual(inspectPage(engine,secondBox.bytes,1),inspectPage(engine,paragraphBytes,1))
const afterResize=inspectPage(engine,secondBox.bytes,0)
for(const index of secondBox.region.indices){
  const item=afterResize.objects.find(o=>o.index===index)!
  assert.ok(Math.abs((item.size??0)-12)<.01)
}
const another={...region,id:'other',indices:[10,11],words:[{text:'Otro',style:10}]}
assert.deepEqual(reviseParagraphRegions([another],[2],[2])[0].indices,[9,10])
assert.deepEqual(reviseParagraphRegions([another],[10],[]),[])
assert.equal(reviseParagraphRegions([region],region.indices,[],undefined,{dx:10,dy:-5})[0].left,45)
assert.equal(reviseParagraphRegions([region],region.indices,[],undefined,{dx:10,dy:-5})[0].top,region.top-5)
console.log('cajas de párrafos persistentes, ajuste de ancho sin escala y referencias ok')
