import { useEffect, useRef, useState } from 'react'
import type { EditInspectionModel } from '../hooks/useEditInspection'
import { actionIcons, Icon } from './icons'

const types: Record<number, string> = { 1: 'Texto', 2: 'Trazado', 3: 'Imagen', 4: 'Sombreado', 5: 'Grupo' }
const button = 'rounded-lg border border-line bg-card px-3 py-1.5 text-sm hover:bg-raise disabled:opacity-40'
const heading = 'text-[11px] font-semibold tracking-[0.12em] text-gold uppercase'

export function EditStage({ model, pageCount }: { model: EditInspectionModel; pageCount: number }) {
  const { preview, error, loading, pageIndex, move, zoom, setZoom, selectedIndex, select } = model
  const scroll = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState(600)
  useEffect(() => {
    const element = scroll.current
    if (!element) return
    const observer = new ResizeObserver(entries => {
      const size = entries[0]?.contentRect
      if (size) setAvailable(Math.max(120, size.width - 32))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const width = preview ? Math.min(available, preview.width * 96 / 72) * zoom / 100 : 0
  const objects = preview && !preview.imageOnly ? [...preview.objects].sort((a,b) =>
    b.rect[2]*b.rect[3]-a.rect[2]*a.rect[3] || a.index-b.index,
  ) : []
  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button className={button} type="button" disabled={pageIndex <= 0} onClick={() => move(pageIndex-1)} aria-label="Página anterior"><Icon svg={actionIcons.antes}/></button>
          <span className="text-sm text-muted">Página {pageIndex+1} de {pageCount}</span>
          <button className={button} type="button" disabled={pageIndex+1 >= pageCount} onClick={() => move(pageIndex+1)} aria-label="Página siguiente"><Icon svg={actionIcons.despues}/></button>
        </div>
        <div className="flex items-center gap-2">
          <button className={button} type="button" disabled={zoom<=50} onClick={() => setZoom(z => Math.max(50,z-25))} aria-label="Reducir zoom">−</button>
          <button className={button} type="button" onClick={() => setZoom(100)} title="Ajustar zoom">{zoom}%</button>
          <button className={button} type="button" disabled={zoom>=250} onClick={() => setZoom(z => Math.min(250,z+25))} aria-label="Aumentar zoom">+</button>
        </div>
      </div>
      <div ref={scroll} className="min-h-0 flex-1 overflow-auto" onClick={() => select(null)}>
        {preview ? (
          <div className="relative mx-auto my-2 overflow-hidden bg-white shadow-md" style={{ width, aspectRatio: preview.width / preview.height }} onClick={event => { event.stopPropagation(); select(null) }}>
            <img className="absolute inset-0 h-full w-full select-none" draggable={false} src={preview.url} alt={'Página '+(pageIndex+1)} />
            {objects.map(o => (
              <button
                key={o.index}
                type="button"
                aria-label={(types[o.type] ?? 'Objeto')+' '+(o.index+1)}
                aria-pressed={selectedIndex===o.index}
                title={(types[o.type] ?? 'Objeto')+(o.text ? ': '+o.text.slice(0,80) : '')}
                onClick={event => { event.stopPropagation(); select(o.index) }}
                className={'absolute border focus-visible:outline-2 focus-visible:outline-stamp '+(selectedIndex===o.index ? 'z-10 border-stamp bg-stamp/15' : 'border-transparent hover:border-stamp hover:bg-stamp/10')}
                style={{ left:o.rect[0]*100+'%',top:o.rect[1]*100+'%',width:Math.max(.2,o.rect[2]*100)+'%',height:Math.max(.2,o.rect[3]*100)+'%' }}
              />
            ))}
          </div>
        ) : (
          <p className="mt-16 text-center text-sm text-muted" role="status">{loading ? 'Inspeccionando la página…' : error ?? 'No hay una página disponible.'}</p>
        )}
      </div>
    </section>
  )
}

export function EditDesk({ model }: { model: EditInspectionModel }) {
  const { preview, selected, selectedIndex, select, error } = model
  return (
    <div className="space-y-4">
      <section>
        <h2 className={heading}>Objetos de la página</h2>
        {!preview ? <p className="mt-2 text-sm text-muted">{error ?? 'Abre un PDF digital para inspeccionar sus elementos.'}</p> : (
          <>
            <p className="mt-2 text-sm text-muted">{preview.objects.length} de {preview.total} objetos con límites disponibles.</p>
            {preview.imageOnly ? (
              <p className="mt-2 rounded-lg border border-note-line bg-note-bg p-3 text-sm text-note">La página solo contiene imágenes. Puede ser un escaneo; la selección está desactivada. No se utiliza OCR.</p>
            ) : (
              <ol className="mt-2 max-h-52 space-y-1 overflow-y-auto">
                {preview.objects.map(o => (
                  <li key={o.index}>
                    <button
                      type="button"
                      aria-pressed={selectedIndex===o.index}
                      className={'block w-full truncate rounded-lg px-3 py-2 text-left text-sm '+(selectedIndex===o.index?'bg-stamp text-white':'bg-well hover:bg-raise')}
                      onClick={() => select(o.index)}
                      title={o.text}
                    >{o.index+1}. {types[o.type] ?? 'Objeto'}{o.text ? ' · '+o.text : ''}</button>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </section>
      <section className="border-t border-line pt-4">
        <h2 className={heading}>Propiedades</h2>
        {selected && !preview?.imageOnly ? (
          <div className="mt-2 space-y-3 text-sm">
            <p className="font-medium">{types[selected.type] ?? 'Objeto'} {selected.index+1}</p>
            {selected.text !== undefined && <div><p className="text-xs text-muted">Contenido</p><p className="mt-1 whitespace-pre-wrap break-words rounded-lg border border-line bg-well p-2 select-text">{selected.text || '(sin texto Unicode disponible)'}</p></div>}
            <dl className="grid grid-cols-2 gap-2">
              {[
                ['X',selected.bounds[0]], ['Y',selected.bounds[1]],
                ['Ancho',selected.bounds[2]-selected.bounds[0]], ['Alto',selected.bounds[3]-selected.bounds[1]],
              ].map(([label,value]) => <div key={label}><dt className="text-xs text-muted">{label}</dt><dd>{Number(value).toFixed(2)} pt</dd></div>)}
              {selected.font && <div className="col-span-2"><dt className="text-xs text-muted">Fuente</dt><dd className="break-all">{selected.font}</dd></div>}
              {selected.size !== undefined && <div><dt className="text-xs text-muted">Tamaño</dt><dd>{selected.size.toFixed(2)} pt</dd></div>}
              {selected.color && <div><dt className="text-xs text-muted">Relleno</dt><dd className="flex items-center gap-2"><span className="inline-block h-4 w-4 rounded border border-line" style={{background:selected.color}}/>{selected.color}</dd></div>}
            </dl>
            <p className="text-xs text-muted">Coordenadas PDF desde el origen de la página. Los grupos se inspeccionan como un único objeto.</p>
          </div>
        ) : <p className="mt-2 text-sm text-muted">Selecciona un elemento en el lienzo o en la lista.</p>}
      </section>
      <p className="border-t border-line pt-3 text-xs text-muted">Primera etapa: inspección y selección. El archivo permanece intacto.</p>
    </div>
  )
}
