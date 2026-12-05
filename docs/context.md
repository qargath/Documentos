# Contexto para desarrollar Document♥s

Guía de quien mantiene el código. La guía de uso está en `README.md`, en la raíz, y no lleva detalles de implementación.

## Producto

Document♥s es un taller de PDF de uso local. El corazón del nombre sustituye a la o final de Documentos. La interfaz va en español neutro.

Los bytes del PDF no salen del navegador. No hay cuenta, ni servidor de archivos, ni telemetría. Vite sirve los archivos de la aplicación en localhost; no recibe los PDF del usuario.

El tema claro u oscuro vive en `localStorage` con la clave `documentos-tema`. Cambia los colores de la interfaz. Las hojas, sus miniaturas y el papel de los archivos usan `--color-sheet` y no siguen el tema.

Funciones listas: Ordenar páginas, Dividir, Unir, Extraer páginas, Numerar páginas. Aparecen en la barra y aún no hacen nada: Comprimir, Convertir, Proteger.

## Política inquebrantable: original de solo lectura

- Los bytes importados son una fuente inmutable. No escribir sobre el archivo de origen ni ofrecer guardado sobre él, incluso si se dispone de un handle de escritura.
- Trabajar en caché local o memoria, con copias independientes para toda operación mutante. No persistir PDF del cliente sin autorización ni enviarlo a servicios externos.
- Toda exportación genera un archivo nuevo con nombre diferenciado; nunca reemplazar el original. El historial, deshacer y rehacer operan únicamente sobre las copias de trabajo.
- Los motores de terceros reciben copias de los bytes cuando puedan modificarlos o transferir su buffer. Toda prueba de edición debe comprobar que la fuente permanece byte por byte intacta.

## Cómo correrla

Windows nativo: Node.js 24 LTS recomendado (también Node.js 22.13+ de la rama 22), npm y Git disponibles en PATH. No se usa Docker.

`install.bat` ejecuta una instalación reproducible con npm ci. `start.bat` valida Node, comprueba la huella de los manifiestos y de la versión/plataforma de Node, sincroniza dependencias cuando corresponde y ejecuta Vite en http://localhost:4173. El puerto es estricto y el servidor solo escucha en localhost. `restart.bat` es un alias de inicio: detener antes la instancia anterior con Ctrl+C.

El arranque no ejecuta la compilación de producción. Vite aplica HMR; si cambia package-lock.json, detener y volver a iniciar. Ejecutar `npm run check` y `npm run build` por separado para validar cambios.

## Stack

React 19, TypeScript, Vite 8 y Tailwind 4. Las miniaturas salen de pdf.js. Las páginas se copian con pdf-lib 1.17.1. El arrastre usa `@dnd-kit`. El productor de los PDF generados es `Document♥s`.

pdf-lib 1.17.1 no cifra ni descifra. Un PDF con contraseña se rechaza con un mensaje en español.

## Un solo documento

Ordenar, Unir, Dividir y Extraer leen el mismo estado (`src/document.ts`). Extraer no escribe el documento: arma un PDF aparte con las páginas marcadas. No son archivos distintos ni un pipeline de pasos obligatorios.

El documento es una lista de archivos de origen y una lista de páginas en orden visual. Cada página sabe de qué archivo sale y cuál es su índice ahí.

- **Unir** muestra los archivos cerrados (`src/components/FileDeck.tsx`). Reordenarlos mueve cada bloque entero y conserva el orden interno de sus hojas.
- **Ordenar páginas** muestra todas las hojas de ese orden. Si cada archivo sigue siendo un tramo continuo, el documento sigue siendo varios archivos y el orden de los bloques se actualiza.
- Si una hoja de un archivo queda entre las de otro, `intactFileOrder` en `src/merge.ts` devuelve null. Entonces se arma un solo PDF con `mergePdfs` y el documento pasa a tener un único archivo. Deshacer restaura los archivos anteriores, porque el historial guarda las referencias a los bytes.
- **Dividir** corta el orden visual actual. Con varios archivos, primero se unen en memoria y después se extraen los tramos. La descarga de más de una parte es un ZIP sin compresión (`src/zip.ts`).

