# Arquitectura de VeinStack

VeinStack es el nombre de la app (P). La orden es `vstack` y la skill, `/vstack`.

Un solo `vstack.exe` con cuatro caras sobre los mismos datos. Lo decidido por Pablo el 2026-12-24 va marcado con (P).

```text
 Agentes en T3 Code        Persona en el PC          Navegador: T3 Code, otras apps, móvil
        │                         │                               │
   órdenes `vstack`        ventana `vstack app`          página web (la misma, en WebAssembly)
        │                         │                               │
        │                         │                     servidor `vstack serve`, solo en 127.0.0.1
        │                         │                               │   └─ Tailscale, solo para el dueño
        └────────────┬────────────┴───────────────────────────────┘
                     │
        reglas de tareas, intentos y revisiones (`vstack.work`)
                     │
     SQLite en `~/.veinstack`  ·   git (en el proceso o `git.exe`)   ·   lectura de T3 Code, Pi y GitHub
```

## Las caras

| Cara | Para qué | Proceso |
|---|---|---|
| Órdenes `vstack` | Los agentes y la terminal | Uno por orden, unos 10 ms |
| Ventana `vstack app` | Revisar en el PC. Es la principal (P) | Lee la base sin servidor |
| Web | Cualquier navegador integrado, T3 Code incluido, y el móvil. Completa, no recortada (P) | La sirve `vstack serve` |
| Servidor `vstack serve` | Lo que necesita la web. Con el acceso desde el móvil encendido, sigue aunque se cierre la ventana | Uno por carpeta de datos, en segundo plano |

- **Una sola interfaz.** `vstack.page` y `vstack.view` valen para la ventana y para la web. Una función nueva sale en
  las dos, salvo lo que solo tiene sentido en una, como la barra de título.
- **La ventana no transmite nada.** Encender el acceso desde el móvil arranca el `vstack serve` en segundo plano que ya
  existe. Quien no lo use no paga su memoria.
- **Los datos se quedan en el PC.** No hay nube propia: si el PC está apagado o suspendido, el móvil no entra.

## Seleccionar texto y abrir rutas

- **Todo texto se selecciona y se copia.** En la web lo hace el navegador, sobre la capa de texto de `web/page/text.js`. En la
  ventana lo hace VeinStack, porque `pkg/ui` solo selecciona dentro de un campo: `desktop/frame` oye el ratón,
  `words/select` pasa de un punto a letras, palabras o párrafos, y `desktop/copying` guarda la selección y su menú.
- **Una ruta de Windows, un `file://` o una dirección web dentro de un texto es un enlace** (`view/text/links` los encuentra y
  `page/parts/places` los dibuja y los abre). Una ruta solo lo es cuando el servidor contesta que existe. Si lleva
  espacios se proponen varias lecturas y vale la más larga que exista.
- **Un archivo se lee sin salir de donde se nombra.** `page/detail/detail_reader`, el mismo lector de los adjuntos, lo pinta a la
  derecha de las preguntas de la bandeja, que se quedan en una columna, y en la revisión de una tarea sobre los ficheros que
  entrega, que vuelven como estaban al cerrarlo. En el resto de la tarea, en Memory, en Git y donde no caben los dos, se abre en
  un diálogo. Lee texto de hasta 1 MB y fotos PNG o JPEG de hasta 32 MB. En las demás pantallas se enseña marcado en su carpeta.
- **Nunca se ejecuta nada.** Una carpeta se abre en el Explorador; de un archivo se enseña lo que dice o dónde está.
- **Son texto normal, a propósito**, las rutas de red y las unidades de red, porque solo mirarlas puede mandar a otro equipo la
  contraseña cifrada de Windows, y esos textos los escriben agentes. También todas las rutas desde el móvil.
- Las rutas de una opción de una pregunta, que es un botón entero, y las de los adjuntos se abren en la ventana con el menú del
  botón derecho.

| Ruta | Qué hace |
|---|---|
| `POST /api/places` `{paths}` | Dice de cada una, hasta 64, si es `folder`, `file` o `none`. Solo desde la página del PC |
| `POST /api/places/open` `{path}` | Vuelve a mirar qué es y la abre en el Explorador |
| `POST /api/places/read` `{path}` | Lo que dice un archivo de texto o, si es una foto, la dirección de donde sacarla. Solo desde la página del PC |
| `GET /api/places/picture` | Esa foto. La dirección lleva una clave que da `read` y que solo vale para ese archivo |

## Versiones nuevas

1. El servidor en segundo plano y la ventana preguntan a GitHub una vez al día, entre los dos. Lo que encuentran queda en
   `update.json`, y la página lo ofrece al pie de la barra. `update.check: false` lo apaga; con `VSTACK_OFFLINE` no se
   pregunta nunca. Una versión previa solo se ofrece a quien ya usa una.
2. Un clic la baja junto al programa, comprueba el tamaño y el SHA-256 que da GitHub y la pone en su sitio. Windows deja
   cambiar de nombre un programa en marcha: el viejo pasa a `vstack.old-….exe`, sigue hasta que acaba y luego se borra.
3. El servidor en segundo plano se reinicia solo. La ventana y la página del navegador ofrecen reiniciarse. Un `vstack mcp`
   abierto no se cierra: pasa cada orden al programa nuevo, así que ningún chat se corta.

El instalador hace lo mismo si hay uno en marcha. Desinstalar para el servidor y quita la skill, el PATH y lo
desempaquetado, y nunca toca `~/.veinstack`. También se puede pedir desde el móvil de quien es dueño del PC, que solo
envía la orden: el PC baja la versión publicada y su servidor se reinicia.

## El móvil

1. En la ventana o en la web del PC, el teléfono de la barra superior enciende el servidor y la entrada privada de
   Tailscale, y enseña un QR y la dirección. Si algo lo impide, dice qué es y qué hacer. El móvil no lo ve: apagarlo
   desde allí dejaría a la persona fuera.
2. El teléfono abre esa dirección. La primera vez explica cómo guardarla en la pantalla de inicio: icono propio y, en
   iPhone, pantalla completa (PWA). En Android sin HTTPS puede abrirse como una pestaña.
3. Solo entra la cuenta de Tailscale dueña del PC. Nunca `tailscale funnel`.
4. Con menos de 768 px, el tablero enseña un estado cada vez y sus filtros van en una hoja.
5. Si el PC deja de responder, el tablero se queda con su hora. Abierto con el PC apagado, sale el error del navegador:
   evitarlo pide HTTPS.

Los avisos al teléfono los da T3 Code. Los propios pedirían HTTPS, y el certificado publica el nombre del PC: aplazado.

## Probar la app de una tarea («Try it»)

| App | En el PC | En el móvil |
|---|---|---|
| Web | VeinStack arranca la rama en su worktree y abre el navegador | La misma, por Tailscale, en un puerto propio |
| De escritorio | VeinStack la compila y la abre en su ventana | Capturas y vídeo del agente, o escritorio remoto. VeinStack no transmite ventanas (P) |

VeinStack guarda qué arrancó, enseña sus registros y lo para. Una app web no puede leer ni usar la dirección de
VeinStack: va en otro puerto y sin su token.

VeinStack da a cada worktree su dirección y su `.env` sin que dos se pisen, y sin obligar a usar nf-ports (P). Cómo:
[environments.md](environments.md).

## Las capturas de una tarea

`vstack shots <tarea> <lista>` compara la rama de la tarea con aquella a la que se va a unir (P): captura en las dos cada
pantalla de la lista y dice qué cambia. El agente recibe un resumen y una hoja con lo que cambió, y no abre ningún navegador. `vstack help shots` dice cómo
se escribe la lista.

- **Dos worktrees propios** por repositorio, en `~/.veinstack/shots/<prefijo>`: `before` y `after`. Conservan lo que git ignora,
  como los paquetes instalados. No salen en «Environments» ni en «Changes», y al ponerlos en un commit no corre ningún hook.
- **«Antes» es la rama de destino, como está ahora:** `defaultBranch` en la configuración del proyecto o, si no lo dice, la
  principal. `landing_branch` es el único sitio que lo lee; `--base` elige otra. Si a la tarea le faltan commits de esa rama,
  el resumen avisa: lo que trajeron parece quitado.
- **«Antes» se captura una vez (P).** Mientras no se mueva, valen sus capturas para cualquier tarea del proyecto, y esa versión
  ni se arranca. Están en `kept`, de las tres últimas que se usaron. Se repiten si cambian las órdenes, las variables, otro
  repositorio de la app, el navegador o `vstack`; con `--database copy` o con `--fresh`; y si otro repositorio que usa la app tiene
  cambios sin commit. Los datos de la versión nueva llevan la fecha de aquellas, y cada página, la de su captura. Una
  pantalla que no sale igual dos veces no se guarda.
- **Solo órdenes que la persona aceptó**, y nunca con la base común: cada versión hace la suya, vacía o copiada, y se borra al
  acabar. Sin saber qué base usa el proyecto no arranca. `vstack shots accept` es de la persona, en una terminal.
- **`vstack.shots` no sabe de tareas ni de git.** Recibe dos direcciones y una lista, y devuelve capturas y hojas. Maneja un
  Chrome o Edge propio y sin ventana por su protocolo (DevTools) sobre `http.WsConn`: Blood no trae un cliente. Tampoco sabe
  escribir texto en una imagen, así que la hoja es una página que captura el mismo navegador.
- **Que dos capturas de lo mismo sean iguales:** el navegador para animaciones, cursor y fecha. Si «antes» y «ahora» coinciden a
  la primera, basta; si no, captura cada una hasta verla dos veces igual y luego repite la pareja. La app recibe la fecha en
  `SOURCE_DATE_EPOCH`.
- **Las esperas de la página no se esperan.** Su reloj va tan deprisa como su trabajo deja y se para mientras falta una
  respuesta. No sirve si mantiene un canal abierto (avisos en directo, WebSocket, como los servidores de desarrollo), si calcula
  en un Worker o si tarda más de dos segundos en contestar: esa pantalla se repite con el reloj del ordenador, y a la segunda
  vez, o a la primera si es un canal o un Worker, la pestaña se queda con él. Esas apps van a la velocidad de siempre.
- **Hasta seis pantallas a la vez, una por cada dos procesadores, y cada una con sus dos pestañas**, que se usan para todas
  las de la lista. Entre una y otra se borra lo que la página dejó, también al salir. `hard_pages_tests` tiene las páginas que
  rompían algo de esto.
- **Lo que sale como cambio sin serlo:** datos de prueba con la hora real, y una página que enseña su puerto o su carpeta. Los
  submódulos no se traen.
- **Con varios repositorios** compara el que cambia la tarea; los demás salen de su checkout principal o de la rama habitual de
  la ficha, no de la que se eligió en «Try it». Si la tarea cambia más de uno, lo dice y no captura.
- **La hoja cabe en 5.000 tokens.** Lo que no cabe va a otra, y el resumen lo dice.
- **No queda nada en marcha.** Las apps se paran al acabar, y si `vstack` muere a medias las para su guardián.
- **Un juego o un vídeo se capturan solos**, con su propia orden: la lista tiene sitio para ello (`Source`), sin hacer.

