import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import {
  NUMBER_FACES,
  NUMBER_SIZE,
  NUMBER_SPOTS,
  edgeSide,
  faceCss,
  planNumbers,
  previewAnchor,
  previewSpan,
  spotFor,
  type NumberBind,
  type NumberFace,
  type NumberSpot,
  type NumberZone,
} from '../numbering'
import { paintNumber } from '../pdf/number'

export type NumberMode = 'automatico' | 'asistido'
export type NumberStep = 'modo' | 'config' | 'seleccion' | 'insercion' | 'previa'

export function NumberStage({
  pages,
  thumbs,
  boxes,
  cardWidth,
  step,
  mode,
  fromPage,
  startAt,
  zone,
  align,
  bind,
  size,
  face,
  excluded,
  facing,
  sampleId,
  onMode,
  onFromPage,
  onStartAt,
  onZone,
  onAlign,
  onBind,
  onToggle,
  onStep,
}: {
  pages: { id: string }[]
  thumbs: string[]
  boxes: { width: number; height: number }[]
  cardWidth: number
  step: NumberStep
  mode: NumberMode | null
  fromPage: number
  startAt: number
  zone: NumberZone
  align: number
  bind: NumberBind
  size: number
  face: NumberFace
  excluded: string[]
  facing: boolean
  sampleId: string | null
  onMode: (mode: NumberMode) => void
  onFromPage: (value: number) => void
  onStartAt: (value: number) => void
  onZone: (zone: NumberZone) => void
  onAlign: (value: number) => void
  onBind: (bind: NumberBind) => void
  onToggle: (id: string) => void
  onStep: (step: NumberStep) => void
}) {
  const hidden = new Set(pages.flatMap((page, index) => (excluded.includes(page.id) ? [index] : [])))
  const marks = planNumbers(pages.length, fromPage, startAt, hidden)
  const sampleIndex = Math.max(0, pages.findIndex((page) => page.id === sampleId))
  const opposite = pages.findIndex((_, index) => index !== sampleIndex && index % 2 !== sampleIndex % 2)
  const shownIndex = facing && opposite >= 0 ? opposite : sampleIndex

  if (step === 'modo') {
    return (
      <section className="mx-auto grid max-w-3xl gap-4 md:grid-cols-2">
        <ModeCard
          title="Automático"
          text="Pregunta la posición, desde qué página y en qué número. El número va en todas las páginas. Arial, 12 pt. Se descarga una copia."
          onClick={() => onMode('automatico')}
        />
        <ModeCard
          title="Asistido"
          text="Eliges desde qué página y en qué número. Luego quitas las páginas donde no quieres verlo, acomodas el número y revisas el resultado. Se descarga una copia."
          onClick={() => onMode('asistido')}
        />
      </section>
    )
  }

  if (step === 'config') {
    return (
      <section className="mx-auto max-w-xl space-y-6">
        <StepBack label="Elegir modo" onClick={() => onStep('modo')} />
        <header>
          <h2 className="font-display text-2xl">{mode === 'asistido' ? 'Asistido' : 'Automático'}</h2>
          <p className="mt-1 text-sm text-muted">
            {mode === 'asistido'
              ? 'El número de las páginas que quites después igual avanza.'
              : 'El número se imprime en todas las páginas, desde la que indiques. Arial, 12 pt.'}
          </p>
        </header>
        {mode === 'automatico' ? (
          <fieldset>
            <legend className="text-[11px] font-semibold tracking-[0.12em] text-gold uppercase">Posición</legend>
            <div className="mt-2">
              <PlaceGrid
                zone={zone}
                align={align}
                bind={bind}
                pageIndex={Math.max(0, fromPage - 1)}
                onPlace={(nextZone, nextAlign, nextBind) => {
                  onZone(nextZone)
                  onAlign(nextAlign)
                  onBind(nextBind)
                }}
              />
            </div>
          </fieldset>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Desde la página"
            value={fromPage}
            min={1}
            max={pages.length}
            onChange={onFromPage}
          />
          <Field label="Empieza en el número" value={startAt} min={0} max={99999} onChange={onStartAt} />
        </div>
        {mode === 'asistido' ? (
          <button
            type="button"
            className="rounded-xl bg-stamp px-4 py-2 text-sm font-semibold text-white"
            onClick={() => onStep('seleccion')}
          >
            Ver las páginas
          </button>
        ) : (
          <p className="text-sm text-muted">Prepara el PDF cuando la posición y el inicio estén listos. El original no cambia.</p>
        )}
      </section>
    )
  }

  if (step === 'seleccion') {
    return (
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <StepBack label="Inicio" onClick={() => onStep('config')} />
          <button
            type="button"
            className="rounded-xl bg-stamp px-4 py-2 text-sm font-semibold text-white"
            onClick={() => onStep('insercion')}
          >
            Acomodar el número
          </button>
        </div>
        <p className="text-sm text-muted">
          Toca una página para quitar el número. Esa página igual cuenta en la serie.
        </p>
        <ol
          className="grid gap-4"
          style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${cardWidth}px, 1fr))` }}
        >
          {pages.map((page, index) => {
            const mark = marks[index]
            const before = mark?.consumed == null
            const hiddenPage = !before && mark?.shown == null
            return (
              <li key={page.id}>
                <button
                  type="button"
                  disabled={before}
                  aria-pressed={!before && !hiddenPage}
                  className={`w-full rounded-2xl border bg-card p-2 text-left ${
                    before
                      ? 'border-line opacity-50'
                      : hiddenPage
                        ? 'border-dashed border-line'
                        : 'border-stamp ring-2 ring-stamp'
                  }`}
                  onClick={() => onToggle(page.id)}
                >
                  <span className="relative block aspect-[3/4] overflow-hidden rounded-xl bg-[#f4efe6]">
                    {thumbs[index] ? (
                      <img src={thumbs[index]} alt="" className="h-full w-full object-contain" draggable={false} />
                    ) : (
                      <span className="block h-full w-full animate-pulse bg-[#efe6da]" />
                    )}
                    <span className="absolute top-2 left-2 rounded-md bg-[#211c18]/90 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                      pág. {index + 1}
                    </span>
                  </span>
                  <span className="mt-2 block text-center text-sm text-muted">
                    {before
                      ? 'Antes del inicio'
                      : hiddenPage
                        ? `Sin número · cuenta ${mark?.consumed}`
                        : `Número ${mark?.shown}`}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      </section>
    )
  }

  if (step === 'insercion') {
    return (
      <div className="h-full min-h-0 w-full flex-1 [container-type:size]">
        <SheetBoard
          thumb={thumbs[shownIndex] ?? ''}
          pageWidth={boxes[shownIndex]?.width ?? 0}
          pageHeight={boxes[shownIndex]?.height ?? 0}
          zone={zone}
          align={align}
          bind={bind}
          pageIndex={shownIndex}
          label={String(marks[shownIndex]?.consumed ?? startAt)}
          size={size}
          face={face}
        />
      </div>
    )
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <StepBack label="Inserción" onClick={() => onStep('insercion')} />
        <p className="text-sm text-muted">Así queda la copia. El original no se modifica.</p>
      </div>
      <ol
        className="grid gap-4"
        style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${cardWidth}px, 1fr))` }}
      >
        {pages.map((page, index) => {
          const mark = marks[index]
          return (
            <li key={page.id} className="rounded-2xl border border-line bg-card p-2">
              <PreviewSheet
                thumb={thumbs[index] ?? ''}
                pageWidth={boxes[index]?.width ?? 0}
                pageHeight={boxes[index]?.height ?? 0}
                text={mark?.shown != null ? String(mark.shown) : ''}
                size={size}
                face={face}
                anchor={previewAnchor(zone, align, index, bind)}
              />
              <span className="mt-2 block text-center text-sm text-muted">
                {mark?.shown != null ? `Número ${mark.shown}` : mark?.consumed != null ? 'Sin número' : 'Sin numerar'}
              </span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function SheetBoard({
  thumb,
  pageWidth,
  pageHeight,
  zone,
  align,
  bind,
  pageIndex,
  label,
  size,
  face,
}: {
  thumb: string
  pageWidth: number
  pageHeight: number
  zone: NumberZone
  align: number
  bind: NumberBind
  pageIndex: number
  label: string
  size: number
  face: NumberFace
}) {
  const frameRef = useRef<HTMLDivElement>(null)
  const frame = useFrameSize(frameRef)
  const ratio = pageWidth > 0 && pageHeight > 0 ? pageHeight / pageWidth : 4 / 3
  return (
    <div className="flex h-full w-full items-center justify-center">
      <div
        ref={frameRef}
        className="relative max-w-full overflow-hidden bg-[#f7f4ee] shadow-[0_16px_40px_rgba(40,28,16,0.16)]"
        style={{
          aspectRatio: pageWidth > 0 && pageHeight > 0 ? `${pageWidth} / ${pageHeight}` : '3 / 4',
          height: `min(100cqh, calc(100cqw * ${ratio}))`,
        }}
      >
        {thumb ? <img src={thumb} alt="" className="h-full w-full object-contain" draggable={false} /> : null}
        <NumberGlyph
          text={label}
          size={size}
          face={face}
          pageWidth={pageWidth}
          pageHeight={pageHeight}
          frameWidth={frame.width}
          frameHeight={frame.height}
          className="absolute bg-[#f7f4ee]"
          style={previewAnchor(zone, align, pageIndex, bind)}
        />
      </div>
    </div>
  )
}

export function NumberDesk({
  pages,
  sampleId,
  facing,
  zone,
  align,
  bind,
  face,
  size,
  onFacing,
  onZone,
  onAlign,
  onBind,
  onFace,
  onSize,
  onStep,
}: {
  pages: { id: string }[]
  sampleId: string | null
  facing: boolean
  zone: NumberZone
  align: number
  bind: NumberBind
  face: NumberFace
  size: number
  onFacing: (facing: boolean) => void
  onZone: (zone: NumberZone) => void
  onAlign: (value: number) => void
  onBind: (bind: NumberBind) => void
  onFace: (face: NumberFace) => void
  onSize: (value: number) => void
  onStep: (step: NumberStep) => void
}) {
  const sampleIndex = Math.max(0, pages.findIndex((page) => page.id === sampleId))
  const opposite = pages.findIndex((_, index) => index !== sampleIndex && index % 2 !== sampleIndex % 2)
  const shownIndex = facing && opposite >= 0 ? opposite : sampleIndex
  const mirrored = zone === 'externo' ? 'externo' : bind === 'centro' ? null : bind
  const side = mirrored ? edgeSide(mirrored, shownIndex) : null
  return (
    <div className="flex flex-col gap-5">
      <section>
        <DeskHead title="Ubicación" hint="Dónde irá el número" />
        <div className="mt-2">
          <PlaceGrid
            zone={zone}
            align={align}
            bind={bind}
            pageIndex={shownIndex}
            onPlace={(nextZone, nextAlign, nextBind) => {
              onZone(nextZone)
              onAlign(nextAlign)
              onBind(nextBind)
            }}
          />
        </div>
        {side ? (
          <p className="mt-2 text-xs text-muted">
            En esta página queda a la {side === 'right' ? 'derecha' : 'izquierda'}. En la de enfrente, al otro lado.
          </p>
        ) : null}
      </section>
      {opposite >= 0 ? (
        <section>
          <DeskHead title="Páginas enfrentadas" hint="Pliego de libro" />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={!facing}
              className={`rounded-xl border px-3 py-2 text-sm ${facing ? 'border-line bg-raise' : 'border-stamp bg-stamp text-white'}`}
              onClick={() => onFacing(false)}
            >
              Esta página
            </button>
            <button
              type="button"
              aria-pressed={facing}
              className={`rounded-xl border px-3 py-2 text-sm ${facing ? 'border-stamp bg-stamp text-white' : 'border-line bg-raise'}`}
              onClick={() => onFacing(true)}
            >
              La de enfrente
            </button>
          </div>
          <p className="mt-2 text-xs text-muted">
            Página {shownIndex + 1}, {shownIndex % 2 === 0 ? 'impar' : 'par'}.
          </p>
        </section>
      ) : null}
      <section>
        <DeskHead title="Estilo y fuente" hint={face} />
        <div className="mt-2 grid grid-cols-[1fr_5.5rem] gap-2">
          <select
            aria-label="Tipografía"
            value={face}
            className="rounded-xl border border-line bg-raise px-3 py-2 text-sm"
            style={{ fontFamily: faceCss(face) }}
            onChange={(event) => {
              const next = NUMBER_FACES.find((item) => item === event.target.value)
              if (next) onFace(next)
            }}
          >
            {NUMBER_FACES.map((item) => (
              <option key={item} value={item} style={{ fontFamily: faceCss(item) }}>
                {item}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="tamano-numero">
            Tamaño
          </label>
          <input
            id="tamano-numero"
            type="number"
            min={8}
            max={72}
            aria-label="Tamaño en puntos"
            value={size}
            className="w-full rounded-xl border border-line bg-raise px-2 py-2 text-sm"
            onChange={(event) => onSize(clampInt(event.target.value, 8, 72, NUMBER_SIZE))}
          />
        </div>
      </section>
      <div className="flex items-center justify-between gap-3">
        <button type="button" className="text-sm text-muted underline" onClick={() => onStep('seleccion')}>
          Páginas
        </button>
        <button
          type="button"
          className="rounded-xl bg-stamp px-4 py-2 text-sm font-semibold text-white"
          onClick={() => onStep('previa')}
        >
          Ver todas las páginas
        </button>
      </div>
    </div>
  )
}

function DeskHead({ title, hint }: { title: string; hint: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 className="text-[11px] font-semibold tracking-[0.12em] text-gold uppercase">{title}</h2>
      <p className="text-xs text-muted">{hint}</p>
    </div>
  )
}

function PlaceGrid({
  zone,
  align,
  bind,
  pageIndex,
  onPlace,
}: {
  zone: NumberZone
  align: number
  bind: NumberBind
  pageIndex: number
  onPlace: (zone: NumberZone, align: number, bind: NumberBind) => void
}) {
  const active = spotFor(zone, align, bind)
  const recto = pageIndex % 2 === 0
  const groups = [
    { id: 'arriba', title: 'Arriba' },
    { id: 'abajo', title: 'Abajo' },
  ] as const
  return (
    <div className="space-y-3">
      {groups.map((group) => {
        const spots = NUMBER_SPOTS.filter((spot) => spot.group === group.id)
        const adentro = spots.find((spot) => spot.bind === 'interno')
        const centro = spots.find((spot) => spot.bind === 'centro')
        const afuera = spots.find((spot) => spot.bind === 'externo')
        const row = recto ? [adentro, centro, afuera] : [afuera, centro, adentro]
        return (
          <div key={group.id}>
            <p className="mb-1 text-xs text-muted">{group.title}</p>
            <div className="grid grid-cols-3 gap-2">
              {row.map((spot) =>
                spot ? (
                  <PlaceButton
                    key={spot.id}
                    spot={spot.id}
                    pageIndex={pageIndex}
                    pressed={active === spot.id}
                    onPlace={onPlace}
                  />
                ) : null,
              )}
            </div>
          </div>
        )
      })}
      <div>
        <p className="mb-1 text-xs text-muted">Lateral externo</p>
        <div className="grid grid-cols-3 gap-2">
          {NUMBER_SPOTS.filter((spot) => spot.group === 'externo').map((spot) => (
            <PlaceButton key={spot.id} spot={spot.id} pageIndex={pageIndex} pressed={active === spot.id} onPlace={onPlace} />
          ))}
        </div>
      </div>
    </div>
  )
}

function PlaceButton({
  spot,
  pageIndex,
  pressed,
  onPlace,
}: {
  spot: NumberSpot
  pageIndex: number
  pressed: boolean
  onPlace: (zone: NumberZone, align: number, bind: NumberBind) => void
}) {
  const item = NUMBER_SPOTS.find((entry) => entry.id === spot)
  if (!item) return null
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={item.label}
      className={`flex flex-col items-center gap-1 rounded-xl border px-1 py-2 text-[11px] leading-tight ${
        pressed ? 'border-stamp bg-stamp text-white' : 'border-line bg-raise text-ink hover:bg-well'
      }`}
      onClick={() => onPlace(item.zone, item.align, item.bind)}
    >
      <PlaceMark spot={item.id} pageIndex={pageIndex} />
      <span>{item.short}</span>
    </button>
  )
}

function PlaceMark({ spot, pageIndex }: { spot: NumberSpot; pageIndex: number }) {
  const outer = edgeSide('externo', pageIndex) === 'left' ? 3 : 22
  const inner = edgeSide('interno', pageIndex) === 'left' ? 4 : 17
  const mark: Record<NumberSpot, { x: number; y: number; w: number; h: number }> = {
    'arriba-adentro': { x: inner, y: 4, w: 7, h: 3 },
    'arriba-centro': { x: 10.5, y: 4, w: 7, h: 3 },
    'arriba-afuera': { x: outer === 3 ? 4 : 17, y: 4, w: 7, h: 3 },
    'abajo-adentro': { x: inner, y: 29, w: 7, h: 3 },
    'abajo-centro': { x: 10.5, y: 29, w: 7, h: 3 },
    'abajo-afuera': { x: outer === 3 ? 4 : 17, y: 29, w: 7, h: 3 },
    'externo-alto': { x: outer, y: 10.5, w: 3, h: 3.5 },
    'externo-centro': { x: outer, y: 16.5, w: 3, h: 3.5 },
    'externo-bajo': { x: outer, y: 22.5, w: 3, h: 3.5 },
  }
  const box = mark[spot]
  return (
    <svg viewBox="0 0 28 36" className="h-8 w-6" aria-hidden="true">
      <rect x="1.5" y="1.5" width="25" height="33" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <rect x={box.x} y={box.y} width={box.w} height={box.h} rx="0.6" fill="currentColor" />
    </svg>
  )
}

function ModeCard({ title, text, onClick }: { title: string; text: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="rounded-3xl border border-line bg-card p-6 text-left hover:border-stamp"
      onClick={onClick}
    >
      <span className="font-display text-2xl">{title}</span>
      <span className="mt-2 block text-sm text-muted">{text}</span>
    </button>
  )
}

function StepBack({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="text-sm text-muted underline" onClick={onClick}>
      {label}
    </button>
  )
}

function Field({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}) {
  return (
    <label className="block text-sm text-ink">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        value={value}
        className="mt-1 w-full rounded-xl border border-line bg-raise px-3 py-2"
        onChange={(event) => onChange(clampInt(event.target.value, min, max, min))}
      />
    </label>
  )
}

function PreviewSheet({
  thumb,
  pageWidth,
  pageHeight,
  text,
  size,
  face,
  anchor,
}: {
  thumb: string
  pageWidth: number
  pageHeight: number
  text: string
  size: number
  face: NumberFace
  anchor: { left: string; top: string; transform: string }
}) {
  const frameRef = useRef<HTMLSpanElement>(null)
  const frame = useFrameSize(frameRef)
  return (
    <span
      ref={frameRef}
      className="relative block overflow-hidden rounded-xl bg-[#f4efe6]"
      style={{ aspectRatio: pageWidth > 0 && pageHeight > 0 ? `${pageWidth} / ${pageHeight}` : '3 / 4' }}
    >
      {thumb ? <img src={thumb} alt="" className="h-full w-full object-contain" draggable={false} /> : (
        <span className="block h-full w-full animate-pulse bg-[#efe6da]" />
      )}
      {text ? (
        <NumberGlyph
          text={text}
          size={size}
          face={face}
          pageWidth={pageWidth}
          pageHeight={pageHeight}
          frameWidth={frame.width}
          frameHeight={frame.height}
          className="absolute bg-[#f7f4ee]"
          style={anchor}
        />
      ) : null}
    </span>
  )
}

function NumberGlyph({
  text,
  size,
  face,
  pageWidth,
  pageHeight,
  frameWidth,
  frameHeight,
  className,
  style,
  label,
  onPointerDown,
  onPointerMove,
}: {
  text: string
  size: number
  face: NumberFace
  pageWidth: number
  pageHeight: number
  frameWidth: number
  frameHeight: number
  className: string
  style: { left: string; top: string; transform: string }
  label?: string
  onPointerDown?: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onPointerMove?: (event: ReactPointerEvent<HTMLButtonElement>) => void
}) {
  const glyph = useMemo(() => paintNumber(text, size, face), [text, size, face])
  const width = previewSpan(glyph.width, pageWidth, pageHeight, frameWidth, frameHeight)
  const height = previewSpan(glyph.height, pageWidth, pageHeight, frameWidth, frameHeight)
  const pad = previewSpan(2, pageWidth, pageHeight, frameWidth, frameHeight)
  if (width <= 0 || height <= 0) return null
  const box = {
    ...style,
    boxSizing: 'border-box' as const,
    width: width + pad * 2,
    height: height + pad * 2,
    padding: pad,
  }
  const image = <img src={glyph.url} alt="" draggable={false} style={{ width, height, display: 'block' }} />
  if (!onPointerDown) {
    return (
      <span className={className} style={box}>
        {image}
      </span>
    )
  }
  return (
    <button
      type="button"
      className={`rounded-sm p-0 ${className}`}
      style={box}
      aria-label={label}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
    >
      {image}
    </button>
  )
}

function useFrameSize(ref: { current: HTMLElement | null }) {
  const [box, setBox] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const read = () => {
      const next = { width: node.clientWidth, height: node.clientHeight }
      setBox((prev) => (prev.width === next.width && prev.height === next.height ? prev : next))
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref])
  return box
}

function clampInt(text: string, min: number, max: number, fallback: number) {
  const value = Math.floor(Number(text))
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}