Hacen falta al menos dos archivos para preparar la unión. Preparar en Ordenar arma un PDF del orden visible. Mezclar hojas ya deja ese PDF listo para descargar, sin un segundo preparado.

El historial guarda hasta 100 acciones, más el paso de origen. Ctrl+Z deshace y Ctrl+Mayús+Z rehace. No hay Ctrl+Y. El historial es del documento, no de la herramienta abierta.

## Gestos que no hay que romper

- Clic reemplaza la selección. Ctrl o Cmd y clic alterna. Mayús y clic marca el tramo.
- Arrastrar una hoja marcada mueve todo el grupo y conserva el orden relativo. Soltar sobre la hoja tomada no hace nada.
- Durante un arrastre múltiple, las otras hojas marcadas siguen ocupando su sitio (`visibility`, no `display: none`). Si se ocultan del flujo, el hueco se abre en el lugar equivocado.
- El recuadro de selección solo nace en la columna central (`main#trabajo`), en Ordenar páginas y en Extraer páginas. Por debajo de 4 px es un clic y limpia la selección, salvo con Ctrl o Mayús. Escape durante el gesto vuelve a la selección inicial.
- Extraer usa la misma grilla, sin arrastre ni botones de lugar. `selectedInOrder` en `src/extract.ts` conserva el orden visual, no el orden de los clics. Preparar no toca el documento. La descarga se llama `nombre-extraido.pdf`.
- Numerar tampoco modifica el documento. Automático pide posición, página de inicio y número inicial, y numera todas las páginas desde ahí con Arial 12. Asistido puede ocultar el número en algunas páginas sin saltarse la cuenta. En Inserción el centro muestra solo la hoja, y el panel derecho guarda los lugares fijos (arriba y abajo, adentro, centro o afuera, y tres alturas en el lateral externo), la tipografía y el tamaño. Adentro y afuera siguen el lomo. La copia se llama `nombre-numerado.pdf`. En la página impar el lateral externo queda a la derecha.
- En Dividir, el centro tiene los atajos de partir y el riel. Una cuchilla parte el archivo en ese punto y se puede arrastrar. Cada tramo es un mazo con la primera y la última página; si no caben, se achican, pasan a dos filas y, con muchos tramos, a una ficha de inicio y fin (`src/components/SplitStage.tsx`). Escape quita todos los cortes.
- Ctrl y la rueda solo cambian el tamaño de las hojas cuando el puntero está sobre esa columna.
- Los botones de acción son solo icono. El nombre va en el tooltip. Un botón inactivo usa `aria-disabled`, no el atributo `disabled`, para que el tooltip siga apareciendo.
- Importar desde Ordenar, Dividir o Extraer sustituye el documento. Importar desde Unir agrega PDF.
- El pie de la barra tiene la versión y el tema. La versión abre las notas en la ventana principal, con todas las notas de versión. Escape vuelve a la herramienta.

## Mapa corto

| Ruta | Para qué |
| --- | --- |
| `src/App.tsx` | Pantalla, atajos, preparar y descargar |
| `src/document.ts` | Estado, historial, deshacer |
| `src/merge.ts` | Bloques de archivo y cuándo siguen separados |
| `src/pdf/merge.ts` | Copiar páginas al PDF de salida |
| `src/pdf/reorder.ts` | Leer, reordenar y extraer de un solo PDF |
| `src/split.ts` | Cortes del orden visible. Cada N y cada hoja siguen en el módulo, la pantalla usa la línea |
| `src/components/PageGrid.tsx` | Hojas arrastrables |
| `src/components/FileDeck.tsx` | Archivos cerrados de Unir |
| `scripts/check.ts` | Pruebas del orden, la unión, el corte y el ZIP |

`scripts/check.ts` importa módulos con extensión `.ts` porque lo ejecuta Node. El resto del código lo resuelve Vite.

## Git y versionado interno

El código se actualiza por `git pull --ff-only origin main` o `gitpull.bat`. El remoto configurado es `origin`; Git utiliza sus credenciales habituales, sin exigir un PAT en .env. `gitpush.bat` envía commits existentes desde main, sin preparar archivos ni crear commits automáticamente.

