import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { PartSummary } from '../split'
import type { HistoryStep, PageItem } from '../state'
import { actionIcons, atajosIcon, Icon, originalIcon, toolIcons } from './icons'
import { MergePanel } from './MergePanel'
import { SplitPanel } from './SplitPanel'
import { toolById, type ToolId } from './Sidebar'

type PanelTab = 'paginas' | 'historial' | 'atajos'

interface DetailsPanelProps {
  tool: ToolId
  fileName: string | null
  pageCount: number
  byteLength: number
  status: string
  error: string | null
  thumbError: string | null
  changed: boolean
  pages: PageItem[]
  selectedIds: string[]
  steps: HistoryStep[]
  index: number
  canMoveEarlier: boolean
  canMoveLater: boolean
  canUndo: boolean
  canRedo: boolean
  canPrepare: boolean
  canDownload: boolean
  preparing: boolean
  prepareLabel: string
  downloadLabel: string
  restoreLabel: string
  mergeFiles: { id: string; name: string; pageCount: number }[]
  onShiftMergeFile: (id: string, toward: 'before' | 'after') => void
  onRemoveMergeFile: (id: string) => void
  splitParts: PartSummary[]
  canClearCuts: boolean
  onClearCuts: () => void
  onPick: () => void
  canClearWorkspace: boolean
  onClearWorkspace: () => void
  onMoveStart: () => void
  onMoveBefore: () => void
  onMoveAfter: () => void
  onMoveEnd: () => void
  onUndo: () => void
  onRedo: () => void
  onRestore: () => void
  onGoto: (index: number) => void
  historyLocked: boolean
  onPrepare: () => void
  onDownload: () => void
  numberDesk?: ReactNode
  editDesk?: ReactNode
  compressionDesk?: ReactNode
  conversionDesk?: ReactNode
}

