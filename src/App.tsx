import { useEffect, useReducer, useRef, useState, type PointerEvent } from 'react'
import { ConfirmDialog, type Confirmation, type RequestConfirmation } from './components/ConfirmDialog'
import { ConversionDesk, ConversionStage, type ConversionMode, type ConversionBundle, type ConversionProgress } from './components/ConversionStage'
import { exportPages, imagesToPdf, imageAccept, imageFormat, type ImageSource, type ConvertedFile } from './pdf/convert'
import { defaultExport, defaultImport, validDpi, MAX_OUTPUT } from './pdf/conversion-layout'
import { CompressionDesk, CompressionStage, defaultCompression, type CompressionBundle } from './components/CompressionStage'
import { validateCompressionSource, type CompressionResult } from './pdf/compression'
import { compressRaster } from './pdf/compression-raster'
import { EditStage, EditDesk } from './components/EditStage'
import { useEditInspection } from './hooks/useEditInspection'
import { DetailsPanel } from './components/DetailsPanel'
import { NumberDesk, NumberStage, type NumberMode, type NumberStep } from './components/NumberStage'
import { FileDeck } from './components/FileDeck'
import { PageGrid } from './components/PageGrid'
import { ReleaseNotesView } from './components/ReleaseNotes'
import { Sidebar, toolById, type ToolId } from './components/Sidebar'
import { mergeTone } from './components/MergePanel'
import { SplitStage } from './components/SplitStage'
import { docReducer, docSignature, initialDoc, type DocFile, type DocPage } from './document'
import { selectedInOrder } from './extract'
import { useMergeThumbs } from './hooks/useMergeThumbs'
import { PreparedPreview } from './components/PreparedPreview'
import { idsInside, marqueeSelection, type Rect } from './marquee'
import { describeMerge, filesInOrder, groupedPages, intactFileOrder, pagesInFileOrder, sameMergePages } from './merge'
import { NUMBER_FACE, NUMBER_SIZE, planNumbers, spotFor, NUMBER_SPOTS, type NumberBind, type NumberFace, type NumberZone } from './numbering'
import { stampNumbers } from './pdf/number'
import { moveGroup, placeGroup, stayingBeforeFirst } from './order'
import { mergePdfs } from './pdf/merge'
import { materializeRevisions } from './pdf/page-cache'
import { EncryptedPdfError, extractGroups, readPageCount } from './pdf/reorder'
import { createSamplePdf } from './pdf/sample'
import { describeSplit, splitParts, summarizeParts } from './split'
import { zipStore, zipBlob } from './zip'

export default function App() {
  const [session,setSession]=useState<{id:number;tool:ToolId}>({id:0,tool:'ordenar'})
  return <Workspace key={session.id} initialTool={session.tool} onClear={tool=>setSession(previous=>({id:previous.id+1,tool}))}/>
}