No se requieren etiquetas, releases ni imágenes. Se conserva la identidad de versión en `VERSION`, `package.json`, `package-lock.json` y la primera entrada de `src/release-notes.json`. Los cambios de infraestructura anteriores están disponibles en el historial Git.


## Editor PDF

La función se ubica debajo de Proteger y usa la mesa, panel derecho de 360 px, estilos y documento compartido. PDFium WASM local inspecciona y modifica objetos nativos en un worker (`edit-inspection.ts`, `edit-object.ts`, `edit-inspection.worker.ts`). Cada edición abre una copia de los bytes y guarda una nueva representación PDF; se valida reabriendo el resultado antes de aceptarlo. `useEditInspection` convierte coordenadas entre PDF y viewport de PDF.js; `EditStage` y `EditDesk` conservan la interfaz existente. Cada mutación genera un nuevo ID de archivo de trabajo, mantiene los IDs de página, invalida firmas de resultados y se registra en el historial compartido. El original nunca se escribe. La exportación de un único PDF en orden original evita volver a copiar páginas con PDF-lib. Se admiten objetos de primer nivel: texto, trazados e imágenes; fuentes incrustadas y estructuras complejas tienen restricciones. No hay OCR. La detección de escaneos es heurística. Las pruebas incluyen edición y verificación de bytes originales. Falta comprobar la fidelidad visual en PDF reales, especialmente grupos, fuentes y transparencias.

### Coordenadas y fuentes (0.2.2)

`edit-geometry.ts` aplica la matriz pública de PDF.js directamente a las cuatro esquinas de los objetos y calcula la inversa lineal para arrastre. No depende de `convertToViewportRectangle`, eliminado en PDF.js 6. El viewport base incluye recorte, rotación y unidades de usuario. `edit-fonts.ts` busca caracteres observados con mapeo Unicode válido en el mismo recurso nativo de fuente dentro del documento abierto, incluida la página de edición y otras páginas. No compara fuentes por nombre ni asume que una fuente parcial contiene caracteres no observados. El resultado debe conservar el nombre y el estado incrustado, además de recuperar el texto esperado. Siguiente ampliación: analizar tablas de las fuentes incrustadas, importar una fuente completa local con confirmación explícita y preservar métricas y estados gráficos. Ninguna operación modifica la fuente PDF original.

### Edición directa (0.2.3)

`InlineTextEditor` coloca un input de una sola línea encima del objeto de texto horizontal seleccionado. PDFium proporciona cajas y orígenes de caracteres; el cálculo del cursor usa índices UTF-16, con una aproximación proporcional cuando el mapa no coincide. La vista de fondo se genera en un worker sobre una copia temporal que elimina solo el objeto seleccionado; jamás entra al historial ni se exporta. Se intenta cargar el programa tipográfico en una FontFace temporal y se libera al terminar; si no es compatible, se usa una representación de vista aproximada. La confirmación utiliza exclusivamente editObject sobre la copia de trabajo actual y conserva la fuente original. El panel derecho ofrece tamaño efectivo (matriz de texto), relleno y contorno cuando existe; cambio de familia, textos girados y párrafos multirenglón pendientes. El borrador bloquea cambios de herramienta/página/exportación hasta confirmarse o cancelarse. Pruebas de geometría, tamaño, fondo temporal e inmutabilidad en check-editor.ts.

### Arrastre con modificadores (0.2.4)

`dragMotion` calcula la restricción en coordenadas visuales antes de invertir la matriz de página; escucha Shift y Alt durante el arrastre incluso si el puntero permanece quieto. Alt se fija una vez superado el umbral de 4 px. El destino se muestra como guía, no una copia rasterizada. `duplicateNative` importa una página temporal desde una instancia independiente del mismo PDF en el documento de trabajo, retira el objeto de esa página, transfiere su propiedad al destino y regenera el contenido antes de borrar la página temporal. Se valida la cantidad de páginas, los objetos previos, las propiedades observables y la geometría de la copia; ante cualquier discrepancia se descarta el resultado. La selección pasa al nuevo objeto; el historial registra una sola mutación. La fidelidad de recursos complejos requiere pruebas reales. Nunca se escribe el archivo importado.

