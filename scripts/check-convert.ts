import assert from 'node:assert/strict'
import {defaultImport,imageLayout,rasterDimensions} from '../src/pdf/conversion-layout.ts'
import {createTiffWriter,decodeTiff,tiffMetadata} from '../src/pdf/tiff.ts'
import {assertStaticRaster,readRasterMetadata,writeRasterDensity} from '../src/pdf/raster-density.ts'
import {zipBlob,zipStore} from '../src/zip.ts'

const near=(a:number,b:number,tolerance=.03)=>assert.ok(Math.abs(a-b)<tolerance,a+' no coincide con '+b)
assert.deepEqual(rasterDimensions(612,792,300),[2550,3300])
assert.deepEqual(rasterDimensions(612,792,1200),[10200,13200])
assert.throws(()=>rasterDimensions(1000,1400,2400),/límite/)
assert.throws(()=>rasterDimensions(612,792,0),/válidos/)
const native=imageLayout(1200,600,{x:300,y:300},defaultImport)
near(native.pageWidth,288);near(native.pageHeight,144)
near(native.width,288);near(native.height,144)
const placed=imageLayout(1200,600,undefined,{...defaultImport,paper:'a4',orientation:'portrait',margin:10})
near(placed.pageWidth,210*72/25.4);near(placed.pageHeight,297*72/25.4)
near(placed.width,190*72/25.4);near(placed.width/placed.height,2)
near(placed.x,10*72/25.4)
assert.throws(()=>imageLayout(6000,6000,undefined,{...defaultImport,paper:'a4',fit:'actual'}),/no cabe/)
const source=Uint8Array.of(255,0,0,255,0,255,0,255,0,0,255,255,17,34,51,255,128,129,130,255,255,255,255,255)
const writer=createTiffWriter(3,2,600)
writer.writeRows(source.subarray(0,12));writer.writeRows(source.subarray(12))
const tiff=writer.finish()
assert.deepEqual(tiffMetadata(tiff).density,{x:600,y:600})
const decoded=await decodeTiff(tiff)
assert.equal(decoded.width,3);assert.equal(decoded.height,2)
assert.deepEqual(new Uint8Array(decoded.rgba),source)
assert.throws(()=>createTiffWriter(2,2,300).finish(),/incompleto/)
// Independent fixtures generated with Pillow/libtiff, asymmetric density.
const fixtures=[
'SUkqAAgAAAANAAABBAABAAAAAwAAAAEBBAABAAAAAgAAAAIBAwADAAAAqgAAAAMBAwABAAAAAQAAAAYBAwABAAAAAgAAABEBBAABAAAAwAAAABUBAwABAAAAAwAAABYBBAABAAAAAgAAABcBBAABAAAAEgAAABoBBQABAAAAsAAAABsBBQABAAAAuAAAABwBAwABAAAAAQAAACgBAwABAAAAAgAAAAAAAAAIAAgACAAsAQAAAQAAAFgCAAABAAAA/wAAAP8AAAD/ESIzgIGC////',
'SUkqABoAAACAP8AQOBQQIiIZoBAoJ/w2AgANAAABAwABAAAAAwAAAAEBAwABAAAAAgAAAAIBAwADAAAAzAAAAAMBAwABAAAABQAAAAYBAwABAAAAAgAAABEBBAABAAAACAAAABUBAwABAAAAAwAAABYBAwABAAAAAgAAABcBBAABAAAAEQAAABoBBQABAAAAvAAAABsBBQABAAAAxAAAABwBAwABAAAAAQAAACgBAwABAAAAAgAAAAAAAAAsAQAAAQAAAFgCAAABAAAACAAIAAgA',
'SUkqACAAAAB4nPvPwMDwH4QFlYwbGpv+//8PADp9B+QNAAABAwABAAAAAwAAAAEBAwABAAAAAgAAAAIBAwADAAAA0gAAAAMBAwABAAAACAAAAAYBAwABAAAAAgAAABEBBAABAAAACAAAABUBAwABAAAAAwAAABYBAwABAAAAAgAAABcBBAABAAAAGAAAABoBBQABAAAAwgAAABsBBQABAAAAygAAABwBAwABAAAAAQAAACgBAwABAAAAAgAAAAAAAAAsAQAAAQAAAFgCAAABAAAACAAIAAgA',
'SUkqABwAAAAA//4AAP/+AAD/BREiM4CBgv7/AA0AAAEDAAEAAAADAAAAAQEDAAEAAAACAAAAAgEDAAMAAADOAAAAAwEDAAEAAAAFgAAABgEDAAEAAAACAAAAEQEEAAEAAAAIAAAAFQEDAAEAAAADAAAAFgEDAAEAAAACAAAAFwEEAAEAAAATAAAAGgEFAAEAAAC+AAAAGwEFAAEAAADGAAAAHAEDAAEAAAABAAAAKAEDAAEAAAACAAAAAAAAACwBAAABAAAAWAIAAAEAAAAIAAgACAA='
]
for(const fixture of fixtures){
  const data=Uint8Array.from(Buffer.from(fixture,'base64'))
  const image=await decodeTiff(data)
  assert.deepEqual(new Uint8Array(image.rgba),source)
  assert.deepEqual(image.density,{x:300,y:600})
}
const png=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAHElEQVR4nGP4z8DA8J+BgeE/k5CScUNT0///DAA8nwbpWuXmTwAAAABJRU5ErkJggg==','base64'))
const webp=Uint8Array.from(Buffer.from('UklGRlwAAABXRUJQVlA4IFAAAADQAQCdASoDAAIAAUAmJagCdAEO+KiwAAD+C//PbfZv8THR9f0ct/Pmy8miUWn/nv/+jAvz//qb//9aH/+o/6MC/P/+pv/ZNvs+bmrgvrgAAA==','base64'))
for(const [format,image] of [['png',png],['webp',webp]] as const){
  assertStaticRaster(image,format)
  const copy=image.slice()
  const written=writeRasterDensity(image,format,1200,3,2)
  assertStaticRaster(written,format)
  const meta=readRasterMetadata(written,format)
  assert.ok(meta.density)
  near(meta.density.x,1200);near(meta.density.y,1200)
  assert.deepEqual(image,copy)
  const updated=writeRasterDensity(written,format,300,3,2)
  near(readRasterMetadata(updated,format).density!.x,300)
}
const jpeg=Uint8Array.of(255,216,255,224,0,16,74,70,73,70,0,1,1,0,0,1,0,1,0,0,255,217)
const jpegDensity=writeRasterDensity(jpeg,'jpeg',600,3,2)
assert.deepEqual(readRasterMetadata(jpegDensity,'jpeg').density,{x:600,y:600})
assert.equal(jpeg[13],0)
const entries=[{name:'pagina-1.tiff',bytes:tiff},{name:'pagina-2.png',bytes:png}]
assert.deepEqual(new Uint8Array(await zipBlob(entries).arrayBuffer()),zipStore(entries))
console.log('conversión: geometría, TIFF, DPI y ZIP ok')