function Workspace({initialTool,onClear}:{initialTool:ToolId;onClear:(tool:ToolId)=>void}) {
  const [state, dispatch] = useReducer(docReducer, initialDoc)
  const [confirmation,setConfirmation]=useState<Confirmation|null>(null)
  const confirmationRef=useRef<{request:Confirmation;files:DocFile[];pages:DocPage[]}|null>(null)
  const pagesRef = useRef(state.pages)
  const filesRef = useRef(state.files)
  const selectedRef = useRef(state.selectedIds)
  pagesRef.current = state.pages
  filesRef.current = state.files
  selectedRef.current = state.selectedIds
  const inputRef = useRef<HTMLInputElement>(null)
  const shellRef = useRef<HTMLDivElement>(null)
  const bandRef = useRef<HTMLDivElement>(null)
  const anchorRef = useRef(state.anchorId)
  const marqueeRef = useRef<MarqueeDrag | null>(null)
  const cancelMarqueeRef = useRef<() => void>(() => {})
  const bakingRef = useRef(false)
  anchorRef.current = state.anchorId
  const grouped = groupedPages(state.files, state.pages)
  const changed = !sameMergePages(state.pages, grouped)
  const signature = docSignature(state.pages)
  const fresh = state.result?.signature === signature
  const beforeFirst = stayingBeforeFirst(state.pages, state.selectedIds)
  const stayingCount = state.pages.length - state.selectedIds.length
  const [tool, setTool] = useState<ToolId>(initialTool)
  const [notesOpen, setNotesOpen] = useState(false)
  const [conversionMode,setConversionMode]=useState<ConversionMode>('pdf-images')
  const [exportSettings,setExportSettings]=useState(defaultExport)
  const [importSettings,setImportSettings]=useState(defaultImport)
  const [conversionImages,setConversionImages]=useState<ImageSource[]>([])
  const [conversionResult,setConversionResult]=useState<ConversionBundle|null>(null)
  const [conversionProgress,setConversionProgress]=useState<ConversionProgress|null>(null)
  const conversionLock=useRef(false)
  const [compressionSettings,setCompressionSettings]=useState(defaultCompression)
  const [compressionResult,setCompressionResult]=useState<CompressionBundle|null>(null)
  const [compressionProgress,setCompressionProgress]=useState('')
  const prepareWorker=useRef<Worker|null>(null)
  useEffect(()=>()=>prepareWorker.current?.terminate(),[])
  const compressionWorker=useRef<Worker|null>(null)
  useEffect(()=>()=>compressionWorker.current?.terminate(),[])
  const [cutAfter, setCutAfter] = useState<string[]>([])
  const [splitResult, setSplitResult] = useState<SplitBundle | null>(null)
  const [extractResult, setExtractResult] = useState<ExtractBundle | null>(null)
  const [numberMode, setNumberMode] = useState<NumberMode | null>(null)
  const [numberStep, setNumberStep] = useState<NumberStep>('modo')
  const [numberFrom, setNumberFrom] = useState(1)
  const [numberStart, setNumberStart] = useState(1)
  const [numberZone, setNumberZone] = useState<NumberZone>('pie')
  const [numberAlign, setNumberAlign] = useState(0.5)
  const [numberBind, setNumberBind] = useState<NumberBind>('centro')
  const [numberSize, setNumberSize] = useState(NUMBER_SIZE)
  const [numberFace, setNumberFace] = useState<NumberFace>(NUMBER_FACE)
  const [numberExcluded, setNumberExcluded] = useState<string[]>([])
  const [numberSample, setNumberSample] = useState<string | null>(null)
  const [numberFacing, setNumberFacing] = useState(false)
  const [numberResult, setNumberResult] = useState<ExtractBundle | null>(null)
  const toolRef = useRef(tool)
  const notesRef = useRef(notesOpen)
  notesRef.current = notesOpen
  const cutRef = useRef(cutAfter)
  toolRef.current = tool
  cutRef.current = cutAfter
  const parts = splitParts(state.pages, 'cortes', cutAfter, 1)
  const splitSignature = splitKey(state.pages, cutAfter)
  const splitReady = splitResult?.signature === splitSignature && splitResult.files.length > 1
  const splitLabels = parts.map((part) =>
    part.map((page) => ({
      sourceIndex: state.files.length > 1 ? state.pages.findIndex((item) => item.id === page.id) : page.sourceIndex,
    })),
  )
  const splitStatus = splitReady
    ? 'Los archivos están listos. Revísalos y descárgalos.'
    : describeSplit('cortes', splitLabels, 1)
  const splitting = tool === 'dividir'
  const merging = tool === 'unir'
  const extracting = tool === 'extraer'
  const numbering = tool === 'numerar'
  const editing = tool === 'editar'
  const compressing=tool==='comprimir'
  const converting=tool==='convertir'
  const conversionIndices=state.pages.flatMap((p,i)=>exportSettings.scope==='all'||state.selectedIds.includes(p.id)?[i]:[])
  const conversionKey=conversionMode==='pdf-images'?JSON.stringify([conversionMode,signature,exportSettings,conversionIndices]):JSON.stringify([conversionMode,conversionImages.map(i=>i.id),importSettings])
  const converted=conversionResult?.key===conversionKey?conversionResult:null
  const conversionReady=conversionMode==='pdf-images'?conversionIndices.length>0&&validDpi(exportSettings.dpi):conversionImages.length>0&&validDpi(importSettings.dpi)&&Number.isFinite(importSettings.margin)&&importSettings.margin>=0&&importSettings.margin<=100&&(importSettings.paper!=='custom'||[importSettings.width,importSettings.height].every(n=>Number.isFinite(n)&&n>=10&&n<=5080))
  const compressionKey=signature+'#'+JSON.stringify(compressionSettings)
  const compressed=compressionResult?.signature===compressionKey?compressionResult:null
  const thumbSources = editing || compressing || converting || notesOpen ? [] : [...state.files,...state.pages.flatMap(page=>page.revision?[{id:page.revision.id,bytes:page.revision.bytes}]:[])]
  const docThumbs = useMergeThumbs(thumbSources)
  const inspection = useEditInspection(state.files, state.pages, editing && !notesOpen, commitObjectEdit)
  const editBusy = inspection.drafting || inspection.mutating || inspection.refreshing || conversionLock.current || state.phase !== 'idle'
  const editBusyRef = useRef(false)
  editBusyRef.current = editBusy
  const requestConfirmation:RequestConfirmation=request=>{
    if(confirmationRef.current||editBusyRef.current)return
    confirmationRef.current={request,files:filesRef.current,pages:pagesRef.current}
    setConfirmation(request)
  }
  function decideConfirmation(confirmed:boolean){
    const pending=confirmationRef.current
    if(!pending)return
    confirmationRef.current=null
    setConfirmation(null)
    if(!confirmed||editBusyRef.current)return
    if(pending.files!==filesRef.current||pending.pages!==pagesRef.current){dispatch({type:'fail',message:'El documento cambió. Vuelve a solicitar la acción.'});return}
    pending.request.onConfirm()
  }
  const numberFromPage = Math.min(Math.max(1, numberFrom), Math.max(state.pages.length, 1))
  const numberAlignNow = numberAlign
  const numberSizeNow = numberMode === 'automatico' ? NUMBER_SIZE : numberSize
  const numberFaceNow = numberMode === 'automatico' ? NUMBER_FACE : numberFace
  const numberHidden = numberMode === 'asistido' ? numberExcluded : []
  const numberSignature = numberKey(
    state.pages,
    numberMode,
    numberFromPage,
    numberStart,
    numberZone,
    numberAlignNow,
    numberBind,
    numberSizeNow,
    numberFaceNow,
    numberHidden,
  )
  const numberReady = numberMode != null && state.pages.length > 0 && numberResult?.signature === numberSignature
  const extractPages = selectedInOrder(state.pages, state.selectedIds)
  const extractSignature = docSignature(extractPages)
  const extractReady = extractSignature !== '' && extractResult?.signature === extractSignature
  const manyFiles = state.files.length > 1
  const thumbList = state.pages.map((page) => docThumbs.urls[page.revision?.id ?? page.fileId]?.[page.revision ? 0 : page.sourceIndex] ?? '')
  const numberBoxes = state.pages.map(
    (page) => docThumbs.boxes[page.revision?.id ?? page.fileId]?.[page.revision ? 0 : page.sourceIndex] ?? { width: 0, height: 0 },
  )
  const fileIndex = new Map(state.files.map((file, index) => [file.id, index]))
  const fileNameOf = new Map(state.files.map((file) => [file.id, fileTitle(file.name)]))
  const selectedFileIndex = state.files.findIndex((file) => file.id === state.selectedIds[0])
  const orderStatus = manyFiles
    ? state.status && state.status !== 'Orden original'
      ? state.status
      : 'Estas son las hojas de los archivos, en el orden en que los dejaste. Si mezclas hojas de archivos distintos, pasa a ser un solo PDF.'
    : state.status
  const joinStatus =
    state.phase === 'loading'
      ? 'Abriendo…'
      : fresh && manyFiles
        ? 'El PDF está listo. Revísalo y descárgalo.'
        : describeMerge(state.files.length, state.pages.length)
  const { mainRef, cardWidth } = useSheetScale(!notesOpen && !editing)
  const canUndo = state.index > 0
  const canRedo = state.index < state.steps.length - 1
  const canMoveEarlier = merging ? selectedFileIndex > 0 : state.selectedIds.length > 0 && beforeFirst > 0
  const canMoveLater = merging
    ? selectedFileIndex >= 0 && selectedFileIndex < state.files.length - 1
    : state.selectedIds.length > 0 && beforeFirst < stayingCount

  useEffect(() => {
    function prevent(event: DragEvent) {
      event.preventDefault()
    }
    window.addEventListener('dragover', prevent)
    window.addEventListener('drop', prevent)
    return () => {
      window.removeEventListener('dragover', prevent)
      window.removeEventListener('drop', prevent)
    }
  }, [])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return
      if(editBusyRef.current||confirmationRef.current)return
      if (toolRef.current === 'editar' && !notesRef.current && event.key === 'Escape') return
      if (event.key === 'Escape') {
        if (notesRef.current) {
          setNotesOpen(false)
          return
        }
        if (marqueeRef.current) {
          cancelMarqueeRef.current()
          return
        }
        if (toolRef.current === 'dividir' && cutRef.current.length > 0) {
          publishCuts([])
          return
        }
        dispatch({ type: 'clear-selection' })
        return
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'z') return
      event.preventDefault()
      dispatch({ type: event.shiftKey ? 'redo' : 'undo' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  async function loadBytes(name: string, bytes: Uint8Array) {
    dispatch({ type: 'start', phase: 'loading' })
    try {
      const count = await readPageCount(bytes)
      if (count < 1) {
        dispatch({ type: 'fail', message: 'Este PDF no tiene páginas.' })
        return
      }
      const file = makeFile(name, bytes, count)
      dispatch({
        type: 'load',
        files: [file.file],
        pages: file.pages,
        status: count === 1 ? 'Este PDF tiene una sola página. No hay otra posición a la que moverla.' : '',
      })
      cutRef.current = []
      setCutAfter([])
      setSplitResult(null)
      setExtractResult(null)
      setCompressionResult(null)
      setConversionResult(null)
      resetNumbering()
    } catch (error) {
      console.error(error)
      const message =
        error instanceof EncryptedPdfError
          ? error.message
          : 'No pude leer este PDF. Puede estar dañado.'
      dispatch({ type: 'fail', message })
    }
  }

  async function onFiles(files: File[]) {
    if (editBusyRef.current||conversionLock.current||confirmationRef.current) return
    if(toolRef.current==='convertir'&&conversionMode==='images-pdf'){
      if(!files.length)return
      if(files.some(file=>!imageFormat(file)||file.size===0||file.size>MAX_OUTPUT)){dispatch({type:'fail',message:'Importa únicamente PNG, JPEG, TIFF o WebP válidos de hasta 512 MiB.'});return}
      if(conversionImages.reduce((n,i)=>n+i.file.size,0)+files.reduce((n,file)=>n+file.size,0)>MAX_OUTPUT){dispatch({type:'fail',message:'La selección supera 512 MiB. Crea varios PDF.'});return}
      setConversionImages(previous=>[...previous,...files.map(file=>({id:crypto.randomUUID(),file}))])
      setConversionResult(null)
      dispatch({type:'idle'})
      return
    }
    const pdfs = files.filter(isPdf)
    if (pdfs.length === 0) {
      dispatch({ type: 'fail', message: 'Suelta un archivo PDF.' })
      return
    }
    if (toolRef.current === 'unir') {
      const packed = await Promise.all(pdfs.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })))
      await addDocuments(packed)
      return
    }
    const file = pdfs[0]
    if (!file) return
    await loadBytes(file.name, new Uint8Array(await file.arrayBuffer()))
  }

  function applyOrder(next: DocPage[], selectedIds: string[]) {
    if(editBusyRef.current)return
    if (bakingRef.current || sameMergePages(pagesRef.current, next)) return
    const order = intactFileOrder(next)
    if (!order) {
      void bakeMixed(next, selectedIds)
      return
    }
    const moved = next.filter((page) => selectedIds.includes(page.id))
    const place = next.findIndex((page) => page.id === moved[0]?.id) + 1
    dispatch({
      type: 'commit',
      files: filesInOrder(filesRef.current, order),
      pages: next,
      selectedIds,
      label: describeMove(moved, place, filesRef.current),
    })
  }

  function moveSelection(insertAt: number) {
    const ids = selectedRef.current
    if (ids.length === 0) return
    applyOrder(placeGroup(pagesRef.current, ids, insertAt), ids)
  }

  function moveDragged(activeId: string, overId: string) {
    const ids = selectedRef.current
    const moving = ids.includes(activeId) ? ids : [activeId]
    applyOrder(moveGroup(pagesRef.current, ids, activeId, overId), moving)
  }

  const canDeleteObjects=inspection.ready&&!!inspection.preview&&!inspection.preview.protected&&!inspection.preview.imageOnly&&inspection.selectedIndices.length>0&&inspection.selectedIndices.every(index=>inspection.preview!.objects.some(o=>o.index===index&&[1,2,3].includes(o.type)))

  function deleteSelectedObjects(){
    if(!editing||notesOpen||editBusyRef.current||confirmationRef.current||!canDeleteObjects)return
    const indices=[...inspection.selectedIndices]
    void inspection.apply({kind:'deleteSelection',indices},indices.length===1?'Eliminar objeto':'Eliminar '+indices.length+' objetos')
  }

  function commitObjectEdit(source: DocFile, page: DocPage, bytes: Uint8Array, label: string, isolated: boolean, paragraphs:DocPage['paragraphs']) {
    if (!filesRef.current.includes(source) || !pagesRef.current.includes(page)) throw new Error('La fuente de trabajo ya no está disponible.')
    if (isolated) {
      const revision = {id:crypto.randomUUID(),bytes:new Uint8Array(bytes)}
      const pages = pagesRef.current.map(item=>item===page?{...item,revision,paragraphs}:item)
      dispatch({type:'commit',files:filesRef.current,pages,label,selectedIds:[]})
      return
    }
    const id = crypto.randomUUID()
    const replacement: DocFile = {id, name: source.name, bytes: new Uint8Array(bytes)}
    const files = filesRef.current.map(file => file === source ? replacement : file)
    const pages = pagesRef.current.map(item => item.fileId === source.id ? {...item,fileId:id,...(item===page?{paragraphs}:{})} : item)
    dispatch({type:'commit',files,pages,label,selectedIds:[]})
  }

  function changeConversionMode(mode:ConversionMode){
    if(editBusyRef.current)return
    setConversionMode(mode);setConversionResult(null);dispatch({type:'clear-selection'});dispatch({type:'idle'})
  }
  async function prepareConversion(){
    if(editBusyRef.current||conversionLock.current||state.phase!=='idle'||!conversionReady)return
    conversionLock.current=true;editBusyRef.current=true
    const files=filesRef.current,pages=pagesRef.current,key=conversionKey
    setConversionResult(null)
    setConversionProgress({done:0,total:conversionMode==='pdf-images'?conversionIndices.length:conversionImages.length,label:'Preparando…'})
    dispatch({type:'start',phase:'building'})
    try{
      const progress=(done:number,total:number,label:string)=>setConversionProgress({done,total,label})
      const output=conversionMode==='pdf-images'
        ?await exportPages(files,pages,conversionIndices,exportSettings,fileTitle(files[0]?.name??'documento'),progress)
        :[await imagesToPdf(conversionImages,importSettings,progress)]
      if(filesRef.current!==files||pagesRef.current!==pages)throw new Error('El documento cambió durante la conversión.')
      setConversionResult({key,mode:conversionMode,files:output})
      dispatch({type:'idle'})
    }catch(e){dispatch({type:'fail',message:e instanceof Error?e.message:String(e)})}
    finally{conversionLock.current=false;editBusyRef.current=false;setConversionProgress(null)}
  }
  function downloadConverted(file:ConvertedFile){
    if(editBusyRef.current)return
    saveBytes(file.bytes,file.name,file.mime)
  }
  function downloadConversion(){
    if(!converted||editBusyRef.current)return
    if(converted.files.length===1){downloadConverted(converted.files[0]);return}
    try{saveBlob(zipBlob(converted.files),fileTitle(state.files[0]?.name??'documento')+'-imagenes.zip')}
    catch(e){dispatch({type:'fail',message:e instanceof Error?e.message:String(e)})}
  }
  function applyConversion(confirmed=false){
    if(editBusyRef.current||converted?.mode!=='images-pdf'||!converted.files[0])return
    if(state.files.length&&!confirmed){
      requestConfirmation({title:'Usar el PDF generado',message:'El PDF creado desde imágenes sustituirá el documento de trabajo actual.',detail:'Puedes recuperar el documento anterior con Deshacer. Los originales permanecen intactos.',confirmLabel:'Aplicar PDF',onConfirm:()=>applyConversion(true)})
      return
    }
    const output=converted.files[0]
    const created=makeFile(output.name,output.bytes,conversionImages.length)
    if(state.files.length)dispatch({type:'commit',files:[created.file],pages:created.pages,label:'Convertir imágenes a PDF',selectedIds:[]})
    else dispatch({type:'load',files:[created.file],pages:created.pages,status:'PDF creado desde imágenes.'})
    setConversionResult(null);setConversionMode('pdf-images')
  }

  async function prepareCompression(confirmed=false){
    if(editBusyRef.current||state.phase!=='idle'||!state.pages.length||compressionWorker.current)return
    if(compressionSettings.mode==='raster'&&!confirmed){
      requestConfirmation({title:'Rasterizar páginas',message:'Se convertirán las '+state.pages.length+' páginas en imágenes RGB a '+compressionSettings.dpi+' DPI y calidad JPEG del '+Math.round(compressionSettings.quality*100)+'%.',detail:'La copia perderá texto seleccionable, vectores y objetos editables, enlaces y formularios. El original permanecerá intacto.',confirmLabel:'Rasterizar páginas',onConfirm:()=>void prepareCompression(true)})
      return
    }
    const files=filesRef.current,pages=pagesRef.current
    editBusyRef.current=true
    setCompressionProgress('')
    setCompressionResult(null)
    dispatch({type:'start',phase:'building'})
    let worker:Worker|undefined
    try{
      for(const file of files)await validateCompressionSource(file.bytes)
      const file=files[0]
      const same=files.length===1&&file&&pages.every((p,i)=>p.fileId===file.id&&p.sourceIndex===i)&&pages.length===await readPageCount(file.bytes)
      const source=same?await materializeRevisions(file.bytes,pages):await mergePdfs(files,pages)
      let result:CompressionResult
      if(compressionSettings.mode==='raster'){
        result=await compressRaster(source,compressionSettings,(done,total)=>setCompressionProgress(done+' de '+total+' páginas'))
      }else{
        const w=new Worker(new URL('./pdf/compression.worker.ts',import.meta.url),{type:'module'})
        worker=w
        compressionWorker.current=w
        result=await new Promise<CompressionResult>((resolve,reject)=>{
          w.onmessage=(e:MessageEvent<{result?:CompressionResult;error?:string}>)=>e.data.result?resolve(e.data.result):reject(new Error(e.data.error??'No se pudo comprimir el PDF.'))
          w.onerror=e=>reject(new Error(e.message||'El motor de compresión no pudo iniciarse.'))
          w.onmessageerror=()=>reject(new Error('Respuesta de compresión inválida.'))
          w.postMessage({bytes:source,settings:compressionSettings})
        })
      }
      if(filesRef.current!==files||pagesRef.current!==pages)throw new Error('El documento cambió durante la compresión.')
      setCompressionResult({...result,source,signature:compressionKey})
      dispatch({type:'idle'})
    }catch(e){dispatch({type:'fail',message:e instanceof Error?e.message:String(e)})}
    finally{worker?.terminate();compressionWorker.current=null;editBusyRef.current=false;setCompressionProgress('')}
  }

  function downloadCompression(){
    if(!compressed||editBusyRef.current)return
    saveBytes(compressed.bytes,fileTitle(state.files[0]?.name??'documento')+'-comprimido.pdf')
  }

  function applyCompression(confirmed=false){
    if(!compressed||compressed.after>=compressed.before||editBusyRef.current)return
    if(state.files.length>1&&!confirmed){
      requestConfirmation({title:'Aplicar copia comprimida',message:'Los archivos del espacio de trabajo se unirán en un solo PDF comprimido.',detail:'Puedes deshacer esta operación. Los archivos originales permanecen intactos.',confirmLabel:'Aplicar copia',onConfirm:()=>applyCompression(true)})
      return
    }
    const id=crypto.randomUUID()
    const file:DocFile={id,name:state.files[0]?.name??'documento.pdf',bytes:new Uint8Array(compressed.bytes)}
    const pages=state.pages.map((page,index)=>({id:page.id,fileId:id,sourceIndex:index}))
    dispatch({type:'commit',files:[file],pages,label:'Comprimir PDF · '+((1-compressed.after/compressed.before)*100).toFixed(1)+'% de ahorro',selectedIds:[]})
    setCompressionResult(null)
  }

  async function prepare() {
    if(editBusyRef.current||prepareWorker.current||!filesRef.current.length||!pagesRef.current.length)return
    const pages=pagesRef.current,files=filesRef.current,signatureNow=docSignature(pages)
    editBusyRef.current=true
    dispatch({type:'start',phase:'building'})
    let worker:Worker|undefined
    try{
      const w=new Worker(new URL('./pdf/prepare.worker.ts',import.meta.url),{type:'module'})
      worker=w;prepareWorker.current=w
      const bytes=await new Promise<Uint8Array>((resolve,reject)=>{
        w.onmessage=(event:MessageEvent<{bytes?:Uint8Array;error?:string}>)=>event.data.bytes?resolve(event.data.bytes):reject(new Error(event.data.error??'No se pudo preparar la copia.'))
        w.onerror=event=>reject(new Error(event.message||'No se pudo iniciar el motor de preparación.'))
        w.onmessageerror=()=>reject(new Error('Respuesta inválida del motor de preparación.'))
        // Structured clone only: never transfer the original workspace buffers.
        w.postMessage({files,pages})
      })
      if(filesRef.current!==files||pagesRef.current!==pages)throw new Error('El documento cambió durante la preparación. La copia se descartó.')
      dispatch({type:'result',signature:signatureNow,bytes,status:'El PDF está listo. Revísalo y descárgalo.'})
    }catch(error){
      console.error(error)
      dispatch({type:'fail',message:error instanceof Error?error.message:'No pude armar el PDF.'})
    }finally{
      worker?.terminate();prepareWorker.current=null;editBusyRef.current=false
    }
  }

  function download() {
    if (!state.result || !fresh || state.files.length === 0) return
    const base = fileTitle(state.files[0]?.name ?? 'documento')
    saveBytes(state.result.bytes, editing ? `${base}-editado.pdf` : state.files.length > 1 ? `${base}-unido.pdf` : pdfName(state.files[0]?.name ?? 'documento'))
  }

  function publishSelection(ids: string[], anchorId: string | null) {
    if(editBusyRef.current)return
    const current = selectedRef.current
    const sameIds = current.length === ids.length && current.every((id, index) => id === ids[index])
    if (sameIds && anchorRef.current === anchorId) return
    selectedRef.current = ids
    anchorRef.current = anchorId
    dispatch({ type: 'set-selection', ids, anchorId })
  }

  function publishCuts(ids: string[]) {
    if(editBusyRef.current)return
    const pages = pagesRef.current
    const lastId = pages.at(-1)?.id
    const allowed = new Set(pages.map((page) => page.id))
    const next: string[] = []
    const seen = new Set<string>()
    for (const id of ids) {
      if (!allowed.has(id) || id === lastId || seen.has(id)) continue
      seen.add(id)
      next.push(id)
    }
    const current = cutRef.current
    if (current.length === next.length && current.every((id, index) => id === next[index])) return
    cutRef.current = next
    setCutAfter(next)
    setSplitResult(null)
  }

  function commitFiles(files: DocFile[], label: string) {
    if(editBusyRef.current)return
    if (bakingRef.current) return
    const pages = pagesInFileOrder(files, pagesRef.current)
    const sameFiles =
      files.length === filesRef.current.length && files.every((file, index) => file.id === filesRef.current[index]?.id)
    if (sameFiles && sameMergePages(pages, pagesRef.current)) return
    dispatch({ type: 'commit', files, pages, label, selectedIds: selectedRef.current })
  }

  function shiftFile(fileId: string, toward: 'before' | 'after') {
    const files = filesRef.current.slice()
    const from = files.findIndex((file) => file.id === fileId)
    const insertAt = from + (toward === 'before' ? -1 : 1)
    if (from < 0 || insertAt < 0 || insertAt >= files.length) return
    const [item] = files.splice(from, 1)
    if (!item) return
    files.splice(insertAt, 0, item)
    commitFiles(files, `Moviste ${fileTitle(item.name)}.`)
  }

  function moveSelectedFile(insertAt: number) {
    const id = selectedRef.current.find((item) => filesRef.current.some((file) => file.id === item))
    if (!id) return
    const files = filesRef.current.slice()
    const from = files.findIndex((file) => file.id === id)
    const [item] = files.splice(from, 1)
    if (!item) return
    files.splice(Math.max(0, Math.min(insertAt, files.length)), 0, item)
    commitFiles(files, `Moviste ${fileTitle(item.name)}.`)
  }

  function reorderFiles(activeId: string, overId: string) {
    const next = moveGroup(filesRef.current, [activeId], activeId, overId)
    if (next === filesRef.current) return
    const file = filesRef.current.find((item) => item.id === activeId)
    commitFiles(next, file ? `Moviste ${fileTitle(file.name)}.` : 'El orden de los archivos cambió.')
  }

  function removeFile(fileId: string) {
    if(editBusyRef.current)return
    const file = filesRef.current.find((item) => item.id === fileId)
    if (!file) return
    const files = filesRef.current.filter((item) => item.id !== fileId)
    const pages = pagesRef.current.filter((page) => page.fileId !== fileId)
    dispatch({ type: 'commit', files, pages, label: `Quitaste ${fileTitle(file.name)}.`, selectedIds: [] })
    publishCuts(cutRef.current.filter((id) => pages.some((page) => page.id === id)))
  }

  async function bakeMixed(next: DocPage[], selectedIds: string[]) {
    if (bakingRef.current) return
    bakingRef.current = true
    const sources = filesRef.current
    dispatch({ type: 'start', phase: 'building' })
    try {
      const bytes = await mergePdfs(sources, next)
      const id = crypto.randomUUID()
      const file: DocFile = { id, name: joinedName(sources), bytes }
      const pages = next.map((_, index) => ({ id: `${id}-${index}`, fileId: id, sourceIndex: index }))
      const selected = pages.filter((_, index) => selectedIds.includes(next[index]?.id ?? '')).map((page) => page.id)
      cutRef.current = []
      setCutAfter([])
      setSplitResult(null)
      setExtractResult(null)
      resetNumbering()
      dispatch({
        type: 'commit',
        files: [file],
        pages,
        selectedIds: selected,
        label: 'Mezclaste hojas de distintos archivos. Ahora es un solo PDF. Para sacar varios, usa Dividir.',
        result: { signature: docSignature(pages), bytes },
      })
    } catch (error) {
      console.error(error)
      dispatch({ type: 'fail', message: 'No pude dejar estas páginas en un solo PDF.' })
    } finally {
      bakingRef.current = false
    }
  }

  async function addDocuments(documents: { name: string; bytes: Uint8Array }[]) {
    if (documents.length === 0) {
      dispatch({ type: 'fail', message: 'Suelta un archivo PDF.' })
      return
    }
    dispatch({ type: 'start', phase: 'loading' })
    const added: { file: DocFile; pages: DocPage[] }[] = []
    const problems: string[] = []
    for (const document of documents) {
      try {
        const count = await readPageCount(document.bytes)
        if (count < 1) {
          problems.push(`${fileTitle(document.name)} no tiene páginas.`)
          continue
        }
        added.push(makeFile(document.name, document.bytes, count))
      } catch (error) {
        console.error(error)
        problems.push(
          error instanceof EncryptedPdfError
            ? `${fileTitle(document.name)} está protegido con contraseña.`
            : `No pude leer ${fileTitle(document.name)}.`,
        )
      }
    }
    if (added.length > 0) {
      const files = added.map((item) => item.file)
      const pages = added.flatMap((item) => item.pages)
      if (filesRef.current.length === 0) {
        dispatch({
          type: 'load',
          files,
          pages,
          status:
            files.length === 1 && pages.length === 1
              ? 'Este PDF tiene una sola página. No hay otra posición a la que moverla.'
              : '',
        })
      } else {
        const label =
          files.length === 1
            ? `Agregaste ${fileTitle(files[0]?.name ?? 'un PDF')}.`
            : `Agregaste ${files.length} archivos.`
        dispatch({ type: 'add', files, pages, label })
      }
    }
    if (problems.length > 0) dispatch({ type: 'fail', message: problems[0] ?? 'No pude leer un PDF.' })
  }

  function chooseTool(next: ToolId) {
    if (editBusyRef.current) return
    setNotesOpen(false)
    dispatch({ type: 'clear-selection' })
    setTool(next)
  }


  async function prepareSplit() {
    if (filesRef.current.length === 0) return
    const pages = pagesRef.current
    const files = filesRef.current
    const partList = splitParts(pages, 'cortes', cutAfter, 1)
    if (partList.length < 2) return
    const signature = splitKey(pages, cutAfter)
    const title = fileTitle(files[0]?.name ?? 'documento')
    dispatch({ type: 'start', phase: 'building' })
    try {
      const merged = await mergePdfs(files, pages)
      const groups = await extractGroups(
        merged,
        partList.map((part) => part.map((page) => pages.findIndex((item) => item.id === page.id))),
      )
      setSplitResult({
        signature,
        files: groups.map((bytes, index) => ({ name: `${title}-${index + 1}.pdf`, bytes })),
      })
      dispatch({ type: 'idle' })
    } catch (error) {
      console.error(error)
      dispatch({ type: 'fail', message: 'No pude dividir este PDF.' })
    }
  }

  async function prepareExtract() {
    if (filesRef.current.length === 0) return
    const pages = selectedInOrder(pagesRef.current, selectedRef.current)
    if (pages.length === 0) return
    const signature = docSignature(pages)
    dispatch({ type: 'start', phase: 'building' })
    try {
      const bytes = await mergePdfs(filesRef.current, pages)
      setExtractResult({ signature, bytes })
      dispatch({ type: 'idle' })
    } catch (error) {
      console.error(error)
      dispatch({ type: 'fail', message: 'No pude extraer estas páginas.' })
    }
  }

  function downloadExtract() {
    if (!extractReady || !extractResult || state.files.length === 0) return
    const base = fileTitle(state.files[0]?.name ?? 'documento')
    saveBytes(extractResult.bytes, `${base}-extraido.pdf`)
  }

  function resetNumbering() {
    setNumberMode(null)
    setNumberStep('modo')
    setNumberFrom(1)
    setNumberStart(1)
    setNumberZone('pie')
    setNumberAlign(0.5)
    setNumberBind('centro')
    setNumberSize(NUMBER_SIZE)
    setNumberFace(NUMBER_FACE)
    setNumberExcluded([])
    setNumberSample(null)
    setNumberFacing(false)
    setNumberResult(null)
  }

  function chooseNumberMode(mode: NumberMode) {
    if(editBusyRef.current)return
    setNumberMode(mode)
    setNumberStep('config')
    if (mode === 'automatico') {
      setNumberZone('pie')
      setNumberAlign(0.5)
      setNumberBind('centro')
      setNumberSize(NUMBER_SIZE)
      setNumberFace(NUMBER_FACE)
      setNumberExcluded([])
    }
  }

  function goNumberStep(next: NumberStep) {
    if(editBusyRef.current)return
    if (next === 'insercion') {
      const hidden = new Set(
        pagesRef.current.flatMap((page, index) => (numberExcluded.includes(page.id) ? [index] : [])),
      )
      const marks = planNumbers(pagesRef.current.length, numberFromPage, numberStart, hidden)
      const pool = pagesRef.current.filter((_, index) => marks[index]?.consumed != null)
      const source = pool.length > 0 ? pool : pagesRef.current
      if (!source.some((page) => page.id === numberSample)) {
        const pick = source[Math.floor(Math.random() * source.length)]
        setNumberSample(pick?.id ?? null)
      }
    }
    setNumberStep(next)
  }

  function toggleNumberPage(id: string) {
    if(editBusyRef.current)return
    setNumberExcluded((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
  }

  async function prepareNumber() {
    if (!numberMode || filesRef.current.length === 0 || pagesRef.current.length === 0) return
    const pages = pagesRef.current
    const fromPage = Math.min(Math.max(1, numberFrom), Math.max(pages.length, 1))
    const align = numberAlign
    const size = numberMode === 'automatico' ? NUMBER_SIZE : numberSize
    const face = numberMode === 'automatico' ? NUMBER_FACE : numberFace
    const excluded = numberMode === 'asistido' ? numberExcluded : []
    const hidden = new Set(pages.flatMap((page, index) => (excluded.includes(page.id) ? [index] : [])))
    const marks = planNumbers(pages.length, fromPage, numberStart, hidden)
    const signature = numberKey(pages, numberMode, fromPage, numberStart, numberZone, align, numberBind, size, face, excluded)
    dispatch({ type: 'start', phase: 'building' })
    try {
      const merged = await mergePdfs(filesRef.current, pages)
      const bytes = await stampNumbers(
        merged,
        marks.map((mark) => ({ text: mark.shown == null ? null : String(mark.shown) })),
        { zone: numberZone, align, bind: numberBind, size, face },
      )
      setNumberResult({ signature, bytes })
      dispatch({ type: 'idle' })
    } catch (error) {
      console.error(error)
      dispatch({ type: 'fail', message: 'No pude numerar esta copia.' })
    }
  }

  function downloadNumber() {
    if (!numberReady || !numberResult || state.files.length === 0) return
    const base = fileTitle(state.files[0]?.name ?? 'documento')
    saveBytes(numberResult.bytes, `${base}-numerado.pdf`)
  }

  function downloadSplit() {
    if (state.files.length === 0 || !splitReady || !splitResult) return
    const title = fileTitle(state.files[0]?.name ?? 'documento')
    if (splitResult.files.length === 1) {
      saveBytes(splitResult.files[0].bytes, splitResult.files[0].name)
      return
    }
    saveBytes(zipStore(splitResult.files), `${title}-dividido.zip`)
  }

  function placeBand(rect: Rect | null) {
    const node = bandRef.current
    if (!node) return
    if (!rect) {
      node.style.display = 'none'
      return
    }
    node.style.display = 'block'
    node.style.left = `${rect.left}px`
    node.style.top = `${rect.top}px`
    node.style.width = `${rect.right - rect.left}px`
    node.style.height = `${rect.bottom - rect.top}px`
  }

  function cancelMarquee() {
    const drag = marqueeRef.current
    if (!drag) return
    marqueeRef.current = null
    placeBand(null)
    const main = mainRef.current
    try {
      if (main?.hasPointerCapture(drag.pointerId)) main.releasePointerCapture(drag.pointerId)
    } catch {
      // El puntero ya no está activo.
    }
    publishSelection(drag.baseIds, drag.anchorId)
  }
  cancelMarqueeRef.current = cancelMarquee

  function onShellPointerDown(event: PointerEvent<HTMLDivElement>) {
    if(editBusyRef.current)return
    if (event.button !== 0) return
    const target = event.target
    if (toolRef.current === 'unir') {
      if (!(target instanceof Element)) return
      if (target.closest('[data-id], button, a, input, textarea, select, label')) return
      dispatch({ type: 'clear-selection' })
      return
    }
    if (toolRef.current !== 'ordenar' && toolRef.current !== 'extraer') return
    if (!(target instanceof Element)) return
    if (target.closest('[data-page], button, a, input, textarea, select, label')) return
    if (pagesRef.current.length === 0) return
    event.preventDefault()
    marqueeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      baseIds: selectedRef.current.slice(),
      anchorId: anchorRef.current,
      additive: event.ctrlKey || event.metaKey || event.shiftKey,
      active: false,
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Sin captura el recuadro igual sigue mientras el puntero se mueva sobre la página.
    }
  }

  function onShellPointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = marqueeRef.current
    if (!drag || event.pointerId !== drag.pointerId) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    if (!drag.active && Math.abs(dx) < 4 && Math.abs(dy) < 4) return
    drag.active = true
    const rect = {
      left: Math.min(drag.startX, event.clientX),
      top: Math.min(drag.startY, event.clientY),
      right: Math.max(drag.startX, event.clientX),
      bottom: Math.max(drag.startY, event.clientY),
    }
    placeBand(rect)
    const hits = idsInside(pageBoxes(pagesRef.current), rect)
    const ids = marqueeSelection(drag.baseIds, hits, drag.additive)
    publishSelection(ids, drag.additive ? drag.anchorId : (ids[0] ?? null))
  }

  function onShellPointerUp(event: PointerEvent<HTMLDivElement>) {
    const drag = marqueeRef.current
    if (!drag || event.pointerId !== drag.pointerId) return
    marqueeRef.current = null
    placeBand(null)
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch {
      // El puntero ya no está activo.
    }
    if (!drag.active && !drag.additive) publishSelection([], null)
  }

  return (
    <div ref={shellRef} className="flex h-screen min-h-0 overflow-hidden">
      <div ref={bandRef} className="pointer-events-none fixed z-30 hidden border border-stamp bg-stamp/15" />
      <a
        href="#trabajo"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-20 focus:rounded-lg focus:bg-ink focus:px-3 focus:py-2 focus:text-white"
      >
        Saltar al contenido
      </a>
      <Sidebar tool={tool} notesOpen={notesOpen} onTool={chooseTool} onNotes={() => { if (!editBusy) setNotesOpen(true) }} />

      {notesOpen ? (
        <ReleaseNotesView />
      ) : (
      <>
      <main
        id="trabajo"
        ref={mainRef}
        className={`min-w-0 flex-1 ${
          editing && state.pages.length > 0
            ? 'flex min-h-0 flex-col overflow-hidden px-6 py-6'
            : numbering && numberStep === 'insercion' && state.pages.length > 0
            ? 'flex min-h-0 flex-col overflow-hidden px-8 py-8'
            : splitting && state.pages.length > 0
              ? 'flex min-h-0 flex-col overflow-hidden px-6 pt-6 pb-4'
              : 'overflow-y-auto px-6 py-6'
        }`}
        onPointerDown={onShellPointerDown}
        onPointerMove={onShellPointerMove}
        onPointerUp={onShellPointerUp}
        onPointerCancel={cancelMarquee}
        onDragOver={(event) => {
          if ((tool !== 'unir' && tool !== 'editar' && tool !== 'comprimir' && tool !== 'convertir') || editBusy || ![...event.dataTransfer.types].includes('Files')) return
          event.preventDefault()
        }}
        onDrop={(event) => {
          if ((tool !== 'unir' && tool !== 'editar' && tool !== 'comprimir' && tool !== 'convertir') || editBusy || event.defaultPrevented) return
          const dropped = Array.from(event.dataTransfer.files)
          if (dropped.length === 0) return
          event.preventDefault()
          void onFiles(dropped)
        }}
      >
        {tool !== 'ordenar' && tool !== 'dividir' && tool !== 'unir' && tool !== 'extraer' && tool !== 'numerar' && tool !== 'editar' && tool !== 'comprimir' && tool !== 'convertir' ? (
          <ToolSoon label={toolById(tool).label} />
        ) : converting ? (
          <ConversionStage mode={conversionMode} exportSettings={exportSettings} files={state.files} pages={state.pages} selectedIds={state.selectedIds} onSelect={id=>dispatch({type:'select',id,mode:'toggle'})} onSelectAll={ids=>dispatch({type:'set-selection',ids,anchorId:ids[0]??null})} images={conversionImages} onImages={images=>{setConversionImages(images);setConversionResult(null)}} onPick={()=>inputRef.current?.click()} busy={editBusy} progress={conversionProgress} result={converted} onDownload={downloadConverted}/>
        ) : state.pages.length === 0 ? (
          <DropZone
            busy={state.phase === 'loading'}
            error={state.error}
            hint={
              editing
                ? 'Abre un PDF digital. Selecciona el texto, las imágenes y los objetos gráficos originales de cada página. Sin OCR.'
                : compressing
                ? 'Abre un PDF para comprimirlo localmente sin cambiar el original.'
                : merging
                ? 'Suelta los PDF. Aquí los ordenas enteros. En Ordenar páginas ves cada hoja.'
                : splitting
                  ? 'Abre el PDF. Luego lo partes a la mitad, en partes iguales, cada tantas páginas, o con el riel.'
                  : extracting
                    ? 'Abre el PDF. Marca las páginas con un clic o con un recuadro y expórtalas. El archivo original no cambia.'
                    : numbering
                      ? 'Abre el PDF. Eliges automático o asistido, y la descarga es una copia.'
                      : 'Vas a ver cada página. Marca una o varias, arrástralas y suéltalas en su nuevo lugar.'
            }
            heading={merging ? 'Suelta los PDF aquí' : undefined}
            onPick={() => inputRef.current?.click()}
            onFiles={(files) => void onFiles(files)}
            onExample={() =>
              void createSamplePdf().then((bytes) =>
                merging ? addDocuments([{ name: 'ejemplo.pdf', bytes }]) : loadBytes('ejemplo.pdf', bytes),
              )
            }
          />
        ) : compressing ? (
          <CompressionStage result={compressed} progress={compressionProgress} busy={state.phase==='building'} pageCount={state.pages.length} sourceSize={state.files.reduce((n,file)=>n+file.bytes.length,0)}/>
        ) : editing ? (
          <EditStage model={inspection} pageCount={state.pages.length} busy={editBusy||!!confirmation} canDelete={canDeleteObjects} onDelete={deleteSelectedObjects}/>
        ) : merging ? (
          <FileDeck
            files={state.files.map((file) => ({
              id: file.id,
              name: fileTitle(file.name),
              pageCount: state.pages.filter((page) => page.fileId === file.id).length,
            }))}
            cardWidth={cardWidth}
            selectedId={selectedFileIndex >= 0 ? (state.selectedIds[0] ?? null) : null}
            onSelect={(id) => {if(!editBusyRef.current)dispatch({ type: 'select', id, mode: 'replace' })}}
            onReorder={reorderFiles}
          />
        ) : numbering ? (
          <NumberStage
            pages={state.pages}
            thumbs={thumbList}
            boxes={numberBoxes}
            cardWidth={cardWidth}
            step={numberStep}
            mode={numberMode}
            fromPage={numberFromPage}
            startAt={numberStart}
            zone={numberZone}
            align={numberAlignNow}
            bind={numberBind}
            size={numberSizeNow}
            face={numberFaceNow}
            excluded={numberHidden}
            facing={numberFacing}
            sampleId={numberSample}
            onMode={chooseNumberMode}
            onFromPage={setNumberFrom}
            onStartAt={setNumberStart}
            onZone={setNumberZone}
            onAlign={setNumberAlign}
            onBind={setNumberBind}
            onToggle={toggleNumberPage}
            onStep={goNumberStep}
          />
        ) : splitting ? (
          <SplitStage
            pages={state.pages.map((page, index) => ({
              id: page.id,
              sourceIndex: manyFiles ? index : page.sourceIndex,
            }))}
            thumbs={thumbList}
            cuts={cutAfter}
            onCuts={publishCuts}
          />
        ) : (
          <section className="space-y-6">
            <PageGrid
              pages={state.pages}
              thumbs={thumbList}
              thumbAlign="order"
              badges={manyFiles ? state.pages.map((page) => `pág. ${page.sourceIndex + 1}`) : undefined}
              notes={manyFiles ? state.pages.map((page) => fileNameOf.get(page.fileId) ?? '') : undefined}
              accents={manyFiles ? state.pages.map((page) => mergeTone(fileIndex.get(page.fileId) ?? 0)) : undefined}
              cardWidth={cardWidth}
              selectedIds={state.selectedIds}
              onSelect={(id, mode) => {if(!editBusyRef.current)dispatch({ type: 'select', id, mode })}}
              onReorder={moveDragged}
              movable={!extracting}
            />

            {!extracting && fresh && state.result ? <PreparedPreview key={state.result.signature} bytes={state.result.bytes} count={state.pages.length} busy={editBusy}/> : null}
          </section>
        )}
      </main>
      <DetailsPanel
        canClearWorkspace={(state.files.length>0||conversionImages.length>0)&&!editBusy&&!bakingRef.current}
        onClearWorkspace={()=>{
          if(editBusyRef.current||bakingRef.current||(!state.files.length&&!conversionImages.length))return
          if(state.steps.length>1||conversionImages.length>0){
            requestConfirmation({title:'Limpiar espacio de trabajo',message:'Se descartarán las ediciones y el historial de esta sesión, incluidas las imágenes importadas.',detail:'Los archivos originales no se modificarán. Descarga cualquier copia que quieras conservar antes de limpiar.',confirmLabel:'Limpiar workspace',onConfirm:()=>onClear(tool)})
            return
          }
          onClear(tool)
        }}
        tool={tool}
        fileName={converting&&conversionMode==='images-pdf'?conversionImages.length?conversionImages.length+' imágenes':null:state.files.length > 1 ? `${state.files.length} archivos` : (state.files[0]?.name ?? null)}
        pageCount={converting&&conversionMode==='images-pdf'?conversionImages.length:state.pages.length}
        byteLength={converting&&conversionMode==='images-pdf'?conversionImages.reduce((n,i)=>n+i.file.size,0):state.files.reduce((total, file) => total + file.bytes.byteLength, 0)}
        status={
          state.phase === 'loading'
            ? 'Abriendo…'
            : state.phase==='building'&&!converting&&!compressing?'Preparando PDF… Tu documento sigue abierto.'
            : converting
              ? state.phase==='building'?'Convirtiendo localmente…':converted?'La conversión está lista para descargar.':'Configura la conversión y prepara la copia.'
            : compressing
              ? state.phase==='building'?'Comprimiendo…':compressed?'La copia está lista para comparar y descargar.':'Elige un modo y prepara la copia.'
            : editing
              ? inspection.mutating ? 'Aplicando edición en caché…' : inspection.drafting ? 'Enter confirma · Escape cancela' : inspection.refreshing ? 'Actualizando la vista…' : inspection.loading ? 'Inspeccionando página…' : fresh ? 'La copia editada está lista para descargar.' : state.pages.length ? 'Selecciona un objeto y edita sus propiedades.' : 'Abre un PDF digital.'
              : merging
              ? joinStatus
              : splitting
                ? splitStatus
                : extracting
                  ? extractStatus(extractPages.length, extractReady)
                  : numbering
                    ? numberStatus(
                        numberMode,
                        numberStep,
                        numberFromPage,
                        numberStart,
                        numberZone,
                        numberAlignNow,
                        numberBind,
                        numberFaceNow,
                        numberReady,
                        state.pages.length,
                      )
                    : orderStatus
        }
        error={state.error}
        thumbError={docThumbs.error}
        changed={changed}
        pages={state.pages}
        selectedIds={state.selectedIds}
        steps={state.steps}
        index={state.index}
        canMoveEarlier={canMoveEarlier}
        canMoveLater={canMoveLater}
        canUndo={canUndo && !editBusy}
        canRedo={canRedo && !editBusy}
        canPrepare={
          !editBusy && state.phase === 'idle' &&
          (converting ? conversionReady : numbering
            ? state.pages.length > 0 &&
              ((numberMode === 'automatico' && numberStep === 'config') ||
                (numberMode === 'asistido' && numberStep === 'previa'))
            : extracting
            ? extractPages.length > 0
            : merging
              ? state.files.length > 1 && state.pages.length > 0
              : splitting
                ? parts.length > 1
                : state.pages.length > 0)
        }
        canDownload={
          !editBusy && (converting ? !!converted : compressing
            ? !!compressed
            : numbering
            ? numberReady
            : extracting
            ? extractReady
            : splitting
              ? splitReady
              : fresh && state.result !== null && (merging ? state.files.length > 1 : true))
        }
        preparing={state.phase === 'building'}
        prepareLabel={converting?'Preparar conversión':splitting ? 'Preparar los PDF' : 'Preparar PDF'}
        downloadLabel={(converting&&(converted?.files.length??0)>1)||(splitting&&parts.length>1)?'Descargar ZIP':'Descargar'}
        restoreLabel={manyFiles ? 'Agrupar otra vez por archivo' : 'Restaurar orden original'}
        mergeFiles={state.files.map((file) => ({
          id: file.id,
          name: fileTitle(file.name),
          pageCount: state.pages.filter((page) => page.fileId === file.id).length,
        }))}
        onShiftMergeFile={shiftFile}
        onRemoveMergeFile={removeFile}
        splitParts={summarizeParts(splitLabels)}
        canClearCuts={cutAfter.length > 0}
        onClearCuts={() => publishCuts([])}
        onPick={() => { if (!editBusy) inputRef.current?.click() }}
        onMoveStart={() => (merging ? moveSelectedFile(0) : moveSelection(0))}
        onMoveBefore={() => (merging ? moveSelectedFile(selectedFileIndex - 1) : moveSelection(beforeFirst - 1))}
        onMoveAfter={() => (merging ? moveSelectedFile(selectedFileIndex + 1) : moveSelection(beforeFirst + 1))}
        onMoveEnd={() => (merging ? moveSelectedFile(state.files.length - 1) : moveSelection(stayingCount))}
        onUndo={() => {if(!editBusyRef.current)dispatch({ type: 'undo' })}}
        onRedo={() => {if(!editBusyRef.current)dispatch({ type: 'redo' })}}
        onRestore={() => {if(!editBusyRef.current)dispatch({ type: 'restore' })}}
        historyLocked={editBusy || state.phase !== 'idle'}
        onGoto={(index) => { if (!editBusyRef.current && state.phase === 'idle') dispatch({ type: 'goto', index }) }}
        onPrepare={() => {if(!editBusyRef.current&&state.phase==='idle')void (converting ? prepareConversion() : compressing ? prepareCompression() : numbering ? prepareNumber() : extracting ? prepareExtract() : splitting ? prepareSplit() : prepare())}}
        onDownload={converting ? downloadConversion : compressing ? downloadCompression : numbering ? downloadNumber : extracting ? downloadExtract : splitting ? downloadSplit : download}
        editDesk={<EditDesk model={inspection} busy={editBusy} />}
        conversionDesk={<ConversionDesk mode={conversionMode} setMode={changeConversionMode} exportSettings={exportSettings} setExport={s=>{setExportSettings(s);setConversionResult(null)}} importSettings={importSettings} setImport={s=>{setImportSettings(s);setConversionResult(null)}} busy={editBusy} result={converted} onApply={()=>applyConversion()}/>}
        compressionDesk={<CompressionDesk settings={compressionSettings} onChange={settings=>{setCompressionSettings(settings);setCompressionResult(null)}} busy={editBusy} result={compressed} onApply={()=>applyCompression()}/>}
        numberDesk={
          numbering && numberMode === 'asistido' && numberStep === 'insercion' ? (
            <NumberDesk
              pages={state.pages}
              sampleId={numberSample}
              facing={numberFacing}
              zone={numberZone}
              align={numberAlign}
              bind={numberBind}
              face={numberFace}
              size={numberSize}
              onFacing={setNumberFacing}
              onZone={setNumberZone}
              onAlign={setNumberAlign}
              onBind={setNumberBind}
              onFace={setNumberFace}
              onSize={setNumberSize}
              onStep={goNumberStep}
            />
          ) : null
        }
      />
      </>
      )}
      {confirmation&&<ConfirmDialog request={confirmation} onDecision={decideConfirmation}/>}
      <input
        ref={inputRef}
        type="file"
        accept={converting&&conversionMode==='images-pdf'?imageAccept:'application/pdf,.pdf'}
        multiple={tool === 'unir'||(converting&&conversionMode==='images-pdf')}
        className="sr-only"
        onChange={(event) => {
          const files = event.target.files ? Array.from(event.target.files) : []
          event.target.value = ''
          void onFiles(files)
        }}
      />
    </div>
  )
}