### FontEngine (0.2.5)

`font-engine.ts` integra `@pdf-lib/fontkit` 1.1.1, compatible con Uint8Array y PDF-lib. El programa original se obtiene exclusivamente con FPDFFont_GetFontData cuando GetIsEmbedded=1. Se analizan metadatos, cmap y fsType desde la tabla OS/2; la ausencia de un permiso verificable, bit de solo mapas de bits o restricciones de vista/impresión bloquea cambios sobre el objeto de texto (se permite eliminarlo). No se cambia ni reconstruye la fuente, ni se crean subconjuntos nuevos. La cobertura combina el cmap con caracteres observados del mismo recurso y la verificación posterior al guardado. El análisis se comparte por handle dentro de cada inspección; no hay almacenamiento permanente de programas ni exportación independiente. La comprobación se limita a los objetos intervenidos en el editor; no es una auditoría legal integral del documento. Programas Type1/CFF sin OS/2, extracción directa vía PDF-lib y búsqueda/reincrustación de fuentes locales requieren trabajo adicional. La sesión del workspace se reinicia mediante una clave de React; desmonta todos los hooks y vistas de documento, libera miniaturas y FontFace temporales, y descarta el historial y bytes de trabajo. Se conserva la herramienta activa. El botón queda deshabilitado durante operaciones de carga, generación o mutación.

### Pestañas del editor (0.2.6)

DetailsPanel reutiliza TabButton, Shortcut y el mismo panel de historial para Ordenar páginas y Editar PDF. Cada herramienta conserva su pestaña activa de forma independiente; Editor es la pestaña inicial del editor. Las propiedades permanecen montadas al cambiar de pestaña. Se bloquea la navegación histórica durante borradores y operaciones en curso, también en el callback del workspace. Los atajos específicos se muestran únicamente en su pestaña, sin texto fijo sobre el lienzo.

### Rutas Unicode (0.2.7)

Emscripten puede abortar en `_environ_get` / `stringToAscii` al copiar el nombre de programa derivado de `process.argv[1]` a su entorno POSIX virtual. `createInspectionEngine` fija `thisProgram` a `./documentos-pdfium` (ASCII); no cambia rutas de Windows ni modifica el entorno del proceso. `check-editor.ts` fuerza una ruta de prueba con corazón durante la inicialización y restaura los argumentos después. Se debe validar en Windows con el WASM instalado.

### Límites de trazados (0.2.8)

`FPDFPageObj_GetBounds` incluye la envolvente del contorno. La prueba de inspección usa un rectángulo con contorno de 1 pt, verifica su grosor y una expansión razonable de los cuatro límites; una segunda muestra sin contorno comprueba las coordenadas exactas. Se conservan las comprobaciones de desplazamiento y duplicación. No se modifica el comportamiento del motor ni se omite ninguna prueba. Pendiente verificar el WASM en el equipo Windows.

### Muestra de imagen (0.2.9)

PDF-lib 1.17.1 usa `PDFFlateStream.contentsCache` para serializar el contenido; `PDFContentStream.push` no invalida esa caché. No se debe añadir contenido a una página ya serializada y asumir que un segundo save incluye los nuevos operadores. La prueba carga los bytes originales mediante PDFDocument.load antes de drawImage, lo que crea un nuevo flujo de contenido. Verifica presencia, cantidad de objetos, límites y dimensiones de la imagen; conserva las pruebas de reemplazo, duplicación, detección de escaneos e inmutabilidad. Pendiente ejecutar la suite en Windows.

### Validación de duplicación (0.2.10)

`FPDFTextObj_GetText` extrae desde un FPDF_TEXTPAGE que reconstruye el orden de lectura; `GetTextByPredicate` puede incluir espacios ajenos al objeto, y la extracción puede suprimir caracteres solapados. `readIsolatedText` reabre una instancia descartable de los bytes originales o guardados, retira los demás objetos únicamente de esa instancia y lee el texto nativo. Nunca serializa la instancia aislada. `editObject` comprueba el texto aislado del original y la copia, además de los otros textos cuya extracción contextual haya cambiado. Las verificaciones de geometría, estilo, conteo de objetos/páginas y bytes originales siguen vigentes. Se añaden casos de copia cercana y separada. La inspección visual general sigue usando la extracción de página; no se altera su comportamiento en esta corrección. Pendiente ejecutar la suite con PDFium WASM en Windows.