## La tarea

Pulsar una tarjeta del tablero abre la tarea a pantalla completa, con la barra lateral a la vista; el diálogo desaparece
(P). Volver deja el tablero donde estaba. Las tarjetas en revisión conservan `Approve` y `Reject`, para aprobar rápido
sin abrir la tarea (P). El cambio de tarea enseña solo las del proyecto abierto (P).

La página está en `src/page/detail`: `detail_page` pone la barra, las pestañas y lo que enseña cada una.

- La página se dibuja en lugar de la pantalla de debajo, que conserva su estado. Volver no recalcula el tablero:
  mientras hay una tarea abierta, `State.measure` no toca sus medidas.
- Por debajo de 720 puntos de página enseña una cosa cada vez: la lista de criterios o un criterio, los ficheros o uno.
- La dirección lleva `task` y `tab`; en estrecho, también `check` o `file`. Al cerrar algo, el navegador vuelve a la
  entrada de la historia desde la que se abrió, si la recuerda (`src/web/page/address.js`).
- «Esperan a la persona» son las tareas del proyecto que piden aprobación, tienen una decisión pendiente o una pregunta
  de la bandeja que las bloquea (`detail_queue`).
- `Try it`, entre Review y Changes, está en `src/page/trial`: `trial` habla con el servidor, `trial_page` decide qué bloques
  enseña cada estado, `trial_parts` dibuja la app y `trial_env` su entorno, con la lista de claves de `src/page/env`.
  - Solo pregunta con la pestaña a la vista: `GET /api/try` cada segundo mientras algo se mueve y cada tres si no. Lee la
    app entera cuando esa lista cambia, y el registro por su cursor. La página conserva las últimas 10.000 líneas.
  - En estrecho, la dirección lleva `check=environment` o `check=logs`.
  - `trial_database` pregunta dónde corren las migraciones de la rama. El aviso de Review sale de
    `GET /api/tasks/<TAREA>/migrations`, que se pide al abrir la tarea.

- «How it was sorted», en Details, enseña y cambia el tipo de trabajo, el tamaño y la revisión (`detail_sorting` habla con
  el servidor, `detail_sorted` lo dibuja). Se pide con la pestaña a la vista, porque el tablero no lo manda.
- Un vídeo adjunto se ve en el mismo visor que las capturas (`detail_viewer`). Los mandos son los mismos en las dos caras;
  cambia quién abre el fichero:
  - En la ventana, `vstack.video`. `VideoDecoder` guarda un solo fotograma y hoy lo hace con Media Foundation, en la tarjeta
    gráfica si puede. Otro sistema es otra implementación de ese servicio. Se abre fuera del hilo que pinta, y sin sonido.
  - En la web, el `<video>` del navegador (`film.js`), que pide el fichero por partes con `Range`.
  - Los fotogramas por segundo salen del fichero. Si no los dice, la página enseña «—» en lugar del número.
- Los adjuntos que no son imagen ni vídeo son un árbol, como el de Changes, con el fichero elegido al lado (`detail_tree`). El
  árbol se pliega. Con ficheros de varios intentos, cada intento es una carpeta. Sin sitio al lado, como en el móvil, el árbol es
  una tarjeta y el fichero se abre sobre la página.
- Cada fichero del árbol se llama como se llamaba al adjuntarlo (`AttachmentView.file`): su copia guarda el nombre, con 12 letras
  de su hash antes de la extensión. El título del agente va después, en gris, o en el globo de ayuda. De los adjuntos antes de
  este cambio solo queda su título, con guiones, y la extensión. `file_marks` elige el icono por la extensión.
- `detail_reader` lee los de texto: Markdown compuesto, parches en rojo y verde, y código con colores y números de línea. El
  servidor dice en `AttachmentView.text` cuáles puede leer. Los de más de 2 MiB, los binarios y los de una copia fija del tablero
  se abren como fichero.
- `page/parts/paper` pone y pinta todo el Markdown: el de un documento (`markdown`) y el de lo que dice un agente (`said`), que
  conserva sus saltos de línea, sus `Vec<str>` y sus rutas. `draw` lo mueve por sí mismo y solo pinta lo que se ve; `show` lo pinta
  entero dentro de lo que ya se mueve, y `cut` lo deja en unas líneas sin partir ninguna marca. Un texto de `said` se pone otra vez
  cuando `places` sabe de más rutas. Cada párrafo, título o celda es un solo texto para un lector de pantalla, y
  `web/page/text.js` le dice además el nivel de cada título y qué textos son una lista.
- `detail_said` guarda ya puestos los textos de agente de Review y Details: `State.on` los pone tras cada mensaje y dibujar solo los
  busca. Donde no caben marcas (nombres, globos de ayuda, el texto de una imagen) van por `detail_said.plain`.
- El chat de la tarea está en su barra, en todas las pestañas (`detail_threads`), con el icono de T3 Code. La flecha enseña todos
  los que trabajaron en ella, cada uno con el icono de su proveedor.

### El enlace de una tarea

`http://localhost:<puerto>/open/<TAREA>/<pestaña>` abre la tarea en la ventana, y la arranca si no hay ninguna, con la pestaña
`review`, `try`, `changes` o `details`. Lo dan `vstack task show` y `vstack task deliver`, y así también el servidor MCP.

- Es un enlace web porque T3 Code no abre otra cosa: pinta los que empiezan por un nombre propio, como `veinstack://`, pero
  les quita la dirección, y su programa tampoco los abriría. Los web los abre en el navegador del sistema o, si la persona lo
  eligió en «Open links in», en el suyo.
- La página que queda en el navegador se cierra sola. Chrome, Edge y los que salen de Chromium dejan cerrarse a la pestaña que
  no ha enseñado otra cosa, como la que abre un chat. La de T3 Code no se cierra nunca: ahí dice que ya se puede cerrar.
- El servidor y la ventana son dos procesos y se hablan por ficheros de `~/.veinstack/window` (`src/board/window`). Cada
  ventana deja el suyo al abrirse; el servidor escribe al lado qué enseñar y la despierta, y la ventana lo recoge, que es su
  sí. Si no arranca en quince segundos o no lo recoge en tres, el navegador lo dice y enlaza a la misma pestaña de la web.
- La tarea se abre sobre lo que la persona tenía a la vista, así que al cerrarla vuelve ahí.
- Solo mueve la ventana quien sigue el enlace en este PC (`Sec-Fetch-Dest: document`). El móvil, un agente que lee la dirección
  o una imagen en otra página van a la web o no hacen nada.
- Sin servidor en marcha el enlace no abre nada. Los comandos que lo dan lo arrancan, salvo que la persona lo haya parado.

### Lo que el diseño pide y VeinStack no sabe

| En el diseño | Falta |
|---|---|
| Resumen del agente en Review | Un texto del intento sobre lo que hizo |
| Capturas y pruebas de cada criterio | La relación de un criterio con sus capturas y comprobaciones. Se enseñan las del intento que lo comprobó |
| Antes y después | Capturas de la base, emparejadas con las de la rama |
| Por qué nadie lo ha probado | El motivo de un criterio sin comprobar |
| «It works» en un criterio | El veredicto de la persona por criterio |
| Avisos de variables nuevas | Unir la página con el motor de entornos, que ya las encuentra |
| Cambios agrupados y explicados | El grupo de cada fichero y su explicación |
| `Viewed` al volver otro día | Guardar qué ficheros vio la persona; ahora dura lo que la página |

### Las notas de una revisión

«Annotate» (o la tecla `A`) deja escribir sobre un punto de la revisión, una línea de Changes, una captura o un fotograma de
un vídeo. En las imágenes se marca con un número, un rectángulo o una flecha, en rojo si no se elige otro color.

- Se guardan en `review_notes` en cuanto se escriben, con su tarea. Las que siguen abiertas llegan con ella (`reviewNotes`).
- Desde Inbox, las imágenes de una pregunta también admiten notas si la tarea que bloquea espera una decisión.
- El sitio de una marca va de 0 a 1 dentro de la imagen, así que vale para cualquier zoom. El de una línea guarda también lo que
  dice, porque su número cambia con el siguiente commit.
- Approve y Reject las enseñan y dejan corregirlas o quitarlas. Con la decisión salen de la lista y llegan al coordinador y al
  encargo de la reparación, con una copia en PNG de cada captura con sus marcas dibujadas. El original no se toca.

| Ruta | Qué hace |
|---|---|
| `POST /api/tasks/<TAREA>/notes` `{spot, colour, text}` | Guarda una nota |
| `POST /api/tasks/<TAREA>/notes/<ID>` `{text}` | Cambia lo que dice |
| `POST /api/tasks/<TAREA>/notes/<ID>/remove` | La quita |
| `POST /api/tasks/<TAREA>/accept` o `reject`, con `notes: [{id, text}]` | Las notas que van con la decisión; las demás siguen abiertas |

La página está en `src/page/detail/notes*.blood` y el dibujo del PNG en `src/boarddata/board/annotated_image.blood`.

### Varias decisiones en un envío

Aprobar o rechazar una tarea se puede dejar listo y mandarlo con otras, como las respuestas de Inbox. El reloj de la tarjeta deja
lista su aprobación; `Send later`, en los diálogos de Approve y de Reject, guarda la decisión con su comentario y sus notas. La
barra de abajo dice cuántas hay y para quién, `View` las enseña y las manda todas a la vez.

- Hasta que se mandan viven en ese dispositivo (`vstack-board.decisions`). El tablero no sabe nada de ellas.
- Cada una lleva lo que la persona tenía delante al decidir. Si la tarea cambió después, no sale: la barra lo dice y pide
  volver a decidir. Si ya no espera un sí, se olvida, pero el comentario de un rechazo se conserva.
- Con puntos que no pasan, el reloj abre antes el diálogo, que dice cuáles y ofrece `Send later` y `Approve anyway`. Si una tarea no
  se puede aprobar, su aprobación no se ofrece, y la que ya estaba lista espera con el motivo.
- `POST /api/decisions` `{decisions: [{task, action: "accept" | "reject", shown, comment, notes}]}` anota cada una por separado, igual
  que `accept` y `reject`: las que no valen dicen por qué y no paran a las demás.
- Cada coordinador recibe un solo mensaje, «N decisions from the board.», con las suyas numeradas. Si solo hay una, el texto de
  siempre. Los avisos de un mismo mensaje se mandan, fallan y se reintentan juntos (`coordinator_notices`).

La página está en `src/page/tasks/batch.blood` y lo que se guarda en `src/view/tasks/kept_decisions.blood`.

### Un diseño llega solo a Review

Una tarea de diseño (`--kind design`) avanza con su intento, sin que nadie la entregue:

- Si el informe dice `READY`, `CHOICE` o `DROP`, pasa a Review. Con `BLOCKED` se queda donde está y el intento sigue vivo.
- Lo hace el servidor del tablero (`take_designs`), que mira cada 30 segundos los chats que acabaron en todos los proyectos. Si no
  está en marcha, lo hace la siguiente orden del coordinador que lea el trabajo.