const SHEET_WIDTHS = [88, 104, 124, 148, 180, 220, 270, 340]
const SHEET_NOTCH = 100

function useSheetScale(active: boolean) {
  const mainRef = useRef<HTMLElement>(null)
  const [cardWidth, setCardWidth] = useState(148)
  const indexRef = useRef(SHEET_WIDTHS.indexOf(148))
  const accRef = useRef(0)

  useEffect(() => {
    const node = mainRef.current
    if (!node) return
    const main = node

    function onWheel(event: WheelEvent) {
      if (!event.ctrlKey) return
      event.preventDefault()
      const pixels =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? event.deltaY * 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? event.deltaY * main.clientHeight
            : event.deltaY
      accRef.current += pixels
      let index = indexRef.current
      while (accRef.current >= SHEET_NOTCH && index > 0) {
        accRef.current -= SHEET_NOTCH
        index -= 1
      }
      while (accRef.current <= -SHEET_NOTCH && index < SHEET_WIDTHS.length - 1) {
        accRef.current += SHEET_NOTCH
        index += 1
      }
      if (index === 0) accRef.current = Math.min(accRef.current, SHEET_NOTCH - 1)
      if (index === SHEET_WIDTHS.length - 1) accRef.current = Math.max(accRef.current, 1 - SHEET_NOTCH)
      if (index === indexRef.current) return
      indexRef.current = index
      setCardWidth(SHEET_WIDTHS[index] ?? 148)
    }

    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [active])

  return { mainRef, cardWidth }
}

function DropZone({
  busy,
  error,
  hint,
  heading = 'Suelta un PDF aquí',
  onPick,
  onFiles,
  onExample,
}: {
  busy: boolean
  error: string | null
  hint: string
  heading?: string
  onPick: () => void
  onFiles: (files: File[]) => void
  onExample: () => void
}) {
  return (
    <div
      className="mx-auto max-w-3xl rounded-[28px] border border-dashed border-[#d9cbb8] bg-card px-6 py-16 text-center shadow-[0_20px_50px_rgba(60,40,20,0.04)]"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault()
        onFiles(Array.from(event.dataTransfer.files))
      }}
    >
      <p className="font-display text-3xl">{heading}</p>
      <p className="mx-auto mt-3 max-w-md text-sm text-muted">{hint}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          className="rounded-xl bg-stamp px-4 py-2.5 text-sm font-semibold text-white hover:bg-stamp-dark disabled:opacity-50"
          disabled={busy}
          onClick={onPick}
        >
          {busy ? 'Abriendo…' : 'Elegir PDF'}
        </button>
        <button
          type="button"
          className="rounded-xl border border-line bg-raise px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
          disabled={busy}
          onClick={onExample}
        >
          Probar con un ejemplo
        </button>
      </div>
      {error ? <p className="mt-5 text-sm font-medium text-stamp">{error}</p> : null}
    </div>
  )
}