### Selección múltiple (0.2.11)

EditStage reutiliza idsInside y marqueeSelection; la selección es por índices nativos en la página activa. El recuadro se dibuja en coordenadas visuales de pantalla y puede iniciarse fuera de la hoja. Ctrl + clic alterna membresía. editSelection aplica la traslación común a los objetos en un documento temporal de PDFium o importa una sola página temporal para transferir copias en orden nativo. Genera y valida el resultado antes de confirmar; geometría, texto aislado, conteo de páginas y objetos, propiedades observables e inmutabilidad siguen siendo comprobaciones obligatorias. Un solo commit de caché e historial. Se añaden pruebas mixtas de texto, trazado e imagen. Pendiente validar en Windows.

### Caché de páginas (0.2.12)

`DocPage.revision` contiene un identificador y bytes de una página editada; `DocFile` conserva el original. Historial y firmas incluyen la revisión y comparten referencias a páginas intactas. `openWorkingPage` usa PDF-lib para aislar bajo demanda una página de un PDF compatible; el hook conserva hasta tres fuentes aisladas y envía únicamente la página activa a PDFium y PDF.js para inspección, edición y borrador. El primer acceso aún necesita analizar los bytes del PDF original; no se promete lectura parcial del archivo desde disco. No se renderizan miniaturas globales ni resultados durante edición. `materializeRevisions` copia Contents y Resources en las hojas originales del PDF completo, conserva su árbol, catálogo y páginas no editadas; para otros órdenes `mergePdfs` consume las revisiones individuales. Las estructuras especiales detectadas vuelven al camino de documento completo para evitar pérdida de semántica. La búsqueda de caracteres de una fuente en otras páginas no está disponible dentro de una copia aislada; se conserva la validación estricta y el análisis cmap. Pendiente medir rendimiento y verificar compatibilidad con documentos reales y la suite Windows.

### Compresión (0.2.13)

`compression.ts` conserva la estructura del PDF al reserializar con PDF-lib, comprime streams sin filtro con Flate y solo reemplaza imágenes directas de DeviceRGB 8 bits con diccionarios simples, sin máscaras ni DecodeParms. `compression-placements.ts` enumera colocaciones PDFium, coincide por bytes exactos y calcula dimensiones objetivo usando la mayor longitud de los ejes de colocación; si hay estructuras que impiden verificar todas las colocaciones, omite la optimización de imágenes. OffscreenCanvas reencoda JPEG localmente en el worker. No se amplían imágenes ni se sustituye un stream por otro mayor. Se valida cantidad y geometría de páginas, y no se devuelve un PDF más pesado que la entrada. La UI mantiene tres paneles, comparación bajo demanda, resultados invalidados por firma de documento y configuración, copia independiente y aplicación opcional al historial. Las firmas digitales y campos de firma se rechazan. Se mantiene el original inmutable. Pruebas reales de navegador y perfiles pendientes.

### Ciclo de vida del worker de compresión (0.2.14)

La suite de compresión pasó en Windows en 0.2.13, pero TypeScript estrechó compressionWorker.current a null tras el guard inicial y no reconoció su asignación dentro del ejecutor de Promise. prepareCompression crea el worker antes de la promesa, conserva una referencia local tipada para finally y mantiene la referencia compartida para la limpieza del workspace. No cambia el motor ni las pruebas. Pendiente verificar build en Windows.

### Conversión (0.2.15)

