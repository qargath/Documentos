function zipParts(files: { name: string; bytes: Uint8Array }[]) {
  if(files.length>65535)throw new Error('El ZIP supera el límite de archivos.')
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0

  for (const file of files) {
    const name = new TextEncoder().encode(safeName(file.name))
    const crc = crc32(file.bytes)
    if(name.length>65535||offset+30+name.length+file.bytes.length>0xffffffff)throw new Error('El ZIP supera el límite del formato clásico.')
    const local = new Uint8Array(30 + name.length)
    const view = new DataView(local.buffer)
    view.setUint32(0, 0x04034b50, true)
    view.setUint16(4, 20, true)
    view.setUint16(6, 0x0800, true)
    view.setUint16(8, 0, true)
    view.setUint16(10, 0, true)
    view.setUint16(12, 0, true)
    view.setUint32(14, crc, true)
    view.setUint32(18, file.bytes.length, true)
    view.setUint32(22, file.bytes.length, true)
    view.setUint16(26, name.length, true)
    view.setUint16(28, 0, true)
    local.set(name, 30)
    locals.push(local,file.bytes)

    const central = new Uint8Array(46 + name.length)
    const directory = new DataView(central.buffer)
    directory.setUint32(0, 0x02014b50, true)
    directory.setUint16(4, 20, true)
    directory.setUint16(6, 20, true)
    directory.setUint16(8, 0x0800, true)
    directory.setUint16(10, 0, true)
    directory.setUint16(12, 0, true)
    directory.setUint16(14, 0, true)
    directory.setUint32(16, crc, true)
    directory.setUint32(20, file.bytes.length, true)
    directory.setUint32(24, file.bytes.length, true)
    directory.setUint16(28, name.length, true)
    directory.setUint16(30, 0, true)
    directory.setUint16(32, 0, true)
    directory.setUint16(34, 0, true)
    directory.setUint16(36, 0, true)
    directory.setUint32(38, 0, true)
    directory.setUint32(42, offset, true)
    central.set(name, 46)
    centrals.push(central)
    offset += local.length+file.bytes.length
  }

  const directorySize = centrals.reduce((sum, entry) => sum + entry.length, 0)
  const end = new Uint8Array(22)
  const ending = new DataView(end.buffer)
  ending.setUint32(0, 0x06054b50, true)
  ending.setUint16(4, 0, true)
  ending.setUint16(6, 0, true)
  ending.setUint16(8, files.length, true)
  ending.setUint16(10, files.length, true)
  ending.setUint32(12, directorySize, true)
  ending.setUint32(16, offset, true)
  ending.setUint16(20, 0, true)

  const total=offset+directorySize+end.length
  if(total>0xffffffff)throw new Error('El ZIP supera el límite del formato clásico.')
  return {parts:[...locals,...centrals,end],total}
}

export function zipBlob(files:{name:string;bytes:Uint8Array}[]):Blob{
  return new Blob(zipParts(files).parts.map(p=>p.buffer instanceof ArrayBuffer?p as Uint8Array<ArrayBuffer>:new Uint8Array(p)),{type:'application/zip'})
}

export function zipStore(files:{name:string;bytes:Uint8Array}[]):Uint8Array{
  const {parts,total}=zipParts(files)
  const archive = new Uint8Array(total)
  let cursor = 0
  for (const chunk of parts) {
    archive.set(chunk, cursor)
    cursor += chunk.length
  }
  return archive
}

function safeName(name: string) {
  const cleaned = name.replace(/[\\/\u0000-\u001f]/g, '-').trim()
  return cleaned || 'parte.pdf'
}

const crcTable=Uint32Array.from({length:256},(_,i)=>{let crc=i;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^(crc&1?0xedb88320:0);return crc>>>0})
function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of bytes) crc=(crc>>>8)^crcTable[(crc^byte)&255]
  return (crc ^ 0xffffffff) >>> 0
}