function ToolSoon({ label }: { label: string }) {
  return (
    <div className="mx-auto max-w-lg py-20 text-center">
      <h1 className="font-display text-4xl">{label}</h1>
      <p className="mt-3 text-sm text-muted">Esta función todavía no está disponible.</p>
    </div>
  )
}

function describeMove(group: DocPage[], place: number, files: DocFile[]) {
  if (group.length === 0 || place < 1) return 'El orden cambió.'
  if (files.length > 1) {
    if (group.length === 1) {
      const page = group[0]
      const owner = files.find((file) => file.id === page?.fileId)
      return `La página ${(page?.sourceIndex ?? 0) + 1} de ${fileTitle(owner?.name ?? 'un archivo')} quedó en el lugar ${place}.`
    }
    return `Las hojas marcadas quedaron juntas desde el lugar ${place}.`
  }
  if (group.length === 1) return `La página ${group[0].sourceIndex + 1} quedó en el lugar ${place}.`
  const labels = group.map((page) => String(page.sourceIndex + 1))
  return `Las páginas ${joinSpanish(labels)} quedaron juntas desde el lugar ${place}.`
}

function joinSpanish(items: string[]) {
  if (items.length <= 1) return items[0] ?? ''
  if (items.length === 2) return `${items[0]} y ${items[1]}`
  return `${items.slice(0, -1).join(', ')} y ${items.at(-1)}`
}