`conversion-layout.ts` define geometría en puntos/mm y límites. `tiff.ts` escribe TIFF clásico RGB con resolución racional y decodifica tiras RGB/gris de 8 bits, incluyendo LZW early change, Deflate y PackBits. `raster-density.ts` lee densidades y orientación y escribe pHYs/JFIF/EXIF. `convert.ts` renderiza páginas fuente o revisiones con PDF.js secuencialmente; TIFF utiliza transformaciones de viewport en franjas, sin canvas de página completa. PNG/JPEG/WebP usan canvas a DPI solicitado, con error explícito si falla el codificador. La creación de PDF incrusta imágenes originales compatibles con pdf-lib y usa PNG para otros casos. `ConversionStage` y `ConversionDesk` mantienen selección, orden, opciones, progreso y resultados con firma dependiente de documento/configuración. ZIP usa partes Blob sin copiar todo el archivo a un buffer concatenado. Se añaden pruebas independientes de geometría, TIFF, metadatos y ZIP. Pendiente ejecución completa en Windows y prueba de render por franjas, codificadores y canvas del navegador. No nuevas dependencias.

### Compresión 0.2.16

Caso reportado: 26 páginas, 116.43 MiB, 0 imágenes optimizadas y 0.2% de ahorro a 72 DPI/JPEG 50%. El bloqueo global por Form XObject y estructura etiquetada era demasiado conservador; no se conoce la estructura concreta del PDF del usuario. Se recorren matrices de formularios ordinarios, se deduplican bytes exactos de imágenes reutilizadas y se explican las omisiones. Se conserva el rechazo de recursos con usos no verificables. Se incorpora ruta rasterizada explícita con PDF.js y PDF-lib, confirmación y progreso. Esta ruta crea un documento visual nuevo, pierde semántica y objetos editables, conserva la geometría visible y no sustituye el original. Validación de navegador y fixture real pendientes.

### Preparación estable (0.2.17)

Reporte: tras la primera importación, Preparar PDF hace desaparecer el documento, los siguientes intentos funcionan. No hay reproducción local ni logs del navegador. Se corrigen factores concretos de presión de memoria y concurrencia: `prepare.worker.ts` arma y valida la copia sin transferir buffers originales; `prepareDocument` preserva el archivo completo si mantiene el orden; `mergePdfs` agrupa copias por fuente para compartir recursos; se retira el segundo render masivo automático y se usa `PreparedPreview` bajo demanda. Las miniaturas abren una fuente a la vez y liberan el lector. Se bloquean acciones concurrentes durante carga y preparación y se rechazan resultados con firmas obsoletas. La vista original no se desmonta por preparar. Pendiente reproducir el primer uso en navegador.

El arranque normal anterior (`vite --open`) activaba HMR y optimización tardía de dependencias en el navegador; una recarga automática es una hipótesis especialmente compatible con el fallo del primer uso. `npm start` ahora compila y sirve `dist` mediante `vite preview --open`, sin HMR. `npm run dev` se reserva para desarrollo. No se ha verificado que la recarga fuera la causa exacta del caso reportado.

### Confirmaciones integradas (0.2.18)

`ConfirmDialog` usa el elemento HTML dialog con showModal (no window.confirm) y contenido propio del tema claro/oscuro. Un controlador central registra la acción y las referencias a archivos/páginas, impide solicitudes simultáneas, ejecuta únicamente una confirmación explícita y descarta la acción si cambió el documento. Escape cancela, el fondo es inerte y Cancelar recibe el foco. Se sustituyen las cinco confirmaciones existentes en App/EditStage. Limpiar requiere terminar o cancelar el borrador de texto antes de abrir el modal para evitar que el cambio de foco confirme el borrador inadvertidamente. Pendiente prueba de teclado, temas y flujos en navegador Windows.

### Eliminar selección (0.2.19)

Supr/DEL y la papelera de la barra superior ejecutan `deleteSelection`, una única operación reversible sin confirmación (Ctrl+Z), solo para objetos editables de la página activa. Se mantiene la restricción de tipos texto/trazado/imagen y páginas no protegidas, no exclusivamente de imágenes. El worker valida todos los índices antes de retirar los objetos en orden descendente, regenera una vez y comprueba cantidad de páginas, objetos restantes, propiedades y texto cuando cambia la extracción contextual. El hook conserva el mecanismo de commit y limpia la selección al recibir la nueva revisión. No se intercepta Delete en campos de entrada, borradores, gestos activos ni diálogos. El antiguo botón al final de Propiedades se reemplaza por la papelera visible. Se añaden pruebas de eliminación no contigua, individual, total e índices inválidos. Pendiente ejecutar suite y probar atajos en Windows.