- Lo que nadie comprobó no la retiene: al aprobarla queda dado por bueno. Un punto que falla sí impide cerrarla.
- Basta con su hoja o con una captura; no se pide una por tema.
- Se guardan todos los ficheros de sus líneas `SHOW:`. Los que no están se nombran en la revisión.
- Reject la devuelve a Working. La reparación va al mismo agente, con las notas y las capturas marcadas.

En un trabajo grande, el diseño es una tarea aparte y las que lo construyen dependen de ella.

## Quién reparte y quién hace

Un chat es el coordinador cuando la persona lo dice (`/vstack`, o con sus palabras). Trabaja aquí mismo y queda anotado con `/vstack direct`.
Sin ninguna de las dos, es un chat normal y VeinStack no hace nada.

```mermaid
flowchart LR
  P([Persona]) -->|/vstack| C[Coordinador]
  C -->|coordinate| V[(VeinStack)]
  C -->|"task add --to"| V
  C -->|delegate_task, en el mismo turno| A[Otro agente]
  A -->|brief| V
  A -->|"attempt report: el informe entero"| V
  A -->|"su último mensaje, una línea, por T3 Code"| C
  C -->|task deliver| V
  V -->|siguiente paso| C
```

- **Las instrucciones viven en el programa, no en una skill.** Hay una sola, `/vstack`, y solo dice a qué herramienta
  llamar. Lo que contesta está al día con el proyecto, sus ajustes y lo que hay abierto, y cada orden dice cuál es la siguiente.
- **Quien hace la tarea la pide.** Recibe una línea; `brief` le da las palabras de la persona tal cual, cuándo está
  bien, los límites y cómo informar. En una reparación, qué estaba mal. En una revisión, qué leer. El chat que lo pide queda
  anotado como el que lo hace.
- **Los modelos son los que están activados en T3 Code**, con su cuota y cuántas veces acertaron a la primera. VeinStack no
  guarda otra lista. De cada suscripción se puede reservar una parte de la semana (`vstack quota keep`); viene a 0 %.
- **Sin política**, que es como empieza un proyecto, el coordinador decide y dice por qué. Lo que nombra la persona gana.

Cuándo se revisa (`vstack review when`), de la tarea al proyecto y de ahí a todos los proyectos:

| Valor | Se revisa |
|---|---|
| `asked` | Solo cuando lo pide la persona. Es como viene |
| `task` | Al acabar cada tarea |
| `whole` | Una vez, al acabar el trabajo entero |
| `needed` | Solo si el coordinador la ve necesaria |

Revisa siempre otro modelo, en otro chat, y lo que encuentra vuelve a quien lo hizo. Con `task` y `whole`, VeinStack no
deja cerrar la tarea sin esa revisión, salvo que la persona lo apruebe.

### Cuántas llamadas cuesta

Cada llamada de un agente relee toda su conversación, y eso pesa mucho más que lo que VeinStack contesta. Así que se quitan
llamadas, no palabras:

- **Una orden hace todo lo que va junto.** `vstack task add … --to` crea y reparte, `vstack task deliver … --accept` entrega y
  cierra, y la respuesta dice qué queda libre. `vstack task add … --here` crea la tarea, la empieza en este chat y contesta
  cómo se hace.
- **El encargo va en un turno.** El coordinador llama a la vez a `run` y a `delegate_task` de T3 Code. El agente no sabe
  todavía qué intento es: `vstack brief`, sin más, lo encuentra por el título de la tarea entre los que mandó ese coordinador
  (`delegated_bindings`), y espera unos segundos si su registro aún no está.
- **El informe va al tablero y al chat solo llega una línea.** El agente lo manda entero con `vstack attempt report`, que
  anota sus comprobaciones, sus commits y el veredicto si es una revisión, y le contesta la línea con la que acaba. Empieza por
  `RESULT:` o `VERDICT:`. Un agente que solo lo deja en su último mensaje no lo pierde: VeinStack lo lee de T3 Code cuando el
  coordinador vuelve a mirar el trabajo (`take_reports`); sin esa primera línea no se anota nada.

Los agentes no usan la terminal: `vstack mcp` les da una herramienta, `run`. Las respuestas nombran las órdenes como
`vstack task show`, y `run` las ejecuta. Acepta varias seguidas (`commands`), para en la primera que falla, y `folder` dice de
qué copia del proyecto se habla cuando no es la carpeta del chat. Va marcada para que Claude la tenga desde el principio, sin
un turno para buscarla.

- T3 Code lo arranca en la carpeta de cada chat, con el identificador del chat en `T3CODE_THREAD_ID`. Así VeinStack sabe
  quién coordina y quién hace cada intento. Está comprobado con Claude y Antigravity; con Codex, aún no.
- A Pi, T3 Code solo le pasa sus propias herramientas. Lee `~/.pi/agent/mcp.json`, y el identificador también le llega.
- `vstack guide direct|setup|policy` es lo que lee un agente para hacer la tarea en su chat, proponer cómo arranca un
  proyecto o proponer una política. Antes eran skills. `vstack skills link` y `vstack setup` quitan los enlaces viejos.

### El hilo que coordina arranca ligero

T3 Code deja elegir qué programa arranca cada proveedor («Command»). VeinStack deja en `%LOCALAPPDATA%\VeinStack\launcher` los de
Claude, Codex y pi y pone sus rutas en los ajustes de T3 Code. Lo hacen el instalador, `vstack setup`, `vstack update`, la ventana y el
servidor, y a mano `vstack launcher`. Son el mismo programa (`src/launcher`), que sabe a quién arranca por su nombre:
`vstack-claude.exe`, `vstack-codex.exe` o `vstack-pi.exe`.

- **Mira qué hilo es** y si coordina ahora un proyecto, en `coordinators`, solo leyendo. Si coordina, arranca con VeinStack y T3 Code, sin
  consola ni skills. Lo demás que puso T3 Code se conserva.
- **Claude y pi son un proceso por hilo.** El hilo llega en `T3CODE_THREAD_ID` y el recorte va en la línea de órdenes. pi conserva sus
  extensiones, porque una puede traer el modelo del hilo, pero no las herramientas de estas.
- **Un solo Codex sirve a todos los hilos.** Por eso el arrancador se queda entre T3 Code y su entrada, y cambia solo `thread/start`,
  `thread/resume` y `thread/fork` del hilo que coordina: apaga las herramientas de Codex, sus subagentes, las skills y los MCP de sus
  propios ajustes. Todo lo demás pasa letra a letra, y la salida de Codex no pasa por aquí. Codex no deja quitar su herramienta de editar.
- **Los demás hilos reciben su línea de órdenes letra a letra**, con los mismos canales, consola, carpeta y código de salida.
- **Ante la duda, arranca entero.** Si la base falta, está rota u ocupada más de 250 ms, no se entienden los ajustes o el hilo se quedaría
  sin el MCP de VeinStack, lo dice por stderr y lo apunta en `~/.veinstack/launcher`; la siguiente respuesta de `vstack` al coordinador lo
  cuenta una vez (`ALL TOOLS`). Un coordinador sin consola y sin VeinStack no podría hacer nada.
- **Se decide al arrancar el hilo.** Un chat que empieza a coordinar se aligera cuando se vacía, y uno que deja de hacerlo recupera sus
  herramientas también al arrancar.
- **Windows no sabe cambiar un proceso por otro**, así que el arrancador espera a que el agente acabe y sale con él. Un trabajo (job) con
  el agente dentro hace que tampoco este quede vivo si T3 Code mata al arrancador. Lo que el agente arranca queda fuera de ese trabajo.
- Es un `.exe` aparte, de medio mega, porque va delante de todos los chats. `vstack serve` pone al día los que haya tras una actualización.
- Busca el programa en el PATH. Claude, también en lo que deja npm y en `~/.local/bin`. De Codex y pi, npm deja un `.cmd`: arranca con Node
  el script que nombra, sin pasar por `cmd.exe`; un `.cmd` de otra clase lo arranca tal cual.

Cómo entra y sale de los ajustes de T3 Code (`t3_command.blood` y `launcher.blood`):

- **Nunca mientras alguien trabaja.** T3 Code lee `settings.json` en cuanto se guarda y cierra los chats del proveedor que cambia. Antes de
  escribir se mira su base, solo leyendo, dos veces en dos segundos: ningún turno abierto, de ningún proveedor, ni nada en segundo plano.
  Si la base no se entiende, no se escribe. Con T3 Code cerrado se escribe sin más.
- **Si hay alguien, espera y lo dice**: en la orden, en el registro del servidor y, una vez, al chat que coordina (`LAUNCHER`). La ventana
  y el servidor vuelven a mirar cada 15 segundos.
- **Se hace una vez.** `~/.veinstack/launcher.json` guarda lo que quiere la persona y si ya está. Un «Command» que ella escribió no se
  toca, y uno que vacía después se queda vacío.
- **Antes de ponerlo se prueba** que el arrancador encuentra al agente. El que no está en el PC se queda como estaba; si llega después,
  lo pone `vstack launcher`. Mientras espera, solo se prueba una vez, porque hay que arrancarlos.
- **Claude y Codex tienen cuenta en T3 Code aunque nadie la escriba; pi no**, así que a pi solo se le pone si ya la tiene.
- **Al quitarlo, primero se vacía «Command» y luego se borran los programas.** El desinstalador espera a que nadie trabaje; en silencio, no
  puede preguntar y los deja donde T3 Code los busca.
- **Unos datos aparte no tocan el T3 Code de la persona**: con otro `VSTACK_HOME` hace falta también `VSTACK_T3_STATE`.

### Las pruebas fuera del chat

`vstack check feat/a feat/b [--base main]` junta las ramas, pasa todas las comprobaciones del proyecto y, al acabar, manda una
línea al chat que lo pidió. El coordinador no gasta su conversación en la salida de las pruebas.

- **Juntar no toca nada de nadie.** `git merge-tree` y `commit-tree` trabajan solo en la base de datos del repositorio: ninguna
  rama, checkout ni índice cambia (`git_join.blood`). Si dos ramas chocan, se dice en la misma respuesta, por archivo y por
  ramas, y no se ejecuta nada.
- **Una carpeta por copia, siempre la misma**, en `~/.veinstack/checks/<PROYECTO>/`. Entre una vez y otra solo cambian los
  archivos distintos, así que lo compilado vale. Por eso hay una comprobación a la vez por proyecto y las demás esperan turno.
- **Trabaja un proceso suelto** (`vstack.check`), fuera del trabajo con el que T3 Code cierra a un agente. Lo pedido, cada paso
  y el final son archivos de `checks/<PROYECTO>/<N>/`, cada uno con un solo autor. Si ese proceso muere, la comprobación
  está perdida (`LOST`) y se dice.
- **Avisa quien puede.** Primero el propio proceso, y si T3 Code no contesta, `vstack serve` lo vuelve a intentar durante un día.
  Si quien lo pidió ya no coordina, la línea va a quien coordina ahora.
