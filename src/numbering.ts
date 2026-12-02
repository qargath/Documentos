export type NumberZone = 'cabecera' | 'pie' | 'interno' | 'externo'

export const NUMBER_FACES = ['Arial', 'Times New Roman', 'Garamond', 'Georgia'] as const
export type NumberFace = (typeof NUMBER_FACES)[number]
export const NUMBER_FACE: NumberFace = 'Arial'
export const NUMBER_SIZE = 12

export function faceCss(face: NumberFace) {
  return face === 'Times New Roman' ? '"Times New Roman"' : face
}
export const NUMBER_BAND = 42

export interface PageMark {
  shown: number | null
  consumed: number | null
}

export function planNumbers(
  pageCount: number,
  fromPage: number,
  startAt: number,
  hidden: ReadonlySet<number>,
): PageMark[] {
  const marks: PageMark[] = []
  let next = startAt
  for (let index = 0; index < pageCount; index += 1) {
    if (index + 1 < fromPage) {
      marks.push({ shown: null, consumed: null })
      continue
    }
    const consumed = next
    next += 1
    marks.push({ shown: hidden.has(index) ? null : consumed, consumed })
  }
  return marks
}

export type NumberBind = 'centro' | 'interno' | 'externo'

export type NumberSpot =
  | 'arriba-adentro'
  | 'arriba-centro'
  | 'arriba-afuera'
  | 'abajo-adentro'
  | 'abajo-centro'
  | 'abajo-afuera'
  | 'externo-alto'
  | 'externo-centro'
  | 'externo-bajo'

export const NUMBER_SPOTS: {
  id: NumberSpot
  group: 'arriba' | 'abajo' | 'externo'
  label: string
  short: string
  zone: NumberZone
  bind: NumberBind
  align: number
}[] = [
  { id: 'arriba-adentro', group: 'arriba', label: 'arriba, adentro', short: 'Adentro', zone: 'cabecera', bind: 'interno', align: 0 },
  { id: 'arriba-centro', group: 'arriba', label: 'arriba al centro', short: 'Centro', zone: 'cabecera', bind: 'centro', align: 0.5 },
  { id: 'arriba-afuera', group: 'arriba', label: 'arriba, afuera', short: 'Afuera', zone: 'cabecera', bind: 'externo', align: 0 },
  { id: 'abajo-adentro', group: 'abajo', label: 'abajo, adentro', short: 'Adentro', zone: 'pie', bind: 'interno', align: 0 },
  { id: 'abajo-centro', group: 'abajo', label: 'abajo al centro', short: 'Centro', zone: 'pie', bind: 'centro', align: 0.5 },
  { id: 'abajo-afuera', group: 'abajo', label: 'abajo, afuera', short: 'Afuera', zone: 'pie', bind: 'externo', align: 0 },
  { id: 'externo-alto', group: 'externo', label: 'en el lateral externo, alto', short: 'Alto', zone: 'externo', bind: 'externo', align: 0.25 },
  { id: 'externo-centro', group: 'externo', label: 'en el lateral externo, al centro', short: 'Centro', zone: 'externo', bind: 'externo', align: 0.5 },
  { id: 'externo-bajo', group: 'externo', label: 'en el lateral externo, bajo', short: 'Bajo', zone: 'externo', bind: 'externo', align: 0.75 },
]

export function spotFor(zone: NumberZone, align: number, bind: NumberBind): NumberSpot | null {
  return (
    NUMBER_SPOTS.find((spot) => {
      if (spot.zone !== zone || spot.bind !== bind) return false
      if (zone === 'externo' || bind === 'centro') return spot.align === align
      return true
    })?.id ?? null
  )
}

export function edgeSide(zone: 'interno' | 'externo', pageIndex: number): 'left' | 'right' {
  const recto = pageIndex % 2 === 0
  if (zone === 'externo') return recto ? 'right' : 'left'
  return recto ? 'left' : 'right'
}

export function placeNumber(
  zone: NumberZone,
  align: number,
  pageIndex: number,
  pageWidth: number,
  pageHeight: number,
  textWidth: number,
  textHeight: number,
  bind: NumberBind = 'centro',
) {
  const along = zone === 'cabecera' || zone === 'pie' ? horizontalAlign(bind, align, pageIndex) : clamp01(align)
  const inset = 8
  if (zone === 'cabecera' || zone === 'pie') {
    const travel = Math.max(pageWidth - textWidth - inset * 2, 0)
    const x = inset + along * travel
    const y =
      zone === 'cabecera'
        ? pageHeight - (NUMBER_BAND + textHeight) / 2
        : (NUMBER_BAND - textHeight) / 2
    return { x, y: Math.max(0, y) }
  }
  const side = edgeSide(zone, pageIndex)
  const x =
    side === 'left'
      ? Math.max(0, (NUMBER_BAND - textWidth) / 2)
      : pageWidth - NUMBER_BAND + (NUMBER_BAND - textWidth) / 2
  const travel = Math.max(pageHeight - textHeight - inset * 2, 0)
  const y = pageHeight - inset - textHeight - along * travel
  return { x: Math.max(0, x), y: Math.max(0, y) }
}

export function horizontalAlign(bind: NumberBind, align: number, pageIndex: number) {
  if (bind === 'centro') return clamp01(align)
  return edgeSide(bind, pageIndex) === 'left' ? 0 : 1
}

export function previewAnchor(zone: NumberZone, align: number, pageIndex: number, bind: NumberBind = 'centro') {
  const along = `${8 + (zone === 'cabecera' || zone === 'pie' ? horizontalAlign(bind, align, pageIndex) : clamp01(align)) * 84}%`
  if (zone === 'cabecera') return { left: along, top: '8%', transform: 'translate(-50%, -50%)' }
  if (zone === 'pie') return { left: along, top: '92%', transform: 'translate(-50%, -50%)' }
  const side = edgeSide(zone, pageIndex)
  return {
    left: side === 'left' ? '8%' : '92%',
    top: along,
    transform: 'translate(-50%, -50%)',
  }
}

export function previewSpan(
  points: number,
  pageWidth: number,
  pageHeight: number,
  frameWidth: number,
  frameHeight: number,
) {
  if (points <= 0 || pageWidth <= 0 || pageHeight <= 0 || frameWidth <= 0 || frameHeight <= 0) return 0
  const shown = Math.min(frameWidth, frameHeight * (pageWidth / pageHeight))
  return (points * shown) / pageWidth
}

function clamp01(value: number) {
  if (!Number.isFinite(value)) return 0.5
  return Math.min(1, Math.max(0, value))
}
