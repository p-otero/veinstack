# `vstack.kit`: los componentes que no saben nada de VeinStack

Botones, campos, desplazamiento, tema y visor de registros, dibujados con `pkg/ui`. Valen para la ventana de Windows y
para la web. Están listos para sacarlos algún día a una biblioteca; hoy son un paquete más de este repositorio.

## Qué hay

| Carpeta | Contiene |
|---|---|
| `look` | Tema (colores, esquinas, densidad), medidas de las letras, iconos, colores de un cambio y de una terminal |
| `parts` | Botón, botón de icono, interruptor, píldora, búsqueda, texto en líneas, desplazamiento, avisos al pasar el ratón ; en `bars`, barra al pie de una pantalla, botón ancho, flecha de anterior o siguiente y marca redonda de visto; en `lists`, filas en una caja con sus columnas; en `treemap`, dónde va la caja de cada tamaño en un mapa por áreas; en `entry`, caja de una línea con su nombre y opciones de las que se elige una |
| `qr` | El código QR de un texto: `encode` da sus cuadros y `draw` lo pinta, siempre oscuro sobre claro y con su margen |
| `log` | `log_viewer`: almacén, índice, visor y barra |

`parts/hears.blood` dice qué pide el paquete a quien lo usa: convertir en mensajes suyos los del paquete (`Hears`) y
guardar cuánto se ha desplazado cada área (`Keeps`). VeinStack lo hace en `src/page/shell/kit.blood`.

## El visor de registros

```blood
let store = vstack.kit.log_viewer.LogStore {}                    // guarda 10.000 líneas; `most` lo cambia
let log = vstack.kit.log_viewer.LogViewer.open(move store, labels) // `labels` trae todos los textos

log.append("app", lines, mut cmds)                               // líneas enteras
log.write("app", bytes, LogInput { text: "", source: "web" }, mut cmds)  // un trozo tal como sale del proceso
log.on("app", act, mut cmds)                                     // sus mensajes, que llegan por `Listens`
for ask in log.take_asks() { … }                                 // copiar un texto o decirlo a un lector de pantalla

vstack.kit.log_viewer.draw(mut v, "app", log, theme, w, h, Frame { base: theme.page, title: "Logs" })
```

- El nivel es el que da quien escribe. Si no da ninguno, se lee del texto: `ERROR`, `[warn]`, `TypeError:`…
  `reads_levels: false` lo apaga.
- `highlight` es `.Levels` (solo el nivel, como en Eskais UI), `.Full` (los colores de la terminal) o `.None`.
- Un ejemplo que funciona: `node src/samples/run.mjs CARPETA web`, y la muestra `log`.

Diferencias con el de Eskais UI: no tiene las acciones para agentes ni el aviso de cada línea nueva, solo el de los
errores. En `.Full` no hay negrita, cursiva, subrayado ni fondo.

## El código QR

`vstack.kit.qr.draw(mut v, "code", nombre, texto, sitio, esquinas)` ocupa `side_in(texto, sitio)` de lado: los cuadros
miden puntos enteros. Codifica por bytes con corrección M hasta la versión 10, que son 213 bytes; con un texto más largo
no dibuja nada. Las pruebas lo comparan con códigos de otro programa, y `node src/kit/qr/dev/qr.mjs` los lee con el
lector de ffmpeg.

## Reglas

- Solo depende de `ui`, `ui.tokens` y la biblioteca estándar. `kit_tests.blood` falla si una línea o el `package.blood`
  nombra otro `vstack.*`. Hace falta: dentro del repositorio, `blood check` deja usar un paquete sin declararlo.
- Un componente que ya existe en Eskais UI se llama igual.
- Ningún texto fijo: los pone quien lo usa.
- Colores, esquinas, espacios y tamaño táctil salen del tema.
- Las piezas valen para cualquier mensaje (`ui.View<M>`) y cada componente lleva sus pruebas.

## Qué falta por mover

| Pieza (`src/page/parts`) | Qué estorba |
|---|---|
| `facts`, `tabs`, `rows`, `typing` | Casi nada: el tipo del mensaje |
| `dialog` | El tipo del mensaje y los textos de cerrar |
| `area` (texto en varias líneas) | Lee su borrador de `vstack.page.State` |
| `choices` (menús y opciones) | Los menús y capas de la página |
| `table` | Orden y desplazamiento guardados en `vstack.page.State` |
| `chart` | Las cuentas de ejes y etiquetas están en `vstack.view` |
| `drawing` | Una curva de la historia de git, de `vstack.view` |
| `marks` | Los iconos de estado de una tarea, de `vstack.contracts` |
| `agent`, `grid` | Son de VeinStack: se quedan |
| `src/page/diff` (visor de cambios) | El documento y las filas están en `vstack.view` |
| El aro del foco de los botones | Lo pinta `vstack.page.ring`, en `src/page/shell/frame.blood` |