- **De Blood entiende la salida**: cuántas pruebas, cuáles fallan, cuáles tardan demasiado y qué nombre está definido dos veces,
  con el archivo y la rama de cada uno. De otro programa solo toma la primera línea de error o la última.
- **Lo que falla tiene una segunda oportunidad** si el paso dice cómo (`again`). Solo cuenta si esa vez pasan tantas pruebas
  como habían fallado, y la línea dice cuáles fueron.

Los comandos están en `check:` de `~/.veinstack/projects/<PREFIJO>.yaml`. Los escribe la persona y nunca se leen de la rama. Una
versión de VeinStack que no conozca `check:` rechaza el archivo entero, así que se escribe después de actualizar.

### Juntar una tarea

`vstack merge OR-004 [OR-005…] [--said "<lo que dijo la persona>"]` lleva cada tarea a la rama principal de este PC, la marca DONE y
contesta una línea por tarea. Si el proyecto va con PR, la junta en GitHub ([abajo](#juntar-con-pr)); si no, no sube nada.

- **El sí de la persona** es su aprobación en el tablero, o lo que dijo en el chat. Deja de valer si la devuelve, si se reabre o
  si alguien vuelve a escribir en ella (`merge_task.blood`).
- **La comprobación tiene que ser de esos mismos archivos** (`check/proof.blood`). Se comparan árboles de git: juntar hoy a la
  rama principal lo que llevaba la comprobación ha de dar justo lo que se probó. Por eso una sola comprobación de tres tareas
  vale para las tres, y deja de valer en cuanto entra otra cosa. La línea dice si se probó con otra rama que aún no ha entrado.
- **Primero se junta en la base de datos de git.** La rama solo se mueve al final, con `git merge --ff-only` en el checkout que la
  tenga o con `git update-ref` si no la tiene ninguno (`git_land.blood`), dentro de la misma transacción que cierra la tarea. Si
  ese checkout tiene sin guardar un archivo que cambia, se niega.
- **Un conflicto no mueve nada.** VeinStack abre la reparación y escribe él mismo al chat de quien hizo la tarea, con los
  archivos, la rama y qué cambió allí. El sí de la persona se guarda con el conflicto (`merge_clash`) y vale para esa reparación.
  Si T3 Code no contesta, el mensaje queda en la cola de `vstack serve`.
- **La rama es la de donde trabajó el agente.** En el checkout compartido, la que T3 Code da al chat solo dice dónde estaba la
  carpeta, así que `note_places` no la guarda. La pone el informe, aunque venga de otro worktree; y si llega desde la carpeta
  compartida sin nada nuevo, vale la rama del intento anterior cuando se ha movido desde entonces (`work_record.blood`).
- **«Ya estaba» no basta para cerrar.** Si lo apuntado ya está en la principal, se niega cuando una comprobación posterior al
  inicio del intento pasó sobre una rama que sigue fuera y no es de otra tarea, o cuando el intento no apuntó trabajo y ese commit
  es anterior a él. Dice la rama y cómo apuntarla.
- Solo conoce el repositorio principal del proyecto, como `vstack check`.

### Juntar con PR

Cada proyecto va con PR o solo en este PC. Lo que depende de su repositorio (`git:` de `projects/<PREFIJO>.yaml`) son la forma, la
cuenta y el permiso; lo que depende de cómo trabaja la persona (`git:` de `config.yaml`) vale para todos: cuándo se abre la PR, cómo
entran los commits y el horario local. Se cambia en Ajustes, con `vstack git set` o por MCP, y es el mismo código (`change_ways.blood`).

- **Sin el permiso de la persona no sale nada**, aunque el proyecto esté en GitHub. El permiso es para un repositorio y para quien lo
  veía ese día: si cambia de dirección o pasa a público, se vuelve a pedir. Un repositorio que aún no ha contestado cuenta como público.
- **El horario local solo frena lo público** (`local_hours.blood`). Un tramo que acaba antes de empezar acaba al día siguiente.
  Dentro de él, `vstack merge` junta en este PC, guarda qué subir (`uploads`) y lo dice; al acabar sube todo junto en una PR desde
  `vstack/pending-<rama>`, que junta `vstack merge --pending`. Mientras espera, las PR de las demás tareas esperan detrás, porque
  llevarían dentro esos commits.
- **La PR la abre y la mira `vstack serve`** cada 15 segundos (`going_out.blood`), con un candado por proyecto que `vstack merge`
  también toma. Sube solo el commit que se entregó, nunca lo que el agente tenga a medias. Una reparación va a la misma PR, y la de
  una tarea cancelada se cierra si la abrió VeinStack. Lo que dice GitHub queda en `pulls`.
- **`vstack merge` se niega** si falta el sí, si la PR es un borrador, si choca o si falta una comprobación, y las nombra. Una que no
  ha contestado cuenta como que falta. El sí se guarda. Después trae la rama a este PC (`catch_up`), sin escribir sobre nada sin commit.
- **La cuenta es la del proyecto y nunca cambia la que `gh` tiene activa**: cada orden lleva su propio token (`github.blood`), que no
  se escribe en ningún sitio. Con `VSTACK_OFFLINE` no se llama a GitHub, y `VSTACK_GH` pone otro programa en su lugar: así lo prueba
  `src/web/check/requests.mjs`, con un GitHub inventado cuyos repositorios son carpetas.
- **Solo el repositorio principal**, y solo GitHub. GitLab cabe como otro `GitProvider`.

### Aprobada no es DONE

Una tarea pasa a DONE cuando su trabajo está en la rama de integración de su repositorio. Hasta entonces, aprobarla la deja en
Review con `tasks.approved_at`, y no hace falta nada más: se cierra sola.

- **La rama la elige cada proyecto**: `vstack project set --branch dev`, o `none` para volver a la principal. Escribe
  `defaultBranch` en `projects/<PREFIJO>.yaml`; con `--repo`, `defaultBranches` con el nombre de ese repositorio. Si la rama
  configurada no existe, se dice y ninguna tarea se cierra: no se busca otra.
- **`git_landed.blood` decide si un commit está en una rama**, de lo más barato a lo más caro: es su antepasado; `git cherry` da
  cada commit por aplicado; juntarlo no añade nada; alguien lo copió con el mismo autor, fecha y título, en los mismos archivos y con todas las líneas que añade; o todo lo de la rama
  junto es un solo commit. Un squash en el que hubo que resolver un conflicto no se reconoce.
- **Decir solo la carpeta compartida o la rama principal no es decir dónde está el trabajo** (`landed.blood`). Un intento terminado así,
  sin commits, no cierra la tarea: cuenta la rama del anterior si se movió, y si no, se dice qué intento falta por apuntar y cómo.
  En la principal tampoco cuentan los commits de otro intento que acabó antes ni los de una fusión (`landing_round.blood`).
- **Las subtareas que la persona da por hechas dentro** (al aprobar en el tablero) se cierran con el padre, cuando este llega a la
  rama: hasta entonces siguen abiertas.
- **Con varios repositorios tiene que estar en todos.** Una tarea sin código, o cuya carpeta no tiene git, se cierra al aprobarla.
- **Si nadie anotó la rama**, `found_branch.blood` la busca por la clave de la tarea, por su título o por su worktree, y la escribe en
  el intento. Por el título no vale la que ya es de otra tarea ni la que podría serlo; entre varias gana la que dice la clave y,
  si empatan, la más reciente.
- Lo que dijo git queda en `task_landings` con la marca de lo que se miró (`mark`): mientras ninguna rama se mueva, no se vuelve a
  preguntar. Mira `vstack coordinate`, y `vstack serve` cada 30 segundos.
- **Lo que no coincide se dice y no se cambia**: DONE sin fusionar y fusionada sin DONE salen en `vstack coordinate`, en su columna y
  en Review. Una DONE de la que git no sabe decir dónde está su trabajo no sale.
- `vstack task accept <TAREA> --no-merge --reason "…"` cierra lo que no se va a fusionar, y quita el aviso de una DONE.

### Los topes de lo que llega al chat

- Por MCP, una respuesta de más de 4 KB se corta en una línea y dice en qué archivo está entera (`~/.veinstack/answers`, las 40
  últimas). `note` y `models` tienen 8 KB y `coordinate`, 16. `brief`, `guide` y `help` no se cortan.
- **El informe de un agente tiene un resumen y un detalle.** El resumen son la primera línea, `GAPS` y las líneas con número:
  `attempt report` lo rechaza si pasa de 900 caracteres (`summary_too_long`) y no anota nada. Lo que va después no tiene tope.
- `task deliver` enseña el resumen y la ruta del informe entero (`~/.veinstack/reports/<INTENTO>-<id>.md`), nunca el detalle.
- **Lo que ocupa el último mensaje se mide, no se pregunta.** VeinStack lo lee de la base de T3 Code cuando acaba el turno
  (`note_last_messages`) y lo guarda en el intento. Si pasa de 900, el tablero lo dice en «Who did what» con cuántas veces se
  ha pasado ese modelo, y `vstack models` se lo dice al coordinador. Mide lo que acaba desde que existe la medida y hasta un
  día después; de lo anterior no se sabe, y no se cuenta. El tope es de lo que VeinStack recibe: el mensaje del chat es de
  T3 Code y no se puede cortar, solo marcar.

### Lo que recuerda el coordinador

Un chat largo cuesta más en cada respuesta y, cuando su proveedor lo resume, se pierden cosas sin avisar. Por eso lo que importa
se guarda en VeinStack y el chat puede empezar limpio cuando es largo o acaba un trabajo entero (o solo cuando lo pide la
persona).

| Qué | Dónde | Cuándo se lee |
|---|---|---|
| Objetivo, límites, decisiones, descartes y dudas del proyecto | `vstack note add` | Al empezar y después de cada limpieza |
| Lo hablado de cada tema: es una tarea, con su hoja | `vstack note add --task` | Al volver a ese tema. Entra también en el encargo de quien lo hace, con las hojas de lo que hay por encima y de aquello de lo que depende |
| Qué está abierto, quién hace qué | El tablero | Al empezar |
| El traspaso: qué prometió, a qué espera y qué ha preguntado | `vstack coordinate clean --checked --handover`, hasta 2 KB; cada uno sustituye al anterior | Después de limpiar |
| Los últimos mensajes de la persona, palabra por palabra, y cómo acabaron los últimos turnos | La base de T3 Code, solo leída | Después de limpiar o de un relevo |
| Lo hecho en el último día: commit, si está en la rama principal y si está subido | El tablero y git | Al empezar |

- **Nada se corta en silencio.** Las notas del proyecto, y las de cada tema, caben en 8 KB: la que no cabe se rechaza y hay
  que juntar otras. Lo que se deja fuera de los últimos mensajes se dice.
- **Un límite solo lo quita la persona.** El coordinador avisa en el chat cuando lo anota y cuando lo aplica, con el motivo.
- **Antes de limpiar comprueba el programa, no la memoria del modelo**: `vstack coordinate clean` enseña lo que dijo la persona
  desde la última vez, y no sigue si un diseño abierto no tiene hoja, si acabó un estudio que nadie anotó o si la persona ha
  escrito mientras tanto. Tampoco si acaba de preguntar algo en el chat, ni sin saber en qué idioma habla la persona.
- **Una tarea que alguien está haciendo no necesita nota para limpiar**: su encargo ya está en el tablero. Se nombra, por si se habló
  de ella después de repartirla.
- **Sin notas de todo el proyecto, `vstack coordinate clean` no limpia**: pide las normas de la persona o `--no-rules`, si nunca dijo ninguna.
- **Un mensaje escrito mientras se limpia también se lee**: se enseña hasta ahora, no hasta la limpieza.
- **Todo cabe en 16 KB**, o en 24 sin traspaso (`handover_text.blood`): primero el traspaso y el tablero, luego las notas y lo último que se habló. Lo que se
  deja fuera se cuenta. De una cita se guarda el principio y el final, porque lo que importa es lo que la persona dijo de ella.
- **Una hoja que nadie enlazó no se pierde en silencio.** Al repartir se dice qué hojas van y cuáles no, y el encargo nombra los
  otros temas hablados para que se puedan leer.
- **Un proyecto, un coordinador.** Si otro chat ejecuta `vstack coordinate`, se le dice quién lo lleva y pregunta a la persona;
  con `--take-over` lo recibe todo, y el anterior ya no puede repartir, entregar, aceptar ni anotar.

**Quién lo vacía.** El chat no puede hacerlo solo: T3 Code cierra lo que el chat haya arrancado. Lo hace `vstack serve`
(`src/work/inbox/chat_clear.blood`) cuando acaba el turno, con `t3 thread send --fresh`, que vale para cualquier proveedor. Es el mismo
chat: la persona lo sigue viendo entero y los agentes que trabajan lo siguen despertando.

- **Con 150.000 tokens o más lo vacía él, sin que el modelo escriba nada.** Mira cada cinco segundos lo que ocupa cada chat que coordina.
  Hasta entonces, cada respuesta de `vstack` a ese chat lo dice en una línea `CONTEXT` (por stderr, para no romper un `--json`).
- **Lo que VeinStack tenía para el chat va en ese mismo mensaje** (`src/work/inbox/with_clean.blood`): respuestas del Inbox, decisiones del
  tablero y el resultado de un `vstack check`. Mientras un chat largo acaba su turno, esperan; así no gastan un turno del contexto largo.
  Si nadie lo vacía en 30 segundos, como cuando solo está abierta la ventana, salen solas.
- **Si no había nada, el mensaje pide una línea**: quién trabaja y qué se espera. T3 Code no deja pegar nada al próximo mensaje de la
  persona: el borrador y «Add to chat» viven en cada navegador, y el contexto de las MCP Apps solo lo leen Claude y Codex.
- **En lugar del traspaso va cómo acabaron sus últimos turnos**, hasta 6 KB leídos de la base de T3 Code, y el mensaje llega a 24 KB. Un
  traspaso anterior se repite una vez más y luego se quita.
- **Lo que antes no dejaba limpiar se dice en ese mensaje**: los temas que nadie anotó, lo que la persona dijo desde la última vez que se
  comprobó y que no hay normas. Se sigue diciendo hasta que se anota.
- **Las promesas y los recordatorios son notas** (`--kind open`, sin tarea), que el coordinador escribe al decirlas. Salen siempre enteras.
- **`vstack coordinate clean` sigue para cuando acaba un trabajo entero o lo pide la persona.** Con `--checked` lo deja pedido
  (`chat_clears`) y el primer mensaje lleva el traspaso. Con 80.000 o más y 50 minutos sin que nadie escriba, `vstack serve` se lo pide, una
  vez, antes de que su proveedor olvide lo leído, que es a la hora.
- **Espera** mientras siga el turno, haya un mensaje en cola, una pregunta abierta en el chat (T3 Code tomaría el envío como la
  respuesta), una del tablero hecha después de lo último que escribió la persona, o algo que el chat dejó en marcha. Si la persona
  escribe antes u otro chat coordina, no lo hace, y el siguiente `CONTEXT` dice por qué. Si T3 Code no sabe cuánto ocupa el chat, no hace nada.
- **El primer mensaje lo lleva todo**: el idioma de la persona, las normas, el tablero y las notas. Se escribe al enviarlo, no al pedirlo. No
  depende del proveedor ni de ganchos suyos.
- Si T3 Code está cerrado, espera. Si no se sabe si un envío llegó, lo busca en el chat antes de repetirlo, también lo que iba dentro.
- Sin un `vstack serve` que lo haga (`serve.autoStart: false`), `CONTEXT` pide `vstack coordinate clean`, y `--checked` imprime la llamada de
  T3 Code.

**La pregunta de un subagente de Claude es también una tarjeta** en el hilo que le dio el encargo, y ese hilo no gasta nada.

- `vstack question ask` por MCP apunta la pregunta y pide a T3 Code su tarjeta (`elicitation/create` de MCP). La llamada espera ahí,
  aunque sean horas, y devuelve la respuesta (`src/cli/commands/mcp.blood` y `mcp_card.blood`).
- La tarjeta solo tiene Approve y Decline. Sin opciones son sí y no. Con opciones, Approve elige la señalada y Decline pasa a la
  siguiente; tras la última, o si se descarta la tarjeta, la pregunta sigue en el Inbox.
- Vale la primera respuesta, de la tarjeta o del Inbox, y la otra se retira.
- Solo con `claude-code` y en un hilo con encargo: a Codex en acceso completo, T3 Code le contesta que sí sin enseñar nada. A los
  demás no se les pide ninguna tarjeta, y su pregunta solo se contesta en el Inbox.
- **Pi y Codex también esperan dentro de la llamada**, sin tarjeta (`patience_of`). Si su turno acabara ahí, T3 Code despertaría al hilo
  que dio el encargo. Pi espera lo que haga falta, porque cada señal de vida alarga su plazo de 60 segundos. Codex corta a los 300
  aunque las reciba, así que a los 240 se le contesta que nadie ha respondido. Su espera gasta algo de Codex, que mira la llamada cada
  medio minuto y vuelve a leer su chat; la de Pi no gasta nada.
- **Quien no espera más, o no se sabe cuánto espera** (Antigravity y cualquier otro), acaba su turno con una sola línea,
  `BLOCKED, waiting for APP-Q3`. Eso despierta una vez al hilo que dio el encargo, sin la pregunta. La respuesta va al chat del
  agente, que sigue desde ahí.
- Mientras espera, el servidor MCP bloquea `~/.veinstack/asking/.<pregunta>.lock`, y la respuesta del Inbox no se manda además al
  chat. Si ese proceso muere, Windows suelta el archivo y la respuesta va al chat.
- Si se para al agente, su pregunta se retira. Si se cierra T3 Code, sigue en el Inbox, y repetirla no crea otra.
- **El encargo dice qué se pregunta** (`brief_text.blood`): solo lo que es de la persona y no contestan el encargo, sus palabras ni el
  código. Es gusto o algo que se ve, el alcance, dinero, privacidad, publicar, lo que no se puede deshacer o algo contra lo que
  dijo. Lo técnico lo decide el agente y lo cuenta. Una revisión y un chat que hace su propia tarea no llevan esta regla.
- **La respuesta vuelve al coordinador en la frase de `RESULT`**, con las palabras de la persona: es lo único del informe que le llega
  al terminar el agente. Se le pide al agente al darle la respuesta, porque dicho solo en el encargo lo olvidaba, y sin ella el
  informe se rechaza.
- **El coordinador no contesta esas preguntas ni las repite** (`coordinate_text.blood`). `task deliver`, `task show` y
  `question list` le dicen lo que ya está contestado: cuando no lo encontraba, volvía a preguntarlo.

**Las preguntas van al Inbox.** Un chat resumido olvidó esa norma y nadie lo notó, así que ahora se comprueba.

- **Cada respuesta de `vstack` al coordinador acaba** con `Questions: only with question ask; N wait in the inbox`. Va por stderr o, por
  MCP, en un texto aparte.
- **VeinStack lee cómo acaba cada turno del coordinador** en la base de T3 Code (`src/work/inbox/chat_questions.blood`). Si pregunta algo
  y no lo puso en el Inbox, la siguiente respuesta se lo dice una vez y «Memory» lo cuenta. Si lo pone antes de que la persona escriba,
  deja de contar. Mientras nadie la conteste, el chat tampoco se vacía.
- **Se conoce por los signos**, así que vale para cualquier idioma que los use. No cuentan los títulos, las tablas, las citas ni el
  código, y nombrar una del Inbox (`APP-Q3`) es solo recordarla. Una pregunta retórica en un párrafo sí cuenta. Las que abre
  el propio T3 Code con botones no se leen.

«Memory» (`src/page/memory`) lo enseña y no deja editarlo: se cambia hablando con el coordinador. Las rutas están en
`src/board/server/memory_routes.blood`: `GET /api/memory?project=` y `POST /api/memory/clean` `{project, clean}`, con `whole` o
`asked`.

### Avisar al coordinador de otro proyecto

`vstack coordinator tell <proyecto> --text "…" [--task <CLAVE>]` encuentra el chat que coordina ese proyecto, se lo deja y contesta con el
nombre completo y el enlace, en una sola orden (`src/work/inbox/tells.blood` y `recipients.blood`).

- **Solo se envía cuando el nombre señala a un único proyecto.** Vale el nombre, y si ninguno se llama así, su carpeta o uno de sus
  repositorios, sin mirar mayúsculas. Un mensaje enviado no se puede recoger, así que nadie adivina.
- **Con una errata no se envía ni se guarda nada**: la respuesta trae el más parecido y el coordinador repite en el mismo turno. Un nombre
  bien escrito de un proyecto que no está en VeinStack parece una errata; por eso no se manda solo al más parecido.
- **Un prefijo solo no envía**: con una letra cambiada es el de otro proyecto. Con dos que se llaman igual salen los dos, y `--prefix` dice
  cuál; tiene que ser del que lleva ese nombre. Ya no se puede registrar un nombre que solo cambia en mayúsculas.
- **Al coordinador se le nombran los demás proyectos** en una línea al empezar, para que copie el nombre de ahí.
- **Solo escribe el chat que coordina.** Un agente con una tarea lo dice en su informe. El que lo recibe lee de qué proyecto y tarea viene,
  y que no es la persona ni le da permiso para nada.
- **Va con los demás mensajes del tablero** (`coordinator_messages`): espera con T3 Code cerrado, entra en el primer mensaje si el otro chat
  va a empezar limpio y se busca en el chat antes de cada intento. Las mismas palabras al mismo proyecto en una hora son el mismo mensaje.
- **Sin coordinador, o con su chat archivado o borrado, se abre uno** en la misma orden (`openings.blood`), con el modelo que T3 Code tenga
  por defecto. Gasta cuota, y la respuesta lo dice. El chat queda anotado como coordinador y su primer mensaje le pide que ejecute
  `vstack coordinate` y le da el aviso.
- **Se abre uno solo.** El aviso espera sin chat (`TO_OPEN`) y solo lo abre el más antiguo de los que esperan; los demás van detrás, al mismo.
  Si no se sabe si se abrió, se busca el aviso en todos los chats de T3 Code antes de repetir, y los demás no abren otro mientras tanto. Si
  alguien empieza a coordinar mientras se abre, se queda con el proyecto.
- **Si T3 Code no conoce la carpeta**, prueba con los otros repositorios del proyecto. Si no conoce ninguno, o rechaza el mensaje, lo dice, no
  deja nada pendiente y no reintenta. Nunca añade proyectos a T3 Code.
- `vstack coordinator withdraw <APP-M3>` retira el que espera, y `vstack coordinator told` enseña los últimos, de ida y de vuelta.
- **Se contesta sin escribir ningún nombre**: `vstack coordinator answer <APP-M3> --text "…"`, la orden que trae el propio mensaje. Va a quien
  coordine en ese momento el proyecto que preguntó, por la misma cola, y si nadie lo coordina se abre uno igual. Cada mensaje tiene una
  respuesta, y **a una respuesta no se contesta**, para que dos coordinadores no se queden hablando solos.
- **Con `--answer` se recuerda hasta que se conteste**: `vstack coordinate` dice a uno qué debe y al otro qué espera, también en el primer
  mensaje de un chat que empieza limpio. `withdraw` de uno que ya llegó deja de esperar su respuesta.
- **El tablero solo enseña lo importante que pide la persona** (P), con `--important`: en «Inbox», bajo sus preguntas y en los dos proyectos,
  solo hasta que se conteste (`src/page/inbox/inbox_tells.blood`). La respuesta y los demás mensajes no salen: ya los ve en el chat. Si no llegó, lo dice
  un día, o hasta que se envíe otra vez. No suma en lo que espera por ella.

La tabla `coordinator_tells` guarda a quién, qué, de qué tarea y cómo acabó, y `vstack task show` lo enseña. Quitar el otro proyecto no lo borra.

## Las ideas

«Ideas» (`src/page/ideas`) guarda lo que la persona apunta para luego, de un proyecto o de ninguno. No es la bandeja «Inbox», que son
preguntas de los agentes.

- **Ningún agente las lee** (P) hasta que la persona envía una. No hay orden de `vstack` ni herramienta de MCP que las dé, y ni los encargos
  ni un chat que empieza limpio las nombran. `coordinate.mjs` deja una escrita y mira que no salga en nada de lo que leen.
- **El Markdown se nota solo.** Una nota corta se cambia donde se lee. Si el texto lleva marcas (`vstack.view.note_face`), se lee compuesto
  y «Edit» enseña lo escrito.
- **Se guarda sola**: al dejar de escribir un momento y al salir. Cada cambio de texto lleva el que había (`was`): si otro lo cambió
  entretanto, el servidor lo rechaza y la persona elige con cuál se queda.
- **«Send to a thread…» la lleva al Meta Thread de un proyecto** (`src/work/inbox/ideas.blood`): sus palabras tal cual, lo que la persona
  añada y el encargo de hablarla con ella antes de hacer tareas. Sale como los demás mensajes del tablero, así que espera con T3 Code
  cerrado y, antes de cada intento, se mira si ya está en el chat. Enviarla no cambia su proyecto.
- **Llega una sola vez.** Quien envía dice con qué mensaje la vio por última vez (`last`): una segunda pulsación u otra ventana se rechazan.
- «Sent» dice cómo va. La que espera se puede retirar; la que ya llegó se rechaza, y «Back to Open» solo la devuelve a la lista.
- **De idea a tarea**: el mensaje lleva `--idea <id>`, que `vstack task add` guarda, y «Sent» enseña cada tarea con su estado.
- **Quitar un proyecto no quita sus ideas**: se quedan sin proyecto, y las enviadas a su chat vuelven a «Open». Las etiquetas van en
  minúsculas y con guiones (`vstack.domain.idea_tag`), y una deja de existir cuando no la lleva ninguna idea.
- En el móvil se entra por el menú lateral: la barra de abajo no la lleva (P).
- Se leen al entrar en la pantalla y al volver a la ventana; con alguna enviada, también al cambiar el tablero y mientras espera. Una que
  sigue a la vista no se entera por sí misma de lo escrito en el móvil.

Están en las tablas `ideas`, `idea_tags` e `idea_tasks`, y `ideas.message_id` es su mensaje de `coordinator_messages`. Las rutas, en
`src/board/server/idea_routes.blood`: `GET /api/ideas` y `POST /api/ideas/add`, `change`, `remove`, `send`, `unsend` y `reopen`. Todas
responden con la lista entera.

## Un proyecto con varios repositorios

El de `vstack init` es el **principal**. Los que están dentro de su carpeta son del proyecto por estar ahí; uno de fuera se nombra una vez
con `vstack project repo add <carpeta> [--name <nombre>]`, y `vstack project repo list` enseña cómo se llama cada uno y si es el principal,
está dentro o está fuera. `vstack project repo remove <nombre>` quita uno añadido así, sin borrar su carpeta ni lo que sus tareas hicieron.
Un repositorio es de un solo proyecto, y uno registrado aparte sigue siendo suyo aunque esté dentro de otro.

- `current_project` busca, por orden: `--project`, un proyecto registrado justo ahí, uno que lo nombró, el mismo remoto si solo hay uno, y
  el proyecto más cercano cuya carpeta lo contiene. Vale también desde un worktree o un submódulo.
- **Una tarea puede tocar varios** (P), como el back y el front. `--repo` en `task add` y `task set` dice cuáles; lo que un agente haga en
  otro sin que nadie lo previera se anota igual, si su informe nombra la carpeta.
- Las columnas de siempre de `attempts` son del primer repositorio del intento (`attempts.repository`, vacío si es el principal). Los demás
  van en `attempt_repositories`, cada uno con su worktree, su rama, su base y sus commits.
- Quien lee un intento pasa por `vstack.work.work_by_repository`, que da el trabajo de la tarea aparte por repositorio. La revisión, «ya en
  main» y la base de una reparación se preguntan en cada uno. Si la carpeta ya no está, se dice y no se lee otra.
- T3 Code solo sabe copiar el repositorio de su proyecto. En los demás el agente trabaja en la copia principal o, si otro escribe ahí, en
  `~/.veinstack/worktrees/<repositorio>/<INTENTO>`, que hace él con la orden de su encargo.
- Lo que dice `projects/<PREFIJO>.yaml` (rama, etapas) es del principal. Su bloque `try` vale para todos: «Try it» arranca juntas las
  partes de cada uno, como cuenta [Varios repositorios](environments.md#varios-repositorios). `vstack.board.Place` lleva sus checkouts.
- `GET /api/tasks/<KEY>/branch?repo=` da la rama en cada repositorio, y `repos` los que tocó. Uno de fuera solo se lee si el proyecto lo
  nombró o un intento suyo trabajó en él.
- En la página, nada de esto se ve con un solo repositorio. Con varios, `TaskView.repositories` lleva los nombres para tarjetas, tabla,
  backlog y filtro; Git los da con su nombre, si son de fuera (`outside`) y si ya no están (`missing`), y el elegido va junto al título.
- `vstack.page.changes` guarda una `Part` por repositorio de la tarea abierta. Cada una se lee aparte: si una falla, se dice encima de los
  cambios de las demás. Una nota en una línea dice `repositorio: ruta`, porque dos repositorios pueden tener la misma ruta.

## Los ajustes

La ruedita al pie de la barra lateral, y del cajón en el móvil, abre «Settings» (`src/page/settings`): la lista de apartados, por grupos, y al
lado el elegido. Donde no caben los dos, primero la lista y luego el apartado, que tiene su dirección (`tab`).

Un apartado nuevo es una variante de `settings.Part`, su sitio en `groups`, sus textos en `about` y lo que se ajusta en
`settings_page.settings_of`. La lista, el móvil, la dirección y el teclado salen de ahí. El primero, «Appearance», tiene los colores,
la densidad y las esquinas: se guardan en cada aparato con `Ask.Keep`, no en el servidor, así que la pantalla no necesita el
tablero y se abre también mientras no carga.

## Las políticas y los modelos

«Policies» (`src/page/policies`) y «Models» (`src/page/models`) cambian ajustes que no ejecutan nada, así que valen también
desde el móvil. Las rutas están en `src/board/server/way_routes.blood`, con la misma protección que las demás que escriben:

| Ruta | Qué da |
|---|---|
| `GET /api/reviews?project=` | Cuándo se revisa: `{project, own, everyProject}`, con `null` donde nadie ha dicho nada |
| `POST /api/reviews/change` `{project, reviews}` | Lo cambia. `project: null` es para todos los proyectos y `reviews: null` lo quita |
| `GET /api/models` | `{providers}`: lo gastado de cada suscripción encendida en T3 Code y lo que se guarda la persona |
| `POST /api/models/keep` `{provider, keep}` | Cambia lo que se guarda, en tanto por ciento |
| `GET /api/tasks/<TAREA>/sorting` | Cómo se clasificó, qué dijo la persona, qué revisión vale (`review`) y cuál valdría sin la suya (`above`) |
| `POST /api/tasks/<TAREA>/sorting/change` `{field, value}` | Cambia `reviews`, `workKind` o `size`; `null` lo quita |

Cada cambio contesta con todo como queda. La página lo enseña antes de la respuesta y vuelve atrás si falla
(`vstack.page.held`).

## Los componentes

Los que no saben nada de VeinStack (botones, campos, diálogos, tablas, desplazamiento, visor de registros, visor de
cambios, tema) van en un paquete propio que solo depende de `pkg/ui`. Así se podrán sacar a una biblioteca, quizá como
segundo lenguaje de Eskais UI (P). De momento solo quedan listos: ni biblioteca, ni repositorio, ni publicación. El
paquete es [`src/kit`](../src/kit/README.md), que dice qué hay y qué falta por mover.

- No nombran tareas, intentos ni ningún tipo de `vstack.*`; reciben texto y datos, y valen para cualquier mensaje.
- Se llaman como en Eskais UI cuando son lo mismo, y toman de su tema los colores, las esquinas y la densidad.
- Cada uno lleva sus pruebas y no trae textos fijos: los pone quien lo usa.

## Miles de tareas

La página y la ventana preguntan cada segundo; un teléfono, cada cinco. Una pregunta sin novedades no cuesta casi nada, y un
cambio trae solo lo que cambió.

- La tabla `task_changes` numera los cambios de cada tarea, con disparadores en todo lo que se ve de ella. `BoardCache`
  relee de la base solo las tareas cambiadas.
- `GET /api/board?changes=1` manda el tablero entero la primera vez, con las tareas cerradas en breve (`TaskView.brief`).
  Después, a quien dice su `ETag`, contesta 304 o **226** con las tareas que cambiaron y, si cambió, el orden. Si el
  servidor ya no recuerda ese `ETag`, vuelve a mandarlo entero. `GET /api/board`, sin más, sigue como estaba.
- Una tarea en breve se pide entera al abrirla: `GET /api/tasks/<TAREA>`.
- La telemetría se pide con su pantalla a la vista: `GET /api/telemetry?project=`. No lee cada registro de uso: la tabla
  `usage_groups` los guarda ya sumados por intento, día, modelo y clase de coste. Un disparador apunta en `usage_stale` de quién
  cambió algo, y lo de esos se lee de sus registros hasta que el siguiente `sync` lo vuelve a sumar (`add_up_usage`).
- **La primera respuesta no espera a git ni a GitHub**, que tardan segundos, y más con la red mal. Sale sin el sitio del código y con
  `"locating": true`: la página enseña las tarjetas, pone «—» en el número de cada etapa y no filtra por ellas. El servidor lo lee
  después de contestar (`read_codes`), y la siguiente pregunta lo trae. Quien pide `/api/board` sin `changes` sí espera.
- Abrir una tarea tampoco los espera: si el tablero aún no tiene el sitio del código, la tarea sale sin él y la página la pide otra
  vez cuando llega.
- **La ventana pide el tablero antes de existir** (`Feed.first_read`): se lee mientras Windows prepara la tarjeta gráfica. Si la
  pantalla cuelga de una tarjeta distinta de la que dibuja, `src/desktop/warm.blood` carga su controlador a la vez, no después.
- Durante cuatro segundos, si la base no se ha movido, el 304 no mira nada más. Git, GitHub y T3 Code se miran después.
- La página guarda ya leídos los tableros de seis proyectos (`src/page/shell/shelf.blood`), y volver a uno es inmediato.

## Git al abrirlo

- La lista de commits no trae las líneas cambiadas: `GET /api/git/log?stats=0`. Se piden al desplegar un commit.
- El árbol de ficheros de un commit se pide solo con su página abierta: `GET /api/git/tree`. No cambia nunca.
- Los padres y las fechas salen del `commit-graph` de git cuando existe, y si no, de los commits.
- Las carpetas con repositorios se recuerdan un minuto; `repos?refresh=1` las busca de nuevo.
- Un repositorio con una opción que VeinStack no sabe leer lo contesta `git.exe`: igual de bien, más despacio.
- Los parches y sus recuentos son los de `git diff`, letra a letra: `git_steps` sigue sus reglas, aunque a veces quite y ponga
  alguna línea de más. El resaltado dentro de una línea usa su propio comparador.

## El uso y su coste

Cada diez minutos, y al acabar un intento, se leen los turnos de T3 Code y las sesiones de Pi.

- De Pi se leen solo los ficheros que cambiaron. `pi_sessions` guarda de cada uno su tamaño, su fecha, el hilo que lo lleva
  y lo que contenía. Lo comparten todos los procesos.
- Se escribe en transacciones de 500 sentencias como mucho: ningún comando espera a que acabe la pasada, y una primera
  lectura cortada a medias sigue donde estaba.
- Un turno es del intento que estaba abierto en su hilo **cuando el turno terminó**.
  Si ninguno lo estaba, es del último que estuvo abierto mientras duró: un agente que cierra su propio intento lo hace
  antes de acabar su turno.
- Los precios vienen de LiteLLM, de OpenRouter y de la política, por ese orden. El catálogo de OpenRouter se renueva cada
  día y un modelo se encuentra en él por su nombre, sin lista a mano. Lo que ya está guardado se vuelve a valorar en
  cada pasada.
- Lo que el proveedor no cuenta queda en «desconocido», nunca en cero.

## Dónde está el espacio del disco

`vstack disk`, `disk map` y `disk moved` contestan con lo que ya sabe un motor (`vstack.disk`) que lleva `vstack serve`,
y nunca leen el disco para contestar. Está apagado hasta que la persona lo enciende con `vstack disk watch on`. El motor
no borra nada: eso es de «Liberar lo seguro», más abajo.

1. **Una pasada completa**, con dos tareas y la prioridad más baja: cualquier otro programa va antes. Lista cada carpeta
   por su número de NTFS, sin abrir ficheros, y cuenta lo que ocupan de verdad en el disco.
2. **Un fichero con varios nombres cuenta una vez**, y un enlace o una unión no se sigue nunca.
3. **Después, solo lo que cambió.** Cada 15 segundos lee el diario de cambios de NTFS, vuelve a listar solo las carpetas
   tocadas y sube la diferencia por las que las contienen. Lee el diario también durante la pasada.
4. **Se repite la pasada** cada semana, si se perdió un trozo del diario o si las carpetas y el espacio libre se separan
   más de 2 GB. Mientras, sigue valiendo lo de antes, con su hora. Al acabar compara las dos, y así el historial sabe
   también lo que cambió sin que nadie mirara.

Nada de esto necesita ser administrador. Lo que depende de Windows está en `platform/windows.blood`; Linux y macOS serán
otra capa de `DiskSystem`: listar, seguir los cambios, el espacio libre y quién usa una carpeta.

Lo guarda en `~/.veinstack/disk`, que se puede borrar entero con el motor apagado:

- El árbol son tres ficheros por disco, unos 80 MB para un millón de carpetas. Van fuera de la base para no engordar sus
  copias, y se escriben según se lee, así que la memoria no crece con el número de carpetas.
- `split`, junto al árbol: de qué es cada carpeta de 100 MB o más (compilación, paquetes, cachés, worktrees, temporales,
  programas, WSL y Docker, Windows y lo demás). Lo dice el nombre y el sitio de cada carpeta, y las pequeñas son de lo que
  diga el suyo. Se calcula al acabar cada pasada y, mientras algo cambia, cada 5 minutos.
- `history.db`: el espacio libre, y cada carpeta que cambió 100 MB o más, por horas durante 49 horas y por días
  durante 90 días.

Medido el 2026-12-30 en C: (1,9 TB, 9,7 millones de ficheros, 1,06 millones de carpetas), solo leyendo y con otros
agentes trabajando. El prototipo en C solo sirvió para comparar:

| Qué | Antes, en Python | Prototipo en C | Motor en Blood |
|---|---|---|---|
| Pasada con prioridad normal y 4 tareas | 204 s | 103 s. Junto al motor: 78 y 58 s | 102 y 63 s |
| Pasada como la hace `vstack serve` | — | 323 s | 209 s, y 4 y 7 min dentro del servidor. Con el PC al 100 % por otros programas, 17 min |
| Procesador de una pasada | — | 119–166 s | 114–150 s |
| Memoria máxima | — | 42–49 MB | 22 MB, y 35 MB reservados |
| Seguir los cambios | — | 0,6 % de un núcleo | 0,33 % de un núcleo, con 47.000 cambios en 76 s. El servidor entero, 0,34 y 0,55 % |
| Ponerse al día | — | 2,5 s con 100.000 cambios | 0,1 s con 155.401 de crear; 2,0 s con 86.032 de borrar |
| Contestar `disk map` | — | — | 50–80 ms |

El Python y los 103 y 323 s del prototipo son de horas antes, con otro estado del disco. De tú a tú, uno detrás del
otro, solo se midieron los 78 y 58 s de C y los 102 y 63 s de Blood: Blood tarda entre un 8 y un 31 % más y usa la mitad
de memoria.

La pantalla «Disk» pide un solo informe (`/api/disk`) con lo libre, el reparto, una carpeta del mapa con lo que hay dentro
de las grandes, el historial y lo que se movió. Lo que ocupa cada proyecto va aparte (`/api/disk/projects`) y solo se pide
al mirarlo: suma el repositorio, sus worktrees y las carpetas de sus chats de T3 Code, cada carpeta una vez. La página
pregunta cada 15 segundos, y cada 2 mientras dura la primera pasada. La ventana contesta ella misma con los ficheros del
motor; quien vigila es siempre `vstack serve`.

**Poco espacio.** Por debajo de 50 GB libres (`vstack disk watch --warn-under <GB>`, 0 para nunca) todas las pantallas
llevan un triángulo en «Disk», y en el móvil también en el botón del menú. La página pregunta a `/api/disk/low` cada
30 segundos y al volver a verse. Se dice en voz alta una vez, y otra solo después de haber recuperado 10 GB.

**Baja deprisa.** Lo mismo si se pierden 20 GB en una hora, o si al ritmo de esa hora se acaba en menos de 6 h
(`--warn-drop <GB>`, 0 para ninguna de las dos), aunque quede de sobra; entonces no habla del límite. Compara con el historial, así que solo se sabe con la vigilancia encendida. Si además queda poco, se
dice que queda poco, y se vuelve a decir en voz alta.

- Lo libre se pregunta a Windows, así que avisa aunque nadie vigile el disco. Entonces no sabe qué carpeta creció. Un
  disco más pequeño que el límite no avisa nunca.
- El tiempo que explica es el más corto, de una hora, un día o una semana, en el que se empezó con espacio de sobra.
- La carpeta es la más profunda que explica más de la mitad de lo perdido, o la que más creció por sí misma si ninguna llega.
- De quién es lo dice `vstack.boarddata`: el intento o el chat de T3 Code cuyo worktree la contiene, el más interior; entre
  varios chats en la misma carpeta, el que trabaja y después el último que habló. Un chat sin worktree propio no se
  puede reconocer por la carpeta. El motor no sabe nada de tareas.
- `vstack disk` y `vstack status` dicen lo mismo en una línea, y `vstack disk --json` en `low`; por MCP, con las mismas órdenes.

La persona cambia las tres cosas en la pantalla, con «Warnings» (`POST /api/disk/warnings`, los mismos ficheros que las
órdenes, así que `vstack disk watch` dice lo mismo), y la franja del aviso lleva a «Free up space».

**Qué más se hace** lo elige la persona, ahí o con `vstack disk watch --when-low`: `notice`, lo de fábrica, solo avisa; `coordinator`
escribe al chat que coordina el proyecto dueño de la carpeta; `thread` abre un chat de T3 Code que lo mira. A los dos se les
pide que no borren, muevan ni paren nada.

- Lo hace `vstack serve`, que mira cada minuto. Una vez por aviso, y otra si pasa de bajar deprisa a quedar poco. Vuelve a ser
  noticia con 10 GB por encima del límite, o cuando lo perdido en una hora baja de la mitad de lo elegido y faltan más de 12 h para que se acabe.
- Lo hecho está en `~/.veinstack/disk/reacted.json`, escrito antes de enviar: ni un reinicio ni un corte repiten un mensaje.
  Con T3 Code cerrado prueba cada 5 minutos mientras dure el aviso. Un chat que quizá se abrió no se abre otra vez.
- La dueña es la del intento que trabaja en la carpeta, o la que la tiene en su repositorio o en un worktree. Si no es de ninguna,
  no hay coordinador al que avisar, y `vstack disk watch` lo dice; el chat se abre en el proyecto cuyo coordinador trabajó el último.

Medido el 2026-12-30 con el servidor de verdad y un disco inventado de 1,3 millones de carpetas: 43 ms el primer informe y
4 ms los siguientes, 20 KB cada uno; entre 31 y 62 ms una carpeta con miles dentro. En Chrome, de pulsar «Disk» a ver el
mapa pasan 30–43 ms. Calcular `split` cuesta 113–130 ms y 21 MB.

Lo que no sabe:

- Al volver a leer una carpeta no se ve cuál de los nombres de un fichero es el contado. Lo compartido queda como estaba
  hasta la pasada siguiente.
- Entre dos pasadas, un fichero con varios nombres puede contar en otra carpeta. Eso no es un cambio: el historial compara
  también con todos los nombres contados y dice el menor de los dos, así que puede quedarse corto, pero no inventa.
- NTFS solo apunta el tamaño de un fichero cuando se cierra: uno que crece abierto se ve al cerrarlo.
- El diario de un disco con mucho movimiento guarda pocos minutos. Si `vstack serve` está parado más que eso, hay otra pasada.
- Las carpetas sin permiso, y lo que el disco guarda para sí, salen aparte en `vstack disk`, no se esconden.

### Liberar lo seguro

«Free up space» en la pantalla «Disk», `vstack disk free` y `vstack disk delete` ofrecen lo que se puede borrar sin perder
nada: copias que dejaron los agentes, compilaciones y paquetes de una copia o de un proyecto, cachés de paquetes, cachés
de aplicaciones y Temp.
Lo mira `vstack.boarddata` (`free/`) con lo que sabe de carpetas `vstack.disk` (`free/`) y lo que git dice de una copia
(`vstack.git`, `losses`), leído de sus ficheros, sin `git.exe`.

**Nada va marcado y nada se borra sin que la persona lo marque y lo confirme.** El servidor recibe identificadores de lo
que él mismo encontró, nunca una ruta. `vstack disk delete` pregunta en un terminal y no tiene opción para saltárselo. A
un agente, por MCP o por la consola, le deja la petición en la pantalla y no borra: la persona la marca allí.

Una carpeta no sale nunca si:

- tiene commits que no están en su remoto, algo en `git stash` o cambios sin guardar;
- git ignora en ella algo que no se rehace. Solo se rehacen las carpetas de una lista corta, y los paquetes si al lado
  está el fichero que dice cuáles son. `out`, `dist` y `build` no están en la lista, y `.env`, vídeos, voces, partidas y
  claves no se dan nunca por rehacibles, estén donde estén;
- la usa un chat de T3 Code sin archivar, una tarea abierta, una app en prueba o un programa que se ejecuta desde ella;
- algo de ella se creó o cambió en los últimos 2 días. Para las cachés de paquetes, que se rehacen solas, basta 1 hora;
- git no contesta. Si no contestan T3 Code o Windows no se ofrece nada de nada.

**Orden al borrar cada cosa:** volver a preguntarlo todo, cambiarle el nombre a `.vstack-going-…` en su misma carpeta,
volver a preguntar con el nombre nuevo y, solo entonces, borrar. Un enlace o una unión se quita sin entrar en él. Si algo
se opone después del cambio de nombre, recupera el suyo y se dice por qué. Si el PC se apaga a medias, el diario
`going.jsonl` sabe qué era y la próxima vez sale como «a medio borrar».

**Aplicaciones** (`free/apps.blood`): Chrome, Edge, Discord, VS Code y los shaders de DirectX y NVIDIA. De cada una solo
se conocen las carpetas que rehace sola, por su nombre: contraseñas, historial, sesiones y datos de páginas no están en la
lista. Una aplicación es un grupo entero, y se queda mientras haya un programa con su nombre en marcha. Los shaders se
quedan mientras corra un juego de Steam. Como todo lo demás, se vuelve a preguntar antes y después del cambio de nombre.

**Lo que tiene su propia herramienta no se marca ni lo borra VeinStack** (`disk/tools/programs.blood`): los programas del
registro de Windows, los juegos de Steam con su último uso (`LastPlayed` de su `appmanifest`) y lo que deja Windows
Update. `GET /api/disk/tools` lo lee al abrir la pantalla; `vstack disk programs` lo dice en la consola.
`POST /api/disk/tools/uninstall` recibe un identificador, vuelve a leer la lista y abre el desinstalador que Windows tiene
apuntado, nunca una orden que llegue de fuera. Solo desde este PC: a un móvil contesta 403. La página pregunta antes,
porque algunos desinstaladores empiezan a borrar nada más abrirse.

En `~/.veinstack/disk`: `free.json` es lo que se encontró, que vale 15 minutos; `free-asked.json`, lo que pide un agente;
`freed.jsonl`, lo borrado con lo que lo devuelve (para una copia, su `git worktree add` completo), que se ve en
«What was deleted» y con `vstack disk deleted`. Las ramas no se tocan. Va una cosa detrás de otra y un solo proceso a la
vez.

**Contestar nunca espera a un repaso.** `vstack disk free`, también por MCP, dice la última lista y de cuándo es. Si tiene
más de 15 minutos, no la hay o se pide `--again`, arranca el repaso en otro proceso, fuera del grupo con el que T3 Code
cierra a un agente, y cortar a quien pregunta no lo corta. El tablero lo hace en su propio proceso. Todos comparten los
ficheros de `~/.veinstack/disk`:

- quien repasa o borra tiene el cerrojo `free`, así que hay un solo repaso para todos. Windows lo suelta si el proceso
  muere: la lista de antes sigue y la siguiente pregunta arranca otro;
- `free-doing.json` dice por dónde va, y solo vale mientras ese cerrojo está cogido;
- quien va a borrar coge antes `free-wanted`. El repaso lo mira cada cuarto de segundo, también dentro de una carpeta
  grande, y se va sin escribir nada.

Un corte en el primer segundo, antes de que Windows cree el proceso, puede dejar el repaso sin empezar; lo arranca la
siguiente pregunta.

Lo que no sabe:

- Un programa que tiene abierto un fichero de una carpeta sin ejecutarse desde ella solo se nota al cambiarle el nombre o
  al borrar: entonces Windows se niega y la carpeta se queda.
- pnpm enlaza el mismo fichero en varios sitios. Borrar uno de ellos libera menos de lo que dice la pantalla.
- Lo que ocupa una copia que se queda solo se sabe con el disco vigilado.
- El último uso de un programa que no es de Steam, y el tamaño de los que no lo dejan escrito en el registro: «—».
- Lo que ocupa `WinSxS`, que solo mide un administrador. Los juegos de Epic y las aplicaciones de la Microsoft Store no
  salen.

### Mirar antes

En «Free up space», bajo «Look first», la persona ve los ficheros de más de 1 GB y lo que hay en la Papelera. VeinStack no
dice que nada de esto sea seguro, y nada viene marcado.

- **Ficheros enormes.** Se buscan solo en las carpetas cuyos ficheros suman 1 GB según el motor (`disk/free/huge.blood`),
  así que hace falta que el disco se haya leído. No salen los de Windows y los programas, los de `.git`, los discos de WSL y
  Docker ni lo privado de VeinStack, T3 Code y `.ssh`.
- **A la Papelera**, con la función de Windows (`disk/free/bin.blood`). Antes se comprueba que el fichero sea el mismo que
  se listó y que quepa: si la Papelera del disco está apagada, no le cabe o la ruta pasa de 259, Windows lo borraría para
  siempre, así que se queda y se dice por qué. Después se comprueba que la Papelera lo tenga.
- **Vaciarla** es otra confirmación y borra solo lo que se listó, por sus identificadores: lo que llega después se queda.
- El borrado de «lo seguro» no acepta nada de estos dos grupos, y un agente no puede pedirlos: no salen en
  `vstack disk free`.

### Mirar primero

Lo que quizá haga falta sale aparte, en «Look first», y solo va a la Papelera: nada de ello está entre lo que `vstack disk
delete` admite. Con lo que se ocupa hasta vaciarla, tiene su propio botón y su propia pregunta.

- **Old downloads**: lo que lleva más de 90 días en `%USERPROFILE%\Downloads` y ocupa más de 50 MB. Se dice si el programa de
  un instalador ya está en el PC (el registro de Windows) o si al lado de un comprimido está su carpeta.
- **Duplicates**: ficheros de más de 50 MB iguales byte a byte, también en los proyectos. **Nunca se dice cuál sobra.** El
  último de cada grupo no se puede marcar, el servidor rechaza la petición si entran todos (`last_one`) y, antes de mover cada uno, se
  vuelve a comparar con otro que se queda. Dos nombres del mismo fichero no son un duplicado. Lo que solo está en la nube no
  se lee, para no descargarlo.
- **Render frames**: carpetas con 100 o más imágenes numeradas. Se busca su nombre en los ficheros de texto de alrededor: si
  alguno la nombra, se dice cuál, con el color de aviso. No es segura nunca, tampoco cuando nadie la nombra, y se vuelve a
  buscar antes de moverla. Se dice si un vídeo cercano tiene los mismos fotogramas.
- **Loose folders**: las de `.t3\scratch` y las que están en la raíz del disco, fuera de proyectos, de Windows, de los programas y
  del `PATH`, con las mismas preguntas que una copia sobre quién la usa.

**Sacar lo único de una copia.** Una copia que solo se queda por lo que git no tiene lleva «Move them out…». Tras la pregunta,
eso va a `%USERPROFILE%\Moved out of copies\<copia>`, cada cosa en el sitio que tenía y sin escribir encima de nada. Después se
vuelve a preguntar todo sobre la copia, y solo si ya no le queda nada pasa a poder marcarse. No se usa Documentos porque
puede subirse a la nube, y entre lo sacado suele ir un `.env`.

Lo mira `look_through.blood` con `walking`, `same`, `naming`, `film`, `downloads`, `scattered` y `lift` de `vstack.disk`. Las huellas de los
ficheros grandes se guardan en `disk/sums.json`, con su tamaño y su fecha, para no leerlos otra vez.

Lo que no sabe:

- Una carpeta de Descargas que está en otro sitio no se encuentra.
- Un programa que forma el nombre de la carpeta de fotogramas por partes no se ve al buscarlo.

## Cambios grandes

La lista de ficheros llega entera y el parche de cada uno se pide al verlo, sin el tope de 2 MB o 300 ficheros
heredado de la versión en TypeScript.

- `/api/git/commit`, `compare` y `worktree` siguen contestando igual. Con `patches=first` dan todos los ficheros con
  sus líneas, los primeros 256 KB de parches y una marca por fichero que cambia cuando cambia su contenido.
- `/api/git/patch` da los parches de los ficheros que se le nombran: hasta 64, y hasta 1 MB. Un fichero que no cabe se
  sigue pidiendo desde `at`, donde dijo `next`.
- `vstack.page.diff` anota la caja en la que se dibujó; tras cada fotograma, `Feed.turn` pide lo que está a dos
  pantallas por delante y una por detrás, con dos peticiones a la vez como mucho. Lo que falla se queda en su sitio con
  «Retry».
- Un fichero sin cargar ocupa lo que dicen sus líneas. Al llegar, la vista se queda donde estaba.
- Desde 60.000 filas se sueltan los ficheros más lejanos, hasta dejar 40.000.
- Los ficheros sin seguimiento se siguen cortando en 2.000, con su aviso.