### Texto editado y validación aislada (0.2.20)

El usuario reportó el mensaje «El texto guardado no coincide» al sustituir un texto por otro más largo con fuente CIDFont+F1 (TTF incrustada, edición permitida). La comprobación anterior comparaba el texto ingresado con la extracción contextual FPDFTextObj_GetText de toda la página, no con el texto original. Se reutiliza readIsolatedText, ya usado en duplicaciones, para verificar exactamente la nueva cadena sobre el PDF serializado sin interferencia de objetos vecinos. Se conserva la validación de fuente y no se normalizan ni descartan caracteres. Si todavía difiere, se informa la posición de la primera diferencia y se mantiene el borrador. Se añaden pruebas de extensión con solapamiento y sustitución por texto corto. No se dispone del PDF del reporte; una incompatibilidad real de la codificación CID/ToUnicode sigue siendo posible. Pendiente ejecutar suite Windows y reproducir con el archivo real.

### Reconstrucción automática de texto (0.2.21)

`editTextWithFallback` conserva el camino nativo como primer intento. Ante un fallo, abre de nuevo los bytes de trabajo, reconstruye el mapa CIDToGID y ToUnicode desde el cmap TrueType permitido, usa FPDFText_LoadCidType2Font y FPDFText_SetCharcodes, crea un objeto con la matriz/tamaño/colores/contorno del anterior y sustituye en el mismo índice. Si no puede recodificar, intenta una fuente estándar PDF equivalente según nombre y flags. Cada resultado se reabre y verifica texto aislado, geometría y objetos no modificados; solo el resultado definitivo entra en historial. Se informa de la sustitución mediante el nombre de la acción. No se modifica el original ni se utiliza cobertura blanca o rasterización. Las fuentes estándar tienen repertorio limitado; los recortes gráficos especiales y fuentes sin permiso siguen protegidos. La reconstrucción no replica kerning específico ni todos los atributos avanzados/etiquetas del objeto. La prueba fuerza la ruta de reconstrucción estándar. Falta reproducir con el contrato real, probar fuentes CID incrustadas y ejecutar la suite Windows.

Se verifica también el estilo serializado de la sustitución. La suite añade una prueba CID real con una fuente TrueType local de edición permitida (Arial/Calibri o DejaVu/Liberation), cuando esté disponible; no se distribuyen fuentes en el repositorio. Si no se encuentra una fuente compatible, esa prueba se omite explícitamente.

### Párrafos (0.2.22)

`paragraph.ts` agrupa texto horizontal por línea base, tamaño, separación horizontal y vertical, solape y cláusulas numeradas; es una heurística, no una estructura semántica del PDF. `describeParagraph` acepta selección manual de textos, reconstruye lectura y espacios; `styleWords` usa LCS acotado para conservar estilos de palabras coincidentes y asignar el dominante a nuevas palabras. Se normaliza el espacio horizontal y se redistribuyen líneas; los saltos introducidos por el usuario se respetan como cortes de línea, no se preservan todos los espacios originales. `layoutParagraph` usa métricas tipográficas y cuatro alineaciones. `editParagraph` sustituye todos los objetos seleccionados en una única transacción, intenta recodificar TrueType incrustada permitida y usa fuentes estándar equivalentes si faltan glifos; no rasteriza ni cubre texto. Mantiene el resto de objetos, valida posiciones, extracción de texto y página, y rechaza salida fuera de página. Se informa de colisión con texto/imágenes no seleccionados y se permite autorización explícita; no hay desplazamiento de otros párrafos ni reflujo entre páginas. `ParagraphEditor` muestra una vista orientativa en HTML y controles de formato, conserva borrador si falla. Edición de objeto sigue disponible y es modo inicial. El motor no promete conservar todos los atributos avanzados, etiquetas, kerning ni estilos dentro de una palabra; los bloques verticales/rotados o recortados no se reconstruyen. Pendiente ejecución de pruebas y comprobación del PDF del usuario.