function isPdf(file: File) {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
}

function fileTitle(name: string) {
  return name.replace(/\.pdf$/i, '')
}

function pdfName(name: string) {
  return `${fileTitle(name)}-ordenado.pdf`
}

function makeFile(name: string, bytes: Uint8Array, count: number) {
  const id = crypto.randomUUID()
  return {
    file: { id, name, bytes },
    pages: Array.from({ length: count }, (_, sourceIndex) => ({
      id: `${id}-${sourceIndex}`,
      fileId: id,
      sourceIndex,
    })),
  }
}

function joinedName(files: { name: string }[]) {
  const base = fileTitle(files[0]?.name ?? 'documento')
  return files.length > 1 ? `${base} unido.pdf` : (files[0]?.name ?? 'documento.pdf')
}

interface SplitBundle {
  signature: string
  files: { name: string; bytes: Uint8Array }[]
}

interface ExtractBundle {
  signature: string
  bytes: Uint8Array
}

function numberKey(
  pages: DocPage[],
  mode: NumberMode | null,
  fromPage: number,
  startAt: number,
  zone: NumberZone,
  align: number,
  bind: NumberBind,
  size: number,
  face: NumberFace,
  excluded: string[],
) {
  return [docSignature(pages), mode, fromPage, startAt, zone, align, bind, size, face, excluded.join(',')].join('#')
}

