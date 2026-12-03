# Document♥s

Document♥s trabaja tus PDF en este equipo. El archivo no se envía a ningún lado.

## Política de documentos

El PDF importado es de solo lectura. Todas las operaciones trabajan sobre datos temporales en memoria o caché local; la exportación siempre genera un PDF nuevo y nunca escribe, reemplaza ni modifica el archivo original. Esta regla también se aplica al editor, al historial y a cualquier función futura.

## Ejecutar en Windows

Instala [Node.js 24 LTS](https://nodejs.org/) y Git si todavía no están disponibles en PATH. Se admite también Node.js 22 desde la versión 22.13.

Desde la raíz del repositorio:

- `install.bat`: instalación inicial o reinstalación limpia de dependencias.
- `start.bat`: comprueba las dependencias, instala solo si es necesario y abre [http://localhost:4173](http://localhost:4173).
- `gitpull.bat`: actualiza `main` con fast-forward desde `origin`. También puedes usar `git pull --ff-only origin main`.

No se necesita Docker, nginx, GHCR, etiquetas ni una Release. Vite recarga los cambios de interfaz durante el desarrollo; si cambian las dependencias, detén el servidor con Ctrl+C y vuelve a ejecutar `start.bat`. El puerto 4173 es fijo: si está ocupado, se informa del error en vez de cambiarlo silenciosamente.

Si vienes de la instalación Docker anterior, ejecuta `docker compose down` **antes de actualizar el repositorio**, desde la carpeta que todavía contiene el Compose, para liberar el puerto. No se eliminan contenedores ni volúmenes automáticamente desde los scripts nativos.

Las validaciones son independientes del arranque: `npm run check` y `npm run build`.

## La pantalla

A la izquierda están las funciones. En el centro ves las hojas o los archivos. A la derecha están las acciones, y en Ordenar páginas también el historial y los atajos.

Para traer un PDF usa **Importar**, suéltalo en el centro, o pulsa **Probar con un ejemplo**.

Los botones de la derecha solo muestran un icono. El nombre aparece al pasar el cursor.

## Un mismo documento

Ordenar, Unir, Dividir y Extraer trabajan el mismo documento. Lo que cambias en una función se ve en las otras.

**Unir** muestra cada PDF cerrado. Arrástralos para decidir el orden: por ejemplo, archivo 2, luego archivo 4, luego archivo 3. Aquí no se ven las hojas sueltas. Hacen falta al menos dos PDF para preparar la unión y descargarla.

**Ordenar páginas** abre todas las hojas, en el orden en que dejaste los archivos.

Si mezclas hojas de archivos distintos, deja de haber varios archivos: pasa a ser un solo PDF. Para volver a sacar más de uno, ve a **Dividir**.

## Ordenar páginas

- Un clic marca una hoja.
- Ctrl y clic suma o quita esa hoja.
- Mayús y clic marca desde la última hasta la que tocas.
- Arrastra en el vacío del centro para marcar varias a la vez.
- Un clic en el vacío quita la marca.
- Arrastra una hoja marcada y se mueve todo el grupo, conservando el orden entre ellas.
- **Al inicio**, **Antes**, **Después** y **Al final** mueven lo marcado.
- Ctrl y la rueda del ratón, con el puntero sobre el centro, agrandan o achican las hojas.
- **Restaurar orden original** vuelve al orden de partida. Si todavía hay varios archivos, **Agrupar otra vez por archivo** junta las hojas de cada uno.
- Cuando el orden te convenza, pulsa **Preparar PDF** y después **Descargar**.

El historial guarda hasta 100 cambios de este documento. Puedes volver a un paso anterior desde la pestaña Historial.

## Unir

Suelta varios PDF en el centro o impórtalos juntos. Cada uno entra como un bloque cerrado, con su color y su nombre.

Arrastra un bloque, o usa las flechas del panel, para cambiar el orden. **Quitar** saca ese PDF del documento.

En Ordenar páginas verás las hojas de esos archivos, en este orden.

## Dividir

Divide el orden que ves ahora.

Arriba puedes partir a la mitad, en 3, en 4, o cada tantas páginas. **Sin cortes** los quita todos.

Abajo está el riel. Tócalo para poner una cuchilla: ahí se corta el archivo. Otra cuchilla es otro corte. Toca una cuchilla para quitarla, o arrástrala si el corte va en otro lugar.

Arriba, cada tramo es un mazo con la primera y la última página. Si no caben, se achican. Si la hoja deja de leerse, pasan a dos filas. Con muchos tramos, cada uno es una ficha con la página de inicio y la de fin.

Pulsa **Preparar los PDF** y después **Descargar ZIP**. Escape quita los cortes.

## Extraer páginas

La mesa es la de Ordenar páginas. Las hojas no se arrastran ni cambian de lugar.

- Un clic marca una hoja.
- Ctrl y clic suma o quita esa hoja.
- Mayús y clic marca desde la última hasta la que tocas.
- Arrastra en el vacío del centro para marcar varias a la vez.
- Un clic en el vacío quita la marca.
- **Preparar PDF** arma un archivo solo con las marcadas, en el orden en que se leen. El documento abierto no cambia.
- Después pulsa **Descargar**. El archivo se llama con `-extraido`.

## Numerar páginas

Hay dos caminos. Los dos descargan una copia. El PDF abierto no se modifica.

**Automático** pregunta la posición, desde qué página empieza y en qué número. Por defecto va abajo al centro, desde la página 1, empezando en 1, con Arial a 12 pt. El número va en todas las páginas desde esa. No pasa por las otras mesas.

**Asistido** pregunta desde qué página y en qué número. Después ves todas las hojas y puedes quitar el número de algunas: esas páginas igual cuentan en la serie. En Inserción la hoja ocupa el centro. En el panel derecho eliges un lugar fijo: arriba o abajo, adentro, al centro o afuera, o el lateral externo en tres alturas (alto, centro y bajo). Adentro y afuera cambian de lado entre páginas pares e impares, igual que el lateral externo. Ahí también eliges Arial, Times New Roman, Garamond o Georgia, y el tamaño. Luego ves todas las páginas con el número puesto y preparas la copia.

## Deshacer

Ctrl+Z deshace el último cambio. Ctrl+Mayús+Z lo rehace. Vale en Ordenar, Unir y Dividir, porque el historial es del documento.

Escape quita la selección. En Dividir, si hay cortes, primero los quita.

## Tema

En el pie de la barra, la pestaña de la derecha cambia el tema. En claro muestra una luna y pasa a oscuro. En oscuro muestra un sol y vuelve a claro. El color de las hojas no cambia.

## Notas de la versión

En el pie de la barra, la pestaña de la izquierda muestra la versión. Al abrirla, la ventana principal lista todas las notas, de la más nueva a la más antigua.

## Lo que todavía no está

Proteger aparece en la lista, pero aún no se puede usar.

Un PDF con contraseña no se puede abrir.

## Editar PDF

Debajo de Proteger está Editar PDF. Selecciona texto, imágenes o trazados de la página. Puedes cambiar texto de una línea, relleno y contorno, mover (también arrastrando), escalar, rotar, eliminar y reemplazar imágenes PNG, JPEG o WebP. Los grupos y sombreados todavía no admiten edición. Las fuentes incrustadas pueden limitar caracteres nuevos: se buscan los caracteres en el mismo recurso tipográfico de todo el documento. Si no se pueden verificar o conservar la fuente al guardar, se rechaza el cambio; no hay sustitución automática. No hay OCR; las páginas de solo imágenes y los PDF protegidos no se editan.

Las ediciones quedan en el documento de trabajo y en su historial, sin escribir el archivo importado. Usa Preparar PDF y Descargar para generar una copia `-editado.pdf`. Revisa siempre el resultado, especialmente si el PDF contiene composición compleja. No se rasterizan las páginas al guardar.

### Escribir en la página

Haz doble clic sobre un objeto de texto horizontal de una línea. El cursor se sitúa en el carácter más cercano al punto pulsado, usando las cajas de caracteres cuando están disponibles. Enter o salir del campo confirma; Escape cancela. Borrar todo el texto elimina ese objeto de la copia de trabajo. El panel derecho queda para propiedades, incluido tamaño tipográfico. La vista de edición es temporal y puede usar una representación tipográfica aproximada; el PDF final conserva la fuente original o rechaza la edición. No se escribe el archivo importado. Texto girado y bloques compuestos se mantienen pendientes para la escritura directa.

### Modificadores de arrastre

Arrastra para mover. Shift limita el desplazamiento al eje dominante del lienzo (horizontal o vertical); suéltalo para recuperar libertad sin terminar el arrastre. Alt duplica una vez que el desplazamiento supera el umbral de arrastre, aunque luego se suelte Alt. Shift + Alt combina ambos comportamientos. La guía punteada indica el destino, con un signo + para una copia. Escape o perder el foco cancela. Se confirma al soltar el mouse, como una sola acción del historial. Las copias nativas de texto, trazados e imágenes se verifican antes de entrar en caché; si no se pueden validar, no se aplica la acción.

### Motor tipográfico y limpieza

FontEngine usa PDFium para recuperar el programa de una fuente realmente incrustada, y @pdf-lib/fontkit para analizar su identidad y mapa Unicode. OS/2.fsType se verifica antes de editar o duplicar el objeto de texto; los permisos desconocidos o restrictivos no se interpretan como autorización. La fuente se usa solo en memoria; no se instala, descarga ni conserva entre documentos. El PDF guardado debe recuperar el texto solicitado con la fuente original. El permiso técnico no sustituye las condiciones de la licencia. El icono de papelera en Archivo y flujo limpia toda la sesión, conserva la herramienta activa y solicita confirmación si hay ediciones o un borrador. No elimina ningún archivo del disco.

El panel de Editar PDF tiene tres pestañas: **Editor** (propiedades y objetos), **Historial** (pasos de la sesión, clic para volver a un estado) y **Atajos** (selección, texto, arrastre y modificadores). Comparte el historial de la aplicación; el original permanece intacto.

### Selección múltiple

Arrastra desde un espacio vacío para seleccionar objetos por recuadro (intersección de límites, igual que Ordenar páginas). Ctrl + clic añade o quita un objeto; Ctrl + recuadro suma. Arrastra cualquiera de los objetos seleccionados para moverlos juntos, con Shift para restringir el eje y Alt para duplicar. La selección de las copias se conserva. Una acción de historial por operación; la selección no crea un grupo permanente. Los objetos de solo lectura bloquean la manipulación del conjunto hasta retirarlos.

### Edición por página

El editor abre bajo demanda una copia de trabajo de una página compatible. Cada acción registra solo su revisión; las demás páginas y los bytes del PDF original se comparten por referencia en el historial. Se conservan hasta tres copias fuente de páginas visitadas en memoria. Preparar reconstruye el contenido y los recursos editados en el PDF completo cuando se conserva el orden; unir, dividir, extraer y numerar usan las revisiones correspondientes. Los documentos con formularios, anotaciones, capas u otras estructuras especiales mantienen la ruta anterior. No se generan miniaturas globales en el editor. El PDF original nunca cambia.

## Comprimir

El modo sin pérdida comprime flujos sin filtro y reempaqueta objetos sin recomprimir los datos ya filtrados. El modo Optimizar imágenes permite perfiles de 96, 150, 300, 600 y 1200 DPI, dimensiones originales y calidad JPEG. Solo modifica imágenes RGB de 8 bits compatibles, con dimensiones físicas verificables mediante PDFium. No cambia máscaras, CMYK, perfiles ICC ni imágenes con estructuras no compatibles; los documentos con formularios, anotaciones, capas o formas complejas omiten la optimización de imágenes. No rasteriza páginas. Preparar compara los bytes de entrada del documento de trabajo con la copia resultante; si no es más pequeña, devuelve la entrada. La vista compara una página bajo demanda. Descargar guarda un archivo nuevo; Aplicar al workspace agrega una revisión al historial, deshacible, y unifica varios archivos previa confirmación. No se admiten PDF firmados o con campos de firma. Todo es local.

## Convertir

PDF → PNG, JPEG, TIFF o WebP: exporta todo o páginas seleccionadas, incluyendo revisiones del editor y el orden actual. Elige 72, 150, 300, 600, 1200 DPI o un entero de 36 a 2400. PNG y TIFF son sin pérdida respecto del raster renderizado; JPEG/WebP tienen calidad ajustable. PNG pHYs, JPEG JFIF, TIFF X/YResolution y WebP EXIF almacenan la resolución física (la lectura depende de la aplicación receptora). TIFF RGB de 8 bits por canal se genera sin compresión en franjas a resolución completa. Descarga individual o ZIP.

Imágenes → PDF: añade PNG, JPEG, TIFF y WebP estáticos, reordena las imágenes y genera una página por imagen. Tamaño natural según DPI del archivo o respaldo configurable, Carta, Oficio (216 × 330 mm), Legal, A4, A3, A3+ o personalizado. Ajuste, márgenes y orientación. Los píxeles no se remuestrean para ajustar el papel. JPEG sin rotación se incrusta directamente y PNG conserva sus píxeles; WebP y TIFF se decodifican a PNG. El TIFF importado admite una imagen clásica RGB/gris de 8 bits sin alfa, tiras contiguas, orientación normal, sin ICC, con compresión nula, LZW, Deflate o PackBits. TIFF multipágina, CMYK TIFF, BigTIFF, 16 bits y animaciones se rechazan. La conversión raster usa color RGB del navegador y no es una separación CMYK ni un flujo de gestión ICC de preimpresión.

La salida se limita a 150 MP y 32.767 píxeles por lado por imagen, y 512 MiB por operación. Los límites reales de canvas/decodificación del navegador pueden ser menores, particularmente WebP. No se reduce DPI automáticamente. Las imágenes preparadas y el PDF quedan en memoria; descarga o aplica el PDF al workspace (confirmación si sustituye un documento abierto). Limpiar descarta la sesión y las imágenes importadas. Originales intocables.

### Compresión intensiva (0.2.16)

La optimización de imágenes conserva objetos nativos, recorre Form XObjects ordinarios y reporta incompatibilidad, colocaciones no verificables, errores de decodificación o falta de ahorro. Los bloqueos por estructuras realmente no verificables permanecen. Calidad JPEG no equivale al porcentaje de reducción del peso. El tercer modo, **Rasterizar páginas**, exige confirmación y renderiza secuencialmente la apariencia visible de cada página a JPEG RGB en la resolución elegida. La copia conserva el tamaño visible (rotación incorporada y recorte visible), no el contenido editable, la capa textual, enlaces, anotaciones interactivas ni formularios. Si no ahorra peso, se conserva la entrada. No se altera el archivo original. Para conservar calidad de impresión, compara antes de descargar.

### Arranque estable del workspace

`start.bat` instala dependencias si es necesario y ejecuta `npm start`, que compila la aplicación y sirve la versión estática en localhost:4173. No usa HMR ni recarga por descubrimiento de dependencias. Para desarrollar, `npm run dev` sigue disponible. No utilices el servidor de desarrollo para sesiones de trabajo con PDF sin guardar. Preparar PDF no modifica ni desmonta el workspace; el resultado se valida en un worker y la vista de la copia se carga bajo demanda.