La selección manual solo habilita Editar párrafo si se puede describir como bloque horizontal. La alineación centrada se infiere cuando las líneas tienen centros próximos. La validación usa el texto contextual si coincide exactamente, y aísla únicamente los runs con discrepancias, para evitar abrir el documento repetidamente en los casos comunes.

### Lienzo diferencial (0.2.23)

El parpadeo se originaba al invalidar result por clave de revisión, ponerlo en null y revocar la URL PNG antes de que estuviera listo el siguiente frame. Se mantiene la última vista de la misma página por pageId; `ready` distingue vista válida para edición de una antigua, y `refreshing` bloquea acciones durante la transición. Si falla el refresco se informa que la vista es anterior y se bloquean acciones sobre sus objetos, pero se permite deshacer o navegar. `RasterSurface` mantiene un canvas y escribe regiones sucias mediante putImageData, comparando RGBA exacto en teselas de 64 px con límites mínimos por tesela. Al cambiar dimensiones se escribe el frame completo. Se elimina PNG del render principal; el borrador de texto conserva su representación hasta que se publica el frame nuevo. La inspección y el render PDF.js todavía procesan la página activa completa fuera de pantalla, para preservar el resultado de máscaras, fuentes y composiciones; no se afirma renderizado parcial de operadores PDF ni ahorro medido de tiempo de PDFium. Se añaden pruebas de cálculo de diferencias, reconstrucción exacta, movimiento y eliminación. Pendiente verificar navegador y suite completa en Windows.

### Vista previa de párrafos (0.2.24)

La vista HTML anterior usaba `lineHeight` numérico sin unidad (CSS lo interpreta como multiplicador), causando espacios verticales enormes. Se reemplaza por un render PDF.js real del resultado temporal de `editParagraph`, sin cambiar la composición definitiva. `previewParagraph` crea un worker cancelable, recibe los bytes y la inspección de la copia, renderiza fuera de pantalla y recorta la unión de los objetos antiguos y nuevos mediante `paragraphPreviewCrop`. `ParagraphEditor` espera 350 ms de inactividad, aborta trabajos obsoletos, muestra el último raster con estado de actualización o error y reutiliza `RasterSurface`. Al aplicar se cancela el trabajo de vista y se ejecuta el flujo definitivo existente. La vista no se guarda en historial ni exporta; no se conserva caché adicional de PDF. La recomposición/validación completa puede tardar con párrafos muy fragmentados. Se añade prueba geométrica de recorte. Pendiente ejecución de suite y navegador.

### Reglas y cajas de párrafo (0.2.25)

Se añaden `page-guides.ts`, `PageRulers` y `ParagraphBox`. Las reglas siguen la escala del viewport, en centímetros, con cuatro márgenes normalizados entre 0 y 1. Se infieren de filas de texto anchas y de la distribución vertical; si no hay evidencia suficiente se parte de 2,5 cm. Los márgenes son configurables por página y viven en memoria durante la sesión, no cambian el PDF ni su historial. Se usan como referencia de ancho inicial para bloques compatibles y como ajuste explícito «Usar márgenes». Los bloques con caja propia conservan su ancho y origen. `ParagraphRegion` se almacena en `DocPage` junto a cada revisión, con ID, texto, límites, interlineado, alineación, índices y estilos de palabras. El motor devuelve referencias de los nuevos runs; otras cajas se remapean tras inserciones/eliminaciones. Una traslación completa conserva la caja; una edición individual que afecte a una caja invalida esa agrupación para no reutilizar referencias obsoletas. Undo/redo restaura metadatos de la página. No se exporta la metadata lógica al PDF. En modo Párrafo se selecciona el bloque completo con clic y se editan sus límites por tiradores laterales; el arrastre muestra una guía y la recomposición PDF se hace al soltar, con ajuste cercano al margen (7 px de pantalla). La altura se deriva del contenido, no se escala tipografía, no se mueve texto vecino y se conserva el control de colisiones del motor. La recomposición horizontal interactiva se desactiva en páginas giradas o con ejes no compatibles. Se agregan pruebas de guías, conversiones de coordenadas y repetición de ajuste de cajas. Pendiente verificación integral del navegador y de la suite con dependencias.