function numberStatus(
  mode: NumberMode | null,
  step: NumberStep,
  fromPage: number,
  startAt: number,
  zone: NumberZone,
  align: number,
  bind: NumberBind,
  face: NumberFace,
  ready: boolean,
  pageCount: number,
) {
  if (pageCount === 0) return 'Abre un PDF. La descarga será una copia.'
  const exporting =
    (mode === 'automatico' && step === 'config') || (mode === 'asistido' && step === 'previa')
  if (ready && exporting) return 'La copia está lista. El original no cambia.'
  if (mode == null || step === 'modo') return 'Elige automático o asistido.'
  if (mode === 'automatico') {
    return `El número va en todas las páginas, desde la ${fromPage}, empezando en ${startAt}. Arial, 12 pt.`
  }
  if (step === 'config') return `La serie empieza en la página ${fromPage}, con el número ${startAt}.`
  if (step === 'seleccion') return 'Quita el número donde no quieras verlo. Esa página igual cuenta.'
  if (step === 'insercion') {
    const place = NUMBER_SPOTS.find((spot) => spot.id === spotFor(zone, align, bind))
    return place ? `El número va ${place.label}. ${face}.` : `Elige dónde va el número. ${face}.`
  }
  return 'Revisa los números en cada página. Luego prepara la copia.'
}