export function DetailsPanel(props: DetailsPanelProps) {
  const current = toolById(props.tool)
  const selected = new Set(props.selectedIds)
  const editing = props.tool === 'editar'
  const [orderTab, setOrderTab] = useState<PanelTab>('paginas')
  const [editorTab, setEditorTab] = useState<PanelTab>('paginas')
  const tab = editing ? editorTab : orderTab
  const setTab = editing ? setEditorTab : setOrderTab
  const currentStep = useRef<HTMLButtonElement>(null)
  const changes = Math.max(0, props.steps.length - 1)

  useEffect(() => {
    currentStep.current?.scrollIntoView({ block: 'nearest' })
  }, [props.index, props.steps.length, tab])

  return (
    <aside className="flex h-full min-h-0 w-[360px] shrink-0 flex-col overflow-hidden border-l border-line bg-card/80 px-4 py-5">
      <div className="flex shrink-0 items-start justify-between gap-3">
        <div className="min-w-0 pt-0.5">
          {props.fileName ? (
            <>
              <p className="truncate font-display text-xl leading-tight">{fileTitle(props.fileName)}</p>
              <p className="mt-0.5 text-xs text-muted">
                {props.pageCount} {props.pageCount === 1 ? 'página' : 'páginas'} · {formatBytes(props.byteLength)}
              </p>
            </>
          ) : (
            <p className="text-sm leading-snug text-muted">Todavía no hay un PDF abierto.</p>
          )}
        </div>
        <div className="shrink-0">
          <h2 className="text-[11px] font-semibold tracking-[0.12em] text-gold uppercase">Archivo y flujo</h2>
          <div className="mt-1.5 inline-flex items-center gap-0.5 rounded-xl border-[1.5px] border-line bg-well px-1.5 py-1">
        <IconButton label="Importar" svg={actionIcons.importar} disabled={props.historyLocked} tip="below" onClick={props.onPick} />
        <IconButton label="Limpiar espacio de trabajo" svg={actionIcons.limpiar} disabled={!props.canClearWorkspace} tip="below" preserveFocus onClick={props.onClearWorkspace} />
        <IconButton
          label={props.preparing ? 'Armando…' : props.prepareLabel}
          svg={actionIcons.preparar}
          disabled={!props.canPrepare}
          tone={props.canPrepare || props.preparing ? 'stamp' : 'default'}
          tip="below"
          onClick={props.onPrepare}
        />
        <IconButton
          label={props.downloadLabel}
          svg={actionIcons.descargar}
          disabled={!props.canDownload}
          tone={props.canDownload ? 'ready' : 'default'}
          tip="below"
          onClick={props.onDownload}
        />
          </div>
        </div>
      </div>
      {props.status ? (
        <p className="mt-3 text-sm text-muted" aria-live="polite">
          {props.status}
        </p>
      ) : null}
      {props.error ? <p className="mt-2 text-sm font-medium text-stamp">{props.error}</p> : null}
      {props.thumbError ? <p className="mt-2 text-sm text-muted">{props.thumbError}</p> : null}

      {props.tool === 'dividir' ? (
        <SplitPanel
          pageCount={props.pageCount}
          parts={props.splitParts}
          canClear={props.canClearCuts}
          onClear={props.onClearCuts}
        />
      ) : props.tool === 'unir' ? (
        <div className="mt-4 flex min-h-0 flex-1 flex-col">
          <section className="shrink-0">
            <h2 className="text-[11px] font-semibold tracking-[0.12em] text-gold uppercase">Acciones</h2>
            <div className="mt-2 flex items-center justify-between rounded-xl border-[1.5px] border-line bg-well px-1.5 py-1">
              <IconButton label="Al inicio" svg={actionIcons.alInicio} disabled={!props.canMoveEarlier} onClick={props.onMoveStart} />
              <IconButton label="Antes" svg={actionIcons.antes} disabled={!props.canMoveEarlier} onClick={props.onMoveBefore} />
              <IconButton label="Después" svg={actionIcons.despues} disabled={!props.canMoveLater} onClick={props.onMoveAfter} />
              <IconButton label="Al final" svg={actionIcons.alFinal} disabled={!props.canMoveLater} onClick={props.onMoveEnd} />
              <span className="mx-0.5 h-5 w-px shrink-0 bg-line" aria-hidden="true" />
              <IconButton label="Deshacer (Ctrl+Z)" svg={actionIcons.deshacer} disabled={!props.canUndo} onClick={props.onUndo} />
              <IconButton
                label="Rehacer (Ctrl+Mayús+Z)"
                svg={actionIcons.rehacer}
                disabled={!props.canRedo}
                align="end"
                onClick={props.onRedo}
              />
              <span className="mx-0.5 h-5 w-px shrink-0 bg-line" aria-hidden="true" />
              <IconButton
                label={props.restoreLabel}
                svg={actionIcons.restaurar}
                disabled={!props.changed}
                align="end"
                onClick={props.onRestore}
              />
            </div>
          </section>
          <MergePanel files={props.mergeFiles} onShift={props.onShiftMergeFile} onRemove={props.onRemoveMergeFile} />
        </div>
      ) : props.tool === 'comprimir' || props.tool === 'convertir' ? (
        <div className="mt-4 flex min-h-0 flex-1 flex-col gap-3">
          <div className="flex items-center gap-1 rounded-xl border border-line bg-well px-1.5 py-1">
            <IconButton label="Deshacer (Ctrl+Z)" svg={actionIcons.deshacer} disabled={!props.canUndo} onClick={props.onUndo}/>
            <IconButton label="Rehacer (Ctrl+Mayús+Z)" svg={actionIcons.rehacer} disabled={!props.canRedo} onClick={props.onRedo}/>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">{props.tool==='convertir'?props.conversionDesk:props.compressionDesk}</div>
        </div>
      ) : props.tool === 'extraer' ? (
        <ExtractPanel pages={props.pages} selectedIds={props.selectedIds} pageCount={props.pageCount} />
      ) : props.tool === 'numerar' ? (
        props.numberDesk ? (
          <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1">{props.numberDesk}</div>
        ) : (
          <section className="mt-4">
            <h2 className="text-[11px] font-semibold tracking-[0.12em] text-gold uppercase">Copia numerada</h2>
            <p className="mt-2 text-sm text-muted">Preparar arma un PDF nuevo. El archivo abierto queda igual.</p>
          </section>
        )
      ) : (editing || current.ready) ? (
        <div className="mt-4 flex min-h-0 flex-1 flex-col">
          {editing ? (
            <section className="shrink-0">
              <h2 className="text-[11px] font-semibold tracking-[0.12em] text-gold uppercase">Acciones</h2>
              <div className="mt-2 flex items-center gap-1 rounded-xl border-[1.5px] border-line bg-well px-1.5 py-1">
                <IconButton label="Deshacer (Ctrl+Z)" svg={actionIcons.deshacer} disabled={!props.canUndo} onClick={props.onUndo}/>
                <IconButton label="Rehacer (Ctrl+Mayús+Z)" svg={actionIcons.rehacer} disabled={!props.canRedo} onClick={props.onRedo}/>
              </div>
            </section>
          ) : (
          <section className="shrink-0">
            <h2 className="text-[11px] font-semibold tracking-[0.12em] text-gold uppercase">Acciones</h2>
            <div className="mt-2 flex items-center justify-between rounded-xl border-[1.5px] border-line bg-well px-1.5 py-1">
              <IconButton label="Al inicio" svg={actionIcons.alInicio} disabled={!props.canMoveEarlier} onClick={props.onMoveStart} />
              <IconButton label="Antes" svg={actionIcons.antes} disabled={!props.canMoveEarlier} onClick={props.onMoveBefore} />
              <IconButton label="Después" svg={actionIcons.despues} disabled={!props.canMoveLater} onClick={props.onMoveAfter} />
              <IconButton label="Al final" svg={actionIcons.alFinal} disabled={!props.canMoveLater} onClick={props.onMoveEnd} />
              <span className="mx-0.5 h-5 w-px shrink-0 bg-line" aria-hidden="true" />
              <IconButton label="Deshacer (Ctrl+Z)" svg={actionIcons.deshacer} disabled={!props.canUndo} onClick={props.onUndo} />
              <IconButton
                label="Rehacer (Ctrl+Mayús+Z)"
                svg={actionIcons.rehacer}
                disabled={!props.canRedo}
                align="end"
                onClick={props.onRedo}
              />
              <span className="mx-0.5 h-5 w-px shrink-0 bg-line" aria-hidden="true" />
              <IconButton
                label={props.restoreLabel}
                svg={actionIcons.restaurar}
                disabled={!props.changed}
                align="end"
                onClick={props.onRestore}
              />
            </div>
          </section>
          )}

          <div className="mt-4 flex shrink-0 gap-3 border-b-[1.5px] border-line" role="tablist" aria-label="Panel">
            <TabButton
              active={tab === 'paginas'}
              label={editing ? "Editor" : "Páginas"}
              svg={editing ? toolIcons.editar : toolIcons.ordenar}
              onClick={() => setTab('paginas')}
            />
            <TabButton
              active={tab === 'historial'}
              label="Historial"
              svg={actionIcons.historial}
              badge={changes > 0 ? String(changes) : undefined}
              onClick={() => setTab('historial')}
            />
            <TabButton active={tab === 'atajos'} label="Atajos" svg={atajosIcon} onClick={() => setTab('atajos')} />
          </div>

          {editing && <div className={tab === 'paginas' ? 'mt-3 min-h-0 flex-1 overflow-y-auto pr-1' : 'hidden'} role="tabpanel">{props.editDesk}</div>}

          {!editing && tab === 'paginas' ? (
            <div className="mt-3 flex min-h-0 flex-1 flex-col" role="tabpanel">
              <div className="mb-2.5 flex shrink-0 items-center justify-between gap-3">
                <h3 className="text-[11px] font-semibold tracking-[0.12em] text-gold uppercase">
                  Nuevo orden{props.pageCount > 0 ? ` (${props.pageCount} págs.)` : ''}
                </h3>
                {props.changed ? (
                  <span className="rounded-md bg-[#e6f4ea] px-1.5 py-0.5 text-[10px] font-bold text-[#137333]">
                    Modificado
                  </span>
                ) : null}
              </div>
              {props.pages.length === 0 ? (
                <p className="text-sm text-muted">El orden se muestra al abrir un PDF.</p>
              ) : (
                <ol
                  className="grid min-h-0 flex-1 content-start grid-cols-7 gap-[5px] overflow-y-auto rounded-xl border border-line bg-raise px-2 py-2.5"
                  aria-label="Nuevo orden del archivo"
                >
                  {props.pages.map((page) => (
                    <li
                      key={page.id}
                      className={`grid h-8 place-items-center rounded-[7px] border text-[11px] font-medium ${
                        selected.has(page.id)
                          ? 'border-stamp bg-stamp font-bold text-white shadow-[0_2px_6px_rgba(194,81,39,0.3)]'
                          : 'border-line bg-raise text-ink'
                      }`}
                    >
                      {page.sourceIndex + 1}
                    </li>
                  ))}
                </ol>
              )}
              <p className="mt-2.5 shrink-0 text-center text-[11px] text-quiet">
                Lectura: de izquierda a derecha y arriba hacia abajo
              </p>
            </div>
          ) : null}

          {tab === 'historial' ? (
            <div className="mt-3 flex min-h-0 flex-1 flex-col" role="tabpanel">
              {props.steps.length === 0 ? (
                <p className="text-sm text-muted">El historial aparece al abrir un PDF.</p>
              ) : (
                <ol
                  className="flex min-h-0 flex-1 flex-col content-start gap-1.5 overflow-y-auto rounded-xl border-[1.5px] border-line bg-raise p-2"
                  aria-label="Historial del archivo"
                >
                  {props.steps.map((step, stepIndex) => {
                    const here = stepIndex === props.index
                    const later = stepIndex > props.index
                    return (
                      <li key={`${stepIndex}-${step.label}`}>
                        <button
                          type="button"
                          ref={here ? currentStep : undefined}
                          aria-current={here ? 'step' : undefined}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-[12.5px] ${
                            here
                              ? 'border-stamp bg-raise font-semibold text-stamp shadow-[0_2px_8px_rgba(194,81,39,0.1)]'
                              : later
                                ? 'border-transparent text-muted hover:bg-well'
                                : 'border-transparent text-ink hover:bg-well hover:text-ink'
                          }`}
                          disabled={props.historyLocked}
                          onClick={() => props.onGoto(stepIndex)}
                        >
                          <span className="flex min-w-0 items-center">
                            {here ? (
                              <span className="mr-1.5 text-[9px]" aria-hidden="true">
                                ▶
                              </span>
                            ) : null}
                            {stepIndex === 0 && step.at == null ? (
                              <Icon svg={originalIcon} className="mr-2 h-3.5 w-3.5 text-quiet" />
                            ) : null}
                            <span className="truncate">{step.label}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-quiet">{stepClock(step)}</span>
                        </button>
                      </li>
                    )
                  })}
                </ol>
              )}
              <div className="mt-2.5 flex shrink-0 items-center justify-between px-1 text-[11px] text-muted">
                <span>{props.historyLocked ? 'Finaliza la operación actual para navegar.' : 'Haz clic en un paso para viajar en el tiempo'}</span>
                <button type="button" className="font-medium text-stamp underline" onClick={() => setTab('paginas')}>
                  {editing ? 'Ver editor' : 'Ver orden'}
                </button>
              </div>
            </div>
          ) : null}

          {tab === 'atajos' ? (editing ? <EditorShortcuts /> : (
            <div className="mt-3 min-h-0 flex-1 space-y-3.5 overflow-y-auto pr-1 text-xs text-ink" role="tabpanel">
              <p className="rounded-[10px] border border-note-line bg-note-bg px-3 py-2.5 text-[11px] leading-snug text-note">
                {props.pageCount > 1 ? `${props.pageCount} páginas. ` : ''}
                Arrastra en el vacío para marcar un grupo, o arrastra una página para moverla.
              </p>
              <div>
                <p className="mb-1.5 text-[10px] font-bold tracking-[0.1em] text-quiet uppercase">Selección de páginas</p>
                <Shortcut keys={['Clic']} text="Seleccionar una página" />
                <Shortcut keys={['Ctrl', 'Clic']} text="Sumar o quitar selección" />
                <Shortcut keys={['Mayús', 'Clic']} text="Marcar un tramo continuo" />
                <Shortcut text="Selección múltiple en recuadro" note="En el centro" />
                <Shortcut text="Deseleccionar todo" note="Clic en el centro" />
              </div>
              <div>
                <p className="mb-1.5 text-[10px] font-bold tracking-[0.1em] text-quiet uppercase">Vista</p>
                <Shortcut keys={['Ctrl', 'Rueda']} text="Tamaño de las hojas, en el centro" />
              </div>
              <div>
                <p className="mb-1.5 text-[10px] font-bold tracking-[0.1em] text-quiet uppercase">Acciones y edición</p>
                <Shortcut keys={['Ctrl', 'Z']} text="Deshacer última acción" />
                <Shortcut keys={['Ctrl', 'Mayús', 'Z']} text="Rehacer acción" />
                <Shortcut text="Restaurar al estado inicial" note="Botón Restaurar" />
              </div>
              <p className="rounded-[10px] border border-note-line bg-note-bg px-3 py-2.5 text-[11px] leading-snug text-note">
                Realiza los movimientos con las acciones o arrastrando las miniaturas. Cuando el orden sea el deseado,
                presiona Preparar PDF y luego Descargar.
              </p>
            </div>
          )) : null}
        </div>
      ) : (
        <section className="mt-8">
          <h2 className="font-display text-2xl">{current.label}</h2>
          <p className="mt-2 text-sm text-muted">Esta función todavía no está disponible.</p>
        </section>
      )}
    </aside>
  )
}

function EditorShortcuts() {
  return (
    <div className="mt-3 min-h-0 flex-1 space-y-3.5 overflow-y-auto pr-1 text-xs text-ink" role="tabpanel">
      <div>
        <p className="mb-1.5 text-[10px] font-bold tracking-[0.1em] text-quiet uppercase">Selección y texto</p>
        <Shortcut keys={['Clic']} text="Seleccionar objeto" />
        <Shortcut keys={['Ctrl', 'Clic']} text="Sumar o quitar un objeto" />
        <Shortcut text="Seleccionar por recuadro" note="Arrastrar en el vacío" />
        <Shortcut keys={['Ctrl', 'Arrastrar']} text="Sumar objetos por recuadro" />
        <Shortcut keys={['Doble clic']} text="Editar texto o párrafo según el modo de la barra" />
        <Shortcut text="Editar párrafo" note="Selecciona un texto o varios con lasso/Ctrl + clic; usa el botón superior" />
        <Shortcut keys={['Ctrl','Enter']} text="Aplicar párrafo" />
        <Shortcut text="Ajustar márgenes" note="Arrastra las marcas de las reglas en centímetros" />
        <Shortcut text="Redimensionar párrafo" note="Modo Párrafo: selecciona el bloque y arrastra los tiradores laterales. No escala las letras." />
        <Shortcut keys={['Enter']} text="Confirmar texto" />
        <Shortcut keys={['Esc']} text="Cancelar edición o arrastre" />
        <Shortcut text="Deseleccionar todo" note="Clic en el vacío" />
      </div>
      <div>
        <p className="mb-1.5 text-[10px] font-bold tracking-[0.1em] text-quiet uppercase">Manipulación de objetos</p>
        <Shortcut keys={['Supr / DEL']} text="Eliminar la selección" />
        <Shortcut keys={['Arrastrar']} text="Mover la selección libremente" />
        <Shortcut keys={['Mayús', 'Arrastrar']} text="Mover en un solo eje" />
        <Shortcut keys={['Alt', 'Arrastrar']} text="Duplicar la selección" />
        <Shortcut keys={['Mayús', 'Alt', 'Arrastrar']} text="Duplicar en un solo eje" />
        <p className="mt-2 text-[11px] leading-snug text-muted">Suelta Mayús para recuperar el movimiento libre. Una vez iniciada la copia, soltar Alt no cancela la duplicación.</p>
      </div>
      <div>
        <p className="mb-1.5 text-[10px] font-bold tracking-[0.1em] text-quiet uppercase">Vista</p>
        <Shortcut text="Aumentar o reducir zoom" note="Botones + / −" />
        <Shortcut text="Restablecer zoom" note="Clic en porcentaje" />
        <Shortcut text="Cambiar de página" note="Flechas superiores" />
      </div>
      <div>
        <p className="mb-1.5 text-[10px] font-bold tracking-[0.1em] text-quiet uppercase">Historial</p>
        <Shortcut keys={['Ctrl', 'Z']} text="Deshacer última acción" />
        <Shortcut keys={['Ctrl', 'Mayús', 'Z']} text="Rehacer acción" />
      </div>
    </div>
  )
}

function ExtractPanel({
  pages,
  selectedIds,
  pageCount,
}: {
  pages: PageItem[]
  selectedIds: string[]
  pageCount: number
}) {
  const selected = new Set(selectedIds)
  const marked = pages.filter((page) => selected.has(page.id)).length
  const [tab, setTab] = useState<PanelTab>('paginas')

  return (
    <div className="mt-4 flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 gap-3 border-b-[1.5px] border-line" role="tablist" aria-label="Panel">
        <TabButton active={tab === 'paginas'} label="Páginas" svg={toolIcons.extraer} onClick={() => setTab('paginas')} />
        <TabButton active={tab === 'atajos'} label="Atajos" svg={atajosIcon} onClick={() => setTab('atajos')} />
      </div>

      {tab === 'paginas' ? (
        <div className="mt-3 flex min-h-0 flex-1 flex-col" role="tabpanel">
          <h3 className="mb-2.5 shrink-0 text-[11px] font-semibold tracking-[0.12em] text-gold uppercase">
            Selección{marked > 0 ? ` (${marked})` : ''}
          </h3>
          {pages.length === 0 ? (
            <p className="text-sm text-muted">Las páginas se muestran al abrir un PDF.</p>
          ) : (
            <ol
              className="grid min-h-0 flex-1 content-start grid-cols-7 gap-[5px] overflow-y-auto rounded-xl border border-line bg-raise px-2 py-2.5"
              aria-label="Páginas marcadas para extraer"
            >
              {pages.map((page) => (
                <li
                  key={page.id}
                  className={`grid h-8 place-items-center rounded-[7px] border text-[11px] font-medium ${
                    selected.has(page.id)
                      ? 'border-stamp bg-stamp font-bold text-white shadow-[0_2px_6px_rgba(194,81,39,0.3)]'
                      : 'border-line bg-raise text-ink'
                  }`}
                >
                  {page.sourceIndex + 1}
                </li>
              ))}
            </ol>
          )}
          <p className="mt-2.5 shrink-0 text-center text-[11px] text-quiet">
            {marked === 0
              ? 'Marca en el centro. El archivo original no cambia.'
              : 'Se exportan en este orden. El archivo original no cambia.'}
          </p>
        </div>
      ) : (
        <div className="mt-3 min-h-0 flex-1 space-y-3.5 overflow-y-auto pr-1 text-xs text-ink" role="tabpanel">
          <p className="rounded-[10px] border border-note-line bg-note-bg px-3 py-2.5 text-[11px] leading-snug text-note">
            {pageCount > 1 ? `${pageCount} páginas. ` : ''}
            Arrastra en el vacío para marcar un grupo. Las hojas no se mueven.
          </p>
          <div>
            <p className="mb-1.5 text-[10px] font-bold tracking-[0.1em] text-quiet uppercase">Selección de páginas</p>
            <Shortcut keys={['Clic']} text="Seleccionar una página" />
            <Shortcut keys={['Ctrl', 'Clic']} text="Sumar o quitar selección" />
            <Shortcut keys={['Mayús', 'Clic']} text="Marcar un tramo continuo" />
            <Shortcut text="Selección múltiple en recuadro" note="En el centro" />
            <Shortcut text="Deseleccionar todo" note="Clic en el centro" />
          </div>
          <div>
            <p className="mb-1.5 text-[10px] font-bold tracking-[0.1em] text-quiet uppercase">Vista</p>
            <Shortcut keys={['Ctrl', 'Rueda']} text="Tamaño de las hojas, en el centro" />
          </div>
          <p className="rounded-[10px] border border-note-line bg-note-bg px-3 py-2.5 text-[11px] leading-snug text-note">
            Cuando la selección sea la que quieres, presiona Preparar PDF y luego Descargar.
          </p>
        </div>
      )}
    </div>
  )
}

function TabButton({
  active,
  label,
  svg,
  badge,
  onClick,
}: {
  active: boolean
  label: string
  svg: string
  badge?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      className={`relative inline-flex items-center gap-1.5 px-1 py-2 text-[13px] whitespace-nowrap ${
        active ? 'font-semibold text-stamp' : 'font-medium text-muted hover:text-ink'
      }`}
      onClick={onClick}
    >
      <Icon svg={svg} className="h-[17px] w-[17px]" />
      <span>{label}</span>
      {badge ? (
        <span
          className={`rounded-lg px-1.5 py-px text-[10px] font-bold ${
            active ? 'bg-stamp/15 text-stamp' : 'bg-well text-quiet'
          }`}
        >
          {badge}
        </span>
      ) : null}
      {active ? <span className="absolute inset-x-0 -bottom-[1.5px] h-0.5 rounded-t-sm bg-stamp" /> : null}
    </button>
  )
}

function Shortcut({ text, keys, note }: { text: string; keys?: string[]; note?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-dashed border-line py-1.5 last:border-b-0">
      <span className="text-ink">{text}</span>
      {keys ? (
        <span className="flex shrink-0 items-center gap-1">
          {keys.map((key, index) => (
            <span key={key} className="flex items-center gap-1">
              {index > 0 ? <span className="text-[10px] text-muted">+</span> : null}
              <kbd className="rounded border border-line bg-raise px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
                {key}
              </kbd>
            </span>
          ))}
        </span>
      ) : (
        <span className="text-[11px] text-muted">{note}</span>
      )}
    </div>
  )
}

function IconButton({
  label,
  svg,
  disabled,
  onClick,
  align = 'center',
  tone = 'default',
  tip = 'above',
  preserveFocus = false,
}: {
  label: string
  svg: string
  disabled: boolean
  onClick: () => void
  align?: 'center' | 'end'
  tone?: 'default' | 'stamp' | 'ready'
  tip?: 'above' | 'below'
  preserveFocus?: boolean
}) {
  const place =
    align === 'end'
      ? 'right-0 translate-x-0'
      : 'left-1/2 -translate-x-1/2'
  const arrow = align === 'end' ? 'right-3' : 'left-1/2 -translate-x-1/2'
  const tipClass =
    tip === 'below'
      ? `top-[calc(100%+7px)] -translate-y-1 group-hover:translate-y-0 group-focus-within:translate-y-0`
      : `bottom-[calc(100%+7px)] translate-y-1 group-hover:translate-y-0 group-focus-within:translate-y-0`
  const arrowClass =
    tip === 'below' ? `bottom-full border-b-ink ${arrow}` : `top-full border-t-ink ${arrow}`
  const toneClass =
    tone === 'stamp'
      ? 'border-stamp bg-stamp text-white shadow-[0_2px_6px_rgba(194,81,39,0.28)] hover:border-stamp hover:bg-stamp-dark hover:text-white'
      : tone === 'ready'
        ? 'border-[#34a853] text-[#137333] hover:border-[#34a853] hover:bg-[#e6f4ea] hover:text-[#137333]'
        : 'text-ink hover:border-line hover:bg-raise hover:text-ink hover:shadow-sm'
  return (
    <span className="group relative">
      <button
        type="button"
        aria-label={label}
        aria-disabled={disabled || undefined}
        className={`grid h-[34px] w-[34px] place-items-center rounded-lg border border-transparent transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stamp ${toneClass} ${
          disabled ? 'opacity-40' : ''
        }`}
        onMouseDown={event=>{if(preserveFocus)event.preventDefault()}}
        onClick={() => {
          if (!disabled) onClick()
        }}
      >
        <Icon svg={svg} className="h-[17px] w-[17px]" />
      </button>
      <span
        role="tooltip"
        className={`pointer-events-none absolute ${tipClass} ${place} z-20 rounded-md bg-[#1f1d1a] px-2 py-1 text-[11px] font-medium whitespace-nowrap text-white opacity-0 shadow-[0_3px_10px_rgba(0,0,0,0.2)] transition group-hover:opacity-100 group-focus-within:opacity-100`}
      >
        {label}
        <span className={`absolute border-[5px] border-transparent ${arrowClass}`} />
      </span>
    </span>
  )
}

function stepClock(step: HistoryStep) {
  if (step.at == null) return 'Inicio'
  return new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' }).format(step.at)
}

function fileTitle(name: string) {
  return name.replace(/\.pdf$/i, '')
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) {
    return `${new Intl.NumberFormat('es', { maximumFractionDigits: 0 }).format(bytes / 1024)} KB`
  }
  return `${new Intl.NumberFormat('es', { maximumFractionDigits: 1 }).format(bytes / 1024 / 1024)} MB`
}