function extractStatus(count: number, ready: boolean) {
  if (ready) {
    return count === 1
      ? 'El PDF está listo. Tiene 1 página. Revísalo y descárgalo.'
      : `El PDF está listo. Tiene ${count} páginas. Revísalo y descárgalo.`
  }
  if (count === 0) return 'Marca las páginas que quieres extraer. El archivo original no cambia.'
  if (count === 1) return 'Hay 1 página marcada. Preparar arma un PDF solo con ella.'
  return `Hay ${count} páginas marcadas. Preparar arma un PDF solo con ellas, en este orden.`
}

function splitKey(pages: DocPage[], cuts: string[]) {
  return `${docSignature(pages)}|${[...cuts].sort().join('.')}`
}

function saveBytes(bytes: Uint8Array, name: string, mime=name.endsWith('.zip')?'application/zip':'application/pdf') {
  saveBlob(new Blob([bytes.buffer instanceof ArrayBuffer?bytes as Uint8Array<ArrayBuffer>:new Uint8Array(bytes)],{type:mime}),name)
}

function saveBlob(blob:Blob,name:string){
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

interface MarqueeDrag {
  pointerId: number
  startX: number
  startY: number
  baseIds: string[]
  anchorId: string | null
  additive: boolean
  active: boolean
}

function pageBoxes(pages: { id: string }[]) {
  const found = new Map<string, HTMLElement>()
  document.querySelectorAll<HTMLElement>('[data-id]').forEach((node) => {
    const id = node.dataset.id
    if (id) found.set(id, node)
  })
  return pages.flatMap((page) => {
    const node = found.get(page.id)
    if (!node) return []
    const box = node.getBoundingClientRect()
    return [{ id: page.id, left: box.left, top: box.top, right: box.right, bottom: box.bottom }]
  })
}

