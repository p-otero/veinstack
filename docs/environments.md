# Entornos por tarea: direcciones, `.env` y «Try it»

**Diseño aprobado por Pablo el 24-12-2026; motor, órdenes, HTTP y pantallas construidos.** Las 27 pantallas aprobadas (P)
viven en nf-stack, en la rama `feat/task-environment-screens-design`, en `docs/blood-port/screens.md`. Las del proyecto están en
`src/page/project` y la pestaña `Try it` de la tarea en `src/page/trial`. Lo pedido por Pablo va marcado con (P).

**Aprobado y construido el 25-12-2026:** las bases en Docker o en un servidor remoto, los servicios del proyecto, la
pestaña «Services» y la lista completa de pasos.

## Qué cumple

- VeinStack da a cada tarea o worktree su dirección, y dos a la vez no se pisan (P).
- No obliga a instalar nf-ports ni nada en el proyecto (P). VeinStack no ejecuta nf-ports ni portless.
- Gestiona los `.env`: los mismos para todos los worktrees, o editados en uno (P).
- Una tarea es una app y, normalmente, un worktree (P). La app puede tener partes, como web y API, que arrancan y paran
  juntas.

## La pieza central: el entorno

Un **entorno** es un worktree con lo que necesita para funcionar. VeinStack lo prepara la primera vez que alguien lo
mira, lo usa (`vstack env`, `vstack run`) o arranca su app, y lo conserva mientras exista el worktree.

| Parte | Qué es | Dónde se guarda |
|---|---|---|
| Nombre y puertos | `tdw-005`, y un puerto fijo por parte | `~/.veinstack/environments/index.json` |
| Cambios de `.env` | Las claves que cambian solo en ese worktree | `~/.veinstack/environments/<id>.json` |
| `.env` final | Los valores comunes, los cambios y las direcciones | En el worktree |
| Cómo arranca | Partes, orden y preparación | Detectado en la rama; se corrige en `~/.veinstack/projects/<PREFIJO>.yaml` |
| La app en marcha | Estado y registros | `~/.veinstack/try/<TAREA>/` |
| Su base propia, si la tiene | Un contenedor y sus volúmenes, o un fichero SQLite | Docker; apuntada en `~/.veinstack/environments/databases.json` |

Cuando la carpeta de un worktree desaparece, VeinStack libera su nombre, sus puertos y sus cambios la siguiente vez que
mira. Si falta también el checkout principal (un disco sin conectar), no toca nada.

## Direcciones: un nombre por tarea, sin proxy

```text
tarea TDW-005   web  http://tdw-005.localhost:4311     api  http://tdw-005.localhost:4310
tarea TDW-006   web  http://tdw-006.localhost:4321     api  http://tdw-006.localhost:4320
```

- El navegador lleva cualquier nombre `.localhost` a este PC sin instalar nada: ni proxy, ni certificado, ni
  administrador.
- El nombre hace falta. El navegador comparte las cookies entre puertos: con `localhost` a secas, entrar en una rama
  cierra la sesión de la otra. Comprobado en Chrome.
- La web y la API de una tarea comparten nombre, así que la cookie de sesión llega a las dos.
- Vite (comprobado con la 8.3.8) y Next.js (leído en su código) aceptan estos nombres sin configurar nada.
- Node no resuelve `.localhost` en Windows (comprobado). Entre servidores se usa `127.0.0.1` y el mismo puerto.

**El nombre** es el de la tarea; sin tarea, el de la rama; sin rama, el de la carpeta. Solo lleva minúsculas, cifras y
guiones, con 48 caracteres como mucho.

- El checkout principal se llama como el proyecto: por él pasan muchas tareas, y su dirección no debe cambiar con cada una.
- La primera tarea de un worktree le da el nombre; otra que venga después no lo cambia.
- Si dos coinciden, el primero se lo queda y el segundo añade su proyecto (`main-tdw`) y, si hace falta, un número.

**Los puertos** van en bloques de diez por worktree, de 4310 a 9999, saltando los de VeinStack, los que Chrome no abre y
los de programas conocidos. Se reservan con un bloqueo, así que dos a la vez no reciben el mismo. No cambian entre
arranques; solo si otro programa ocupa uno al arrancar, VeinStack da otro a esa parte y rehace el `.env`.

**Cómo recibe cada parte su puerto:** la variable `PORT`, o la que diga `portEnv`; el argumento de su herramienta si no
hace caso de la variable, como Vite; o `{port}` escrito en la orden. VeinStack comprueba que escucha ahí. Si a los 30
segundos escucha en otro, la app falla con `wrong_port` y dice en cuál.

**Puerto fijo.** Un acceso con Google o similar exige una dirección registrada. Con `port: 3000` en una parte, lo tiene
el worktree que elija la persona y se abre en `http://localhost:3000`; los demás usan el suyo (P). Es de todo el PC: un
solo worktree cada vez, también entre proyectos. Toda su app pasa a `localhost`, para que la sesión llegue a sus partes.

## `.env`: comunes y por worktree

Cuatro capas; cada una pisa a la anterior:

1. Lo que trae la rama en git.
2. **Comunes:** los `.env` del checkout principal, que se editan desde VeinStack (P). No hay un almacén nuevo.
3. **De este worktree:** solo las claves que cambian.
4. **De VeinStack:** puertos y direcciones.

- VeinStack escribe el resultado en el worktree, con los nombres de fichero del proyecto y en cada carpeta que los use.
  Así lo usan también los tests y el agente.
- Solo escribe si git ignora ese fichero. Si no, da los valores a los programas que arranca y lo dice (`not_ignored`).
- Nunca pisa un fichero que no escribió: compara, y las diferencias pasan a ser cambios de ese worktree. La pantalla las
  enseña hasta que la persona dice que las ha visto.
- Al editar se elige **solo este worktree** o **todos**. «Todos» cambia el checkout principal, conserva comentarios,
  orden y formato, y rehace los demás. Los worktrees con la app en marcha quedan marcados: hay que reiniciar para que lo
  reciba, y VeinStack no reinicia solo (P).
- **Clave que falta:** está en `.env.example` y nadie le ha dado valor. VeinStack la pide antes de arrancar. Se guarda
  solo en ese worktree, salvo que se elija «todos» (P).
- Las escrituras son atómicas.

**Lo que pone VeinStack.** Si un valor del proyecto lleva la dirección local de una parte (`http://localhost:3001`),
VeinStack la cambia por la de ese worktree. No toca la de otro programa, como una base de datos. `try.keep` nombra las
claves que debe dejar como están. También hay plantillas:

| Plantilla | Qué pone |
|---|---|
| `{url:api}` | La dirección de esa parte; en el móvil, la del móvil |
| `{port:api}` | Su puerto |
| `{port}` | El de la propia parte |
| `{host}` | El nombre, sin puerto: `tdw-005.localhost` |
| `{task}` | `tdw_005`, que vale como prefijo de lo que una tarea guarda en un servicio común |
| `{branch}` | La rama, tal cual |

Una plantilla para «todos» se guarda en la configuración del proyecto (`try`), porque en el `.env` del checkout
principal sería un texto sin sentido para quien no use VeinStack.

**Los valores no salen:** ni en errores, ni en el tablero, ni en el móvil, que solo recibe nombres. En el PC llegan
tapados, y se piden de uno en uno. VeinStack los tapa también en los registros de la app, salvo los muy cortos.

## La app y sus partes

VeinStack busca en la rama, por este orden: los scripts con vista previa de `t3.json`, los espacios de trabajo y el
`package.json`. Con varias partes en los espacios de trabajo, mandan ellas. La API arranca antes que la web. Un script
que lanza nf-ports o portless no cuenta. De `nfp.json` solo lee sus correcciones.

Lo que no acierte se corrige desde la pantalla del proyecto, que solo toca el bloque `try` del fichero:

```yaml
try:
  name: Tienda
  install: true                   # false: VeinStack no instala los paquetes
  prepare:                        # órdenes antes de cada arranque
    - command: npm run build:shared
      folder: packages/shared
  parts:
    - name: web                   # corrige la parte con ese nombre o carpeta, o añade otra
      kind: web                   # web, api o desktop
      folder: apps/web
      command: npx vite --port {port}
      url: /admin                 # ruta que se abre
      ready: /health              # se espera un 2xx o 3xx; sin esto vale cualquier respuesta
      port: 3000                  # puerto fijo
      portEnv: WEB_PORT           # variable, si no es PORT
      env: { VITE_API_URL: "{url:api}" }
    - name: docs
      skip: true
  order: [api, web]
  env: { REDIS_PREFIX: "{task}:" }
  keep: [PUBLIC_SITE_URL]
  database: { … }                 # ver «La base de datos y las migraciones»
  services: { … }                 # ver «Los servicios del proyecto»
```

**Aviso:** solo VeinStack entiende `try`. NF, la versión en TypeScript, rechaza las claves que no conoce, así que escribirla
mientras se usan las dos rompe la segunda.

**Preparación.** VeinStack instala los paquetes si hay un fichero de versiones en git y faltan o ha cambiado. Uno que no
está en git no cuenta: lo acaba de crear la propia instalación. Las demás órdenes las escribe la persona y corren en
cada arranque.

### Varios repositorios

Un proyecto tiene los repositorios que están dentro de su carpeta y los que se añaden con
`vstack project repo add <carpeta> [--name <nombre>]`. `vstack project repo list` dice cómo se llama cada uno y si es el principal, está
dentro o está fuera; `vstack project repo remove <nombre>` quita uno añadido así sin borrar su carpeta ni lo que sus tareas hicieron. Una
tarea que toca varios, como el back y el front, los nombra con `--repo <nombre>` (repetible) en `vstack task add` o `vstack task set`.

Una tarea de un proyecto con varios repositorios es **un solo entorno**: un nombre, un bloque de
puertos y un arranque, así que la cookie de sesión llega al back y al front (P). No hay una ficha por repositorio: el
bloque `try` del proyecto dice de cuál es cada cosa.

```yaml
try:
  prepare: [{ command: npm run codegen, repository: front }]
  parts:
    - { name: api, repository: back, command: ./gradlew bootRun }
    - { name: web, repository: front, folder: apps/web, env: { VITE_API_URL: "{url:api}" } }
  database: { repository: back, variable: DATABASE_URL, migratesOnStart: api }
  repositories:
    front: { branch: develop }    # de dónde sale si la tarea no lo toca
```

- **Detección:** VeinStack mira cada repositorio en su worktree y junta las partes, la API antes que la web. Dos con el
  mismo nombre llevan el de su repositorio. Lo que no dice `repository` es del principal, y las rutas cuentan desde la raíz
  del suyo. Un repositorio sin nada de la app no aparece.
- **De dónde sale cada uno:** el que la tarea toca, de su worktree. El que no, de su checkout principal o de la rama que
  diga `repositories`; en Try it, la persona elige otra para esa tarea (P). La elección va en
  `~/.veinstack/environments/branches.json` y manda sobre la ficha.
- **Una rama elegida** corre en una copia de VeinStack, en `~/.veinstack/worktrees/try/<id>/<repositorio>`, sin rama puesta: no
  quita la suya a nadie. Se pone en el último commit de la rama solo al arrancar, sin ejecutar los hooks. Si tiene
  cambios propios, no los pisa: lo dice. Se borra cuando ya no existe el worktree de la tarea.
- **`.env`:** cada repositorio tiene sus capas, con los comunes de su propio checkout principal. En un checkout principal no
  se escribe nada: su programa recibe las direcciones como variables. `{url:api}` y las direcciones fijas se cambian
  entre repositorios.
- **Rutas:** las del principal, como siempre; las de otro llevan su nombre delante: `front: apps/web`, `front: .env`.
- **Cambiar de rama con la app en marcha** no reinicia nada: la pantalla dice que corre desde otro sitio y lo ofrece.
- **Los servicios** de Compose son los del repositorio principal.

Con un solo repositorio nada de esto se ve ni cambia.

## La base de datos y las migraciones

Hay una base común para todas las tareas: la que nombran los `.env` comunes. Puede estar en tres sitios:

| Dónde está la común | Cómo lo sabe VeinStack | La base propia de una tarea |
|---|---|---|
| En Docker | Un contenedor de este PC publica el puerto de su dirección | Otro contenedor igual, con una copia o vacío |
| En un servidor remoto | Todo lo demás que tenga dirección | Un contenedor vacío, con la imagen que dice la ficha |
| En un fichero SQLite | La dirección es un fichero | Una copia del fichero, o uno vacío |

**VeinStack no instala motores ni crea bases dentro de un servidor que no hizo él** (P). Un Postgres instalado en este PC
cuenta como un servidor remoto: VeinStack se conecta y nada más.

Una tarea sin migraciones usa la común tal como está. Si trae migraciones, **ninguna corre hasta que la persona elige
dónde** (P):

| Opción | En Docker o SQLite | En un servidor remoto |
|---|---|---|
| Una copia de la común | Base propia con lo que la común tiene ahora, y la migra | No se ofrece: esta versión no copia datos de un servidor remoto, y la pantalla lo dice |
| Una vacía | Base propia; corre todas las migraciones y, si la ficha dice con qué orden, le pone datos de prueba | Igual, en Docker |
| La común | La migra. Avisa de qué worktrees la usan y cuáles están en marcha; una migración no se deshace | La migra. Avisa de que la usan otras personas y pide escribir el nombre del servidor |
| Sin migrar | Arranca con la común tal como está | Igual |

- La respuesta se guarda para ese worktree. Si la rama añade o cambia otra migración, vuelve a preguntar.
- Se puede cambiar antes de cualquier arranque. Si sigue con la base propia que ya tiene, elige entre conservarla o hacerla
  de nuevo. Cambiar de copia a vacía, o al revés, borra la anterior, y lo dice antes.
- Viene elegida la que no toca nada de los demás: la copia, si no la vacía, si no arrancar sin migrar.
- También se elige desde el móvil. **Migrar un servidor remoto, solo la persona y en el PC.** Un agente nunca elige la
  común, ni en Docker ni remota.
- Una vacía parte de la primera migración. Si el historial del proyecto no está completo, falla ahí y lo dice.

**Sin Docker** la pantalla lo dice y ofrece lo que queda:

| | La común está en Docker | La común es remota |
|---|---|---|
| Docker apagado | «Start Docker», o arrancar sin base, solo para ese arranque | «Start Docker», la remota o sin migrar |
| Sin Docker en el PC | Arrancar sin base | La remota o sin migrar |

VeinStack no propone instalar Docker. «Start Docker» enciende la distribución de WSL y su servicio, o Docker Desktop, y
solo si alguien lo pulsa: también arrancan los contenedores que la persona tenga con reinicio automático.

### La ficha del proyecto

VeinStack no reconoce ninguna herramienta de migraciones. Lo que sabe está en `try.database`, la parte de la base de la
ficha del proyecto: la escribe un agente y la acepta la persona. Si el proyecto migra con un script, el agente pone esa
orden. Lo que la ficha no dice, no se adivina.

```yaml
try:
  database:
    variable: DATABASE_URL          # la que lleva la dirección entera
    folder: packages/db             # dónde corren sus órdenes
    migrate: npm run db:migrate
    migrations: [packages/db/sql]   # opcional: ficheros o carpetas
    seed: npm run db:seed           # opcional: datos de prueba, solo para una vacía
```

Con la común en un servidor remoto, la ficha dice además con qué se hace una vacía:

```yaml
try:
  database:
    variable: DATABASE_URL
    migrate: npm run db:migrate
    image: postgres:17
    imageEnv: { POSTGRES_USER: "{user}", POSTGRES_PASSWORD: "{password}", POSTGRES_DB: "{name}" }
```

Un backend que migra solo al arrancar, con el usuario y la contraseña aparte:

```yaml
try:
  database:
    variable: API_DATABASE_URL          # vale con `jdbc:`
    variables: { user: API_DATABASE_USER, password: API_DATABASE_PASSWORD }
    migratesOnStart: api                # la parte que migra; en vez de `migrate`
    withoutMigrating: { API_MIGRATE: "off" }
```

| Clave | Qué es |
|---|---|
| `variable` | La variable con la dirección entera |
| `variables` | `host`, `port`, `user`, `password` y `name`, si van por separado. Junto a `variable`, solo `user` y `password` |
| `engine` | `postgres` o `mysql`. Solo hace falta sin `variable`, para saber el puerto habitual |
| `migrate` o `migratesOnStart` | La orden que migra, o la parte que migra cada vez que arranca. Una de las dos |
| `withoutMigrating` | Variables con las que esa parte arranca sin migrar. Sin ellas no se ofrece «sin migrar», y se dice por qué |
| `migrations` | Dónde están los ficheros. Sirve para verlos sin esperar al agente |
| `fileFolder` | Desde dónde cuenta la ruta relativa de una base SQLite, si no es `folder` |
| `image` | Imagen y versión de una vacía, si la común es remota. La propone el agente, con la versión del servidor |
| `imageEnv` | Las variables con las que esa imagen crea el usuario y la base. `{user}`, `{password}` y `{name}` los inventa VeinStack: los del servidor remoto no se usan |
| `imagePort`, `imageData` | Su puerto y su carpeta de datos. Solo si la imagen no los declara |

`database: none`, o «It has none» en la pantalla, dice que el proyecto no usa base. Sin decir una cosa u otra, un agente
no puede arrancar la app: una que migra sola cambiaría la común.

La ficha lleva **nombres** de variables, nunca una contraseña: VeinStack rechaza una dirección que la lleve, sin
repetirla. Las órdenes se aceptan con las demás de la app.

### Quién la escribe y quién la acepta

1. Un agente la propone con lo que dice `vstack guide setup` y con `vstack try setup --propose <fichero>` (`-` lee la entrada).
   Solo lee el proyecto: no arranca, no migra y no copia secretos. Si hay un fichero de Compose, lo señala; si no lo
   hay y hace falta, puede proponer uno. El coordinador la encarga si falta la ficha.
2. VeinStack la comprueba y la guarda en `~/.veinstack/projects/<PREFIJO>.proposal.json`. No cambia nada más. Lo que la
   propuesta no dice se queda como está.
3. La persona la ve en «How it starts», con lo que cambiaría y a dónde lleva la variable de la base. La acepta, la
   corrige o la descarta. También puede escribir la ficha a mano.
4. Aceptar la ficha no acepta sus órdenes: el primer arranque las enseña, como siempre.

**Pedírsela al coordinador.** «How it starts» tiene el botón «Ask Meta to update it», con un comentario opcional.
VeinStack manda un mensaje al chat de T3 Code que coordina el proyecto: que siga `vstack guide setup` y lo proponga con
`vstack try setup --propose -`, y que nunca lo acepte. También se puede pedir desde el móvil, porque solo pide.

- El mensaje sale como las respuestas de la bandeja: si T3 Code está cerrado, VeinStack lo vuelve a intentar solo. La
  pantalla dice cuándo llegó, o por qué no ha llegado. Mientras sigue en camino no se pide otra vez.
- Lo último que se pidió se recuerda en `~/.veinstack/projects/<PREFIJO>.request.json`, que solo lleva el identificador del mensaje.
- Si ningún chat coordina el proyecto, lo dice, explica que hay que escribir `/vstack` en uno, y deja copiar la petición.

**Solo la persona, en el PC.** El servidor rechaza aceptar, corregir, descartar y guardar la ficha si lo pide el móvil
(`env_on_computer`) o un agente (`only_the_person`), y tampoco un agente acepta las órdenes de un arranque. Reconoce al agente por las variables que Claude Code, Codex y T3 Code
dejan en sus programas: mira qué programa está al otro lado de la conexión. La ventana de VeinStack nunca cuenta como
agente.

- Un navegador que abrió un agente cuenta como el agente: hay que usar la ventana de VeinStack u otro navegador.
- No distingue a un agente que maneja el navegador de la persona, que borra esas variables o que escribe
  `projects/<PREFIJO>.yaml` directamente. Todos corren con el usuario de la persona.

**La variable de la base se comprueba antes de aceptar.** La pantalla dice su nombre, la base a la que lleva y si hay otras
variables con la dirección de una base. Lo que VeinStack no puede saber es si el programa lee esa: lo mira la persona.

### Cuándo pregunta

**El agente lo marca** en su informe: una línea `MIGRATIONS: 0014_berth_layers`, o `none`. También vale
`vstack attempt report … --migrations "0014_berth_layers"`.

| El agente dice | «Try it» |
|---|---|
| Trae migraciones | Pregunta siempre, aunque la ficha no tenga carpeta o no haya ficha |
| Ninguna | Arranca. Si la ficha tiene carpeta y la rama la toca, pregunta |
| Nada, o aún no ha entregado | Pregunta si el proyecto migra al arrancar o si la rama toca la carpeta. Si no, solo avisa |

- Si lo pide un agente y la ficha no dice qué base hay, responde `database_unknown`, aunque no hubiera nada que preguntar.
  Se corta en `decide_database`, por donde pasan la terminal y el HTTP. Si la persona ya eligió para esa tarea, el agente
  puede volver a arrancarla.
- Sin base en la ficha también pregunta, pero solo ofrece «Start anyway»: VeinStack no sabe qué orden migra ni qué
  variable cambiar, y si la app migra sola cambiaría la común. No viene elegido, y el texto lo avisa. Si la ficha dice que migra al arrancar, pero no la conexión, también se puede elegir la común.
- **Qué es otra migración:** un fichero de la carpeta que cambia o, sin carpeta, otra entrega que nombra migraciones. Lo
  ya elegido deja de valer y se pregunta otra vez.
- Si migra al arrancar y no se sabe qué trae, elegir la común vale para un solo arranque, y la pantalla lo dice: la rama
  puede cambiar sin que VeinStack lo vea. Las otras respuestas se recuerdan.
- Quien revisa la tarea ve cuántas trae y, si el agente no lo dijo, también eso. Avisa y no bloquea.

**Lo que no puede evitar:** si la ficha nombra mal la variable, la app no usa la base que VeinStack le da. Con una orden
que migra no llega a correr nada: comprueba antes que la variable llega (`database_not_connected`). Una parte que migra
al arrancar y saca la dirección de otro sitio migraría la común.

### La base propia, en Docker

Un contenedor por tarea. Vale para cualquier motor, porque VeinStack copia los ficheros del servidor y no habla con él.

**Qué Docker.** `VSTACK_DOCKER_CLI`; si no, `docker` en Windows; si no, el de dentro de WSL, primero en la distribución
predeterminada. Gana el que tenga la base. No hace falta Docker Desktop. Nada enciende una distribución apagada salvo
«Start Docker».

**Cómo le habla.** Cada orden por WSL cuesta 0,26 s y se ve en la lista de procesos. Por eso VeinStack abre una sola
conexión, `docker system dial-stdio`, y por ella usa la API de Docker: la configuración, que lleva contraseñas, no pasa
por ninguna orden. Comprobado aquí a través de WSL con Docker 29.1.3. Es una orden oculta, la que usa Docker para conectar
por SSH; si faltara, quedan las normales con `-e NOMBRE`, que toma el valor del entorno. Compose es la excepción: solo
existe como orden.

**Reconocer la común.** VeinStack toma el puerto de la dirección, si es de este PC, y busca qué contenedor lo publica:

- Uno en marcha: es ese. Si está parado, se busca en la configuración de los parados y solo vale si hay uno.
- Varios parados con ese puerto: no elige. Dice sus nombres y pide arrancar el bueno.
- Ninguno, con Docker en marcha: es un servidor instalado en el PC, y se trata como remoto.
- Docker apagado: está en Docker si lo estaba la última vez o si un servicio de Compose publica ese puerto. Si no se sabe,
  lo dice y no ofrece la común hasta que Docker conteste.
- Es un servicio que nunca se ha creado: no hay datos que copiar. Se ofrece una vacía con su imagen.
- Una dirección que lleva al mismo servidor y puerto es la misma base, aunque la nombre otra variable.

#### Copiar

1. Descarga la imagen si falta. Es raro: solo si alguien la borró a la fuerza. Pide la misma por su `digest`.
2. Crea los volúmenes nuevos y los apunta antes de crearlos.
3. Pausa la común, copia y quita la pausa. Medido: 1,2 GB en 4,2 s. Nadie se desconecta; las consultas esperan. Una app
   con un límite de espera más corto que la pausa sí puede dar un error.
4. Arranca el contenedor nuevo. El servidor se recupera como tras un corte de luz (5,1 s), con los datos de ese momento.

Copia un contenedor auxiliar de la misma imagen, sin red y con el original en solo lectura. Si la común está parada, se
copia sin pausa y no hace falta encenderla.

| Qué tiene el contenedor | Qué se hace |
|---|---|
| Volumen, con nombre o anónimo | Se copia a uno nuevo |
| Carpeta de Windows o de Linux | Se copia a un volumen nuevo; desde Windows tarda más |
| Varios | Todos en la misma pausa |
| Ficheros o carpetas de solo lectura | Se usan los mismos |
| Datos dentro del contenedor, sin volumen, o en memoria | No se copia; se ofrece una vacía |
| Una imagen sin `sh` ni `cp` | No se copia; se ofrece una vacía |

- Nunca hay dos servidores sobre los mismos datos.
- Se copia **el servidor entero**, con sus otras bases. La pantalla dice el tamaño, que mide un contenedor auxiliar de solo
  lectura. Si no cabe, no empieza. Mientras nadie lo ha podido medir, un agente no copia.
- Dos copias de la misma común se turnan. Si la común se mueve de contenedor durante la copia, la copia se descarta.
- No se copian el reinicio automático ni las etiquetas de Compose: Compose creería que el contenedor es suyo.
- Si el puerto es de un intermediario (PgBouncer, por ejemplo), no hay datos que copiar y lo dice.

#### La pausa siempre se quita

Es el mayor riesgo: una base pausada parece colgada. Hay tres defensas:

1. **Se apunta antes de pausar**, con el identificador del contenedor.
2. **Un vigilante**, otro proceso de VeinStack, tiene que estar en marcha y haber contestado antes de la pausa. La quita al
   acabar la copia, si muere quien copia o al pasar el límite: el triple de lo calculado, entre 1 y 10 minutos.
3. **Reparar al volver.** Si mueren los dos, el tablero o cualquier orden `vstack` encuentra lo apuntado y quita la pausa.

Pasado el límite, la copia se descarta y la app no arranca. Si se apaga el PC o WSL, la pausa no sobrevive. VeinStack solo
quita la que puso: si la persona ya la tenía pausada, la copia y la deja igual. **Lo que no cubre:** si mueren los dos
procesos y nadie vuelve a usar VeinStack, queda pausada hasta que alguien ejecute `docker unpause`.

#### Vacía

- **La común está en Docker:** la misma imagen y configuración, con volúmenes nuevos. La imagen crea el usuario y la base
  con las mismas variables que creó los de la común. Los que alguien creó después a mano no están; si la app no puede
  entrar, el error lo dice y ofrece la copia.
- **La común es remota:** la `image` de la ficha, con el usuario, la contraseña y la base que inventa VeinStack.

**Cuándo está lista.** Postgres acepta conexiones antes de estarlo, así que VeinStack espera con el cliente que ya tiene.
Con los demás espera al `HEALTHCHECK` de la imagen o, si no lleva, a que el puerto mantenga abierta una conexión. Es menos
seguro: la primera migración puede llegar pronto, y se reintenta la espera, no la migración.

#### La dirección

- Un puerto del bloque de diez de su worktree, siempre el mismo y solo en `127.0.0.1`.
- Todas las variables que llevaban a la común reciben la dirección nueva como valores de VeinStack (`vstack`): si una se
  quedara atrás, la migración cambiaría la que no es. No se escribe en el `.env` del proyecto.
- Si es una copia o una vacía como la común, solo cambian el servidor y el puerto. Si la común es remota, cambian además
  el usuario, la contraseña y el nombre, y se quitan de la dirección los ajustes de TLS (`sslmode` y parecidos).
- Si la ficha usa variables separadas y ninguna es el puerto, no se puede: dice qué falta.

#### Su vida

- **Arranca y se para con la app.** Al volver a arrancar sigue con sus datos. Lo que se conserva es el volumen: si alguien
  borra el contenedor o el puerto está ocupado, se hace otro contenedor sobre el mismo volumen.
- **WSL se apaga solo** aunque Docker esté en marcha, salvo que `.wslconfig` diga otra cosa. El guardián mantiene abierta
  su conexión mientras la app corre, y eso lo evita. Si la base se cae, la app termina como cuando acaba una parte.
- **Si el guardián muere,** el tablero o cualquier orden `vstack` para las bases que quedaron encendidas.
- **Se borra con su worktree**, volúmenes incluidos; se avisa al elegirla. La borra el tablero, que mira cada diez
  minutos, o `vstack try status`, que lo dice. Con Docker apagado, se queda apuntada y se borra otro día. En WSL el
  sitio queda libre para Docker, pero el disco virtual no encoge en Windows.
- **Solo borra lo que lleva la etiqueta de VeinStack y además está apuntado.** Lo etiquetado sin apuntar solo se lista en
  `vstack clean`. La común nunca se borra ni se vacía.
- La app aguanta 30 segundos sin respuesta de Docker y vuelve a abrir la conexión antes de dar la base por caída.
- **Si algo falla,** la app no arranca (`database_failed`), y la pantalla dice en qué paso. «Try again» sigue donde se
  quedó. La común no se toca, salvo que se eligiera migrarla.
- La contraseña no sale en errores, registros ni respuestas.

**SQLite** no usa Docker: la copia se hace con su propia copia de seguridad, que sirve aunque alguien esté escribiendo, en
`~/.veinstack/environments/databases/<id>/`. Si la común tiene ruta relativa y se elige la común, el worktree recibe la
ruta del checkout principal.

#### `vstack db`

La usan la app, la persona y los agentes. Sin tarea, la del worktree en que se está.

| Orden | Qué hace | Un agente, en su worktree |
|---|---|---|
| `vstack db [<tarea>]` | Estado | Sí |
| `vstack db create` | Una vacía, sin migrar | Sí |
| `vstack db copy` | Copia la común, si está en Docker o es SQLite | Solo si la persona lo permitió en el proyecto |
| `vstack db start`, `vstack db stop` | Enciende y apaga la de la tarea | Sí |
| `vstack db delete` | La borra con sus datos | Solo si la creó un agente |

- Responde nombre, estado, tamaño (de una vacía no lo dice), `127.0.0.1:4312` y **qué variables** llevan la dirección. Nunca la contraseña ni la
  dirección con ella. El agente entra con `vstack run -- <orden>`, que además la enciende si estaba parada.
- Sin app en marcha se apaga al cabo de una hora.
- Un agente nunca migra la común ni toca la base de otro worktree (`only_the_person`). No es una barrera: un agente con
  acceso a Docker puede usarlo por su cuenta.
- Hacer una base no ejecuta órdenes del proyecto. Migrarla sí, y esas las acepta la persona.

**Permiso para copiar: una vez por proyecto**, en «How it starts», y al principio está en «pregunta». Copiar no cambia
datos y la pausa es corta, así que preguntar cada vez pararía a los agentes sin proteger más. Vuelve a preguntar si la
común pasa a ser otro contenedor o si la pausa calculada supera 30 segundos. Sin permiso responde `copy_not_accepted`.
La copia lleva los datos de la común: el permiso también es para que los agentes los lean.

## Los servicios del proyecto

Lo que la app necesita al lado, como la base común, redis o un buzón de pruebas, está en el fichero de Compose del
proyecto (P). VeinStack lo arranca y lo para, pero el fichero sigue siendo del proyecto: `docker compose` a mano hace lo
mismo.

```yaml
try:
  services:
    compose: compose.yaml       # desde la raíz del checkout principal
    needs: [db, redis]          # los que hacen falta para probar la app
```

- **Son comunes:** se arrancan una vez por proyecto, desde el checkout principal, nunca uno por worktree. La base propia
  de una tarea no está aquí: la hace VeinStack.
- **Un servicio con datos se comparte.** Lo que una tarea guarda en redis lo ven las demás. La pantalla lo dice y no
  bloquea. Si el proyecto deja poner un prefijo a sus claves, `try.env` puede darle uno por tarea con `{task}`.
- Una base que se arrancó sin Compose también sale en la lista, si es a la que lleva la ficha, y sigue ahí cuando se para.
  VeinStack no sabe rehacerla, así que no tiene «Update».
- La base común se enciende con la app si la tarea no tiene la suya.
- Solo se enseñan los contenedores del proyecto y los de VeinStack, no los demás del PC.

### Aceptar el fichero

Un fichero de Compose puede leer carpetas del PC, abrir puertos y construir imágenes con órdenes propias. Por eso **no se
arranca nada de él hasta que la persona lo acepta en el PC**, lo tuviera ya el proyecto o lo proponga un agente.

- **El que ya tenía el proyecto** se lee y se acepta en «Services»: qué hace, el fichero entero y «Accept it». Al aceptar un
  Compose que la ficha no nombra, `needs` son los servicios que no se construyen aquí, o todos si todos se construyen. Solo
  si no hay fichero se ofrece pedírselo a un agente.
- **La propuesta de un agente** va con la de la ficha y se ve entera, debajo de lo que hace: imágenes que descarga,
  puertos y si abren solo a este PC, carpetas que lee y variables que usa. El fichero se escribe al aceptar, nunca
  encima de otro (`compose_exists`). Subirlo a git es cosa de la persona. La ficha ya dice qué base sería, por lo que
  publica ese fichero. Aceptar la propuesta acepta también su Compose si
  Docker respondía cuando la persona lo leyó; con Docker apagado solo se enseña el texto, y el fichero queda por aceptar.
  Se rechaza uno con una contraseña escrita.
- **La huella** lleva el texto del fichero y de lo que usa: `compose.override.yaml`, `include`, `extends`, `env_file`, el
  `.env` de al lado y los `Dockerfile` de `build`. También el resultado que calcula Compose. No lleva lo demás de la
  carpeta de un `build`, y la pantalla lo dice. Del `.env` cuentan las claves que nombran los ficheros y las `COMPOSE_*` y
  `DOCKER_*`, no las demás. Compose corre siempre con `-f`, `--project-directory .` y `--profile *`, sin las `COMPOSE_*`
  de quien lo pide. Se vuelve a mirar justo antes de que corra.
- **Si cambia, vuelve a preguntar** y enseña la diferencia. Lo que está en marcha sigue; no se crea nada con el nuevo.
  Avisa aparte si puede más que antes: otro puerto abierto a la red, otra carpeta, `privileged` o el propio Docker.
- De los valores nunca enseña ninguno: si cambia uno, dice cuál es la variable. Para notarlo guarda un resumen con sal, no
  el valor. Lo que el propio fichero o un `Dockerfile` lleva escrito y parece un secreto, por el nombre de su clave o por una
  opción larga como `--password`, sale tapado.
- Con Docker apagado, de un fichero cambiado se dice que cambió, sin la diferencia.
- **Siempre el del checkout principal.** Si la rama de una tarea lo cambia, «Try it» avisa y usa el principal: aceptarlo
  tocaría los servicios de todas.

### Arrancar y parar

- **Reconocer lo que ya está en marcha.** Compose pone en cada contenedor su proyecto, su servicio y su carpeta. Si
  coinciden, es el mismo, lo arrancara quien lo arrancara: ni se duplica ni se rehace. La carpeta se compara sin
  distinguir `C:\…` de `/mnt/c/…`. Si otra carpeta usa el mismo nombre de proyecto, no toca nada y lo dice
  (`services_elsewhere`).
- **Crear:** `docker compose up -d --no-recreate --wait <servicios>`. Sin `--no-recreate`, un fichero cambiado reharía un
  servicio en uso. Los que ya existen se encienden, paran y reinician por la API de Docker.
- **Uno hecho con el fichero anterior** lo dice y ofrece «Update», que lo rehace. Conserva sus volúmenes; si guarda datos
  fuera de ellos, avisa de que se pierden. Con el fichero cambiado y sin aceptar tampoco se reinicia.
- **Parar es `stop`:** nunca `down`, ni borrar volúmenes. Antes de parar, reiniciar o rehacer uno en uso, dice qué apps en
  marcha lo usan; de la base común, solo las que no tienen la suya. VeinStack cuenta las suyas; no ve un programa abierto a
  mano. Saber quién lo usa y saber qué se pierde se confirman por separado.
- **Siguen encendidos** al parar una app o cerrar VeinStack. Solo se paran si la persona lo pide.
- Los registros se ven en el visor de siempre, con los valores del `.env` y de Compose tapados, salvo los muy cortos.

**Con Docker dentro de WSL** se llama a `wsl -d <distribución> --cd "C:\ruta" --exec docker compose …`. Comprobado con
Compose 5.0.0, sin crear contenedores, con un repositorio en `C:` y espacios en la ruta:

- Tarda 0,4 s. Las carpetas relativas pasan a `/mnt/c/…`, y el nombre del proyecto sale igual que desde Windows.
- Hace falta `--exec`: con `--`, la orden pasa por una shell que cambia caracteres como `*`.
- `docker compose config` escribe los valores de las variables. Su salida se queda en memoria.
- Una carpeta de `C:` montada en un contenedor es más lenta y puede dar problemas de permisos. Para los datos de una base,
  la skill propone un volumen con nombre.

### `vstack services`

| Orden | Qué hace | Un agente |
|---|---|---|
| `vstack services` | Lista con estado, dirección y memoria | Sí |
| `vstack services start [<nombre>…]` | Enciende los que se digan o los que hacen falta | Sí, si el fichero está aceptado |
| `vstack services logs <nombre>` | Registros | Sí |
| `vstack services stop\|restart\|update [<nombre>…]` | Para, reinicia o rehace | No (`only_the_person`) |

`stop`, `restart` y `update` preguntan en una terminal si el servicio está en uso; sin terminal, fallan.

**Límite conocido:** una orden larga, como descargar una imagen, ocupa hasta que acaba uno de los 16 hilos del tablero, con
un máximo de 15 minutos.

## Comprobado con Docker de verdad

Con Docker 29.1.3 y Compose 5.0.0 dentro de WSL, el 25-12-2026, solo con contenedores de prueba:

- **Un contenedor parado no se encuentra por su puerto.** La lista no lo dice; está en su configuración (`PortBindings`).
- **La copia con alguien escribiendo**, sin nada propio de cada motor. Lo escrito después en una no sale en la otra:

| Motor | Datos | Pausa | Hasta que contesta |
|---|---|---|---|
| Postgres 17 | 19 MB | 1,3 s | 4,1 s |
| MariaDB 11.8 | 91 MB | 1,1 s | 4,4 s |
| MariaDB 11.8, en una carpeta de Windows | 91 MB | 3,8 s | 4,5 s |
| MySQL 8.4 | 434 MB | 1,7 s | 3,1 s |
| MongoDB 8 | 220 MB | 1,3 s | 1,8 s |

- Ninguna de esas imágenes lleva `HEALTHCHECK`: sin él, VeinStack mira si el puerto mantiene abierta la conexión.
- **`--no-recreate` respeta** un servicio en marcha con el fichero cambiado, también si otro depende de él. Para rehacer uno
  solo: `up -d --no-deps --wait <servicio>`.
- **Un servicio hecho con el fichero anterior** se nota comparando `docker compose config --hash '*'`, que no escribe ningún
  valor, con la etiqueta `com.docker.compose.config-hash` del contenedor.
- **La memoria de un contenedor** tarda 0,1 s con `one-shot=true` y 1 s sin él.
- **`wsl -u root` no pide contraseña**, así que «Start Docker» puede encender el servicio.

**Sin comprobar:** encender un Docker apagado de verdad y Docker Desktop, que se prueban con el falso; SQL Server; y que
la conexión abierta impide que WSL se apague, porque este PC lo tiene desactivado en `.wslconfig`.

## Quién decide qué se ejecuta

**Ninguna orden se ejecuta hasta que la persona la acepta**, venga de donde venga. Se aceptan juntas todas las de la app.

- La huella lleva las órdenes, sus carpetas y el texto de los scripts de `package.json` a los que llegan, con sus `pre` y
  `post`. Otro puerto u otra variable no vuelven a preguntar.
- Si una rama cambia algo de eso, VeinStack no arranca y enseña lo nuevo y lo aceptado antes. Se acepta justo lo que se
  enseñó.
- Una orden con caracteres de control, que podría enseñarse distinta de como es, se rechaza.
- Lo aceptado se guarda en `~/.veinstack/try/accepted/<PREFIJO>.json`, fuera del repositorio.
- Se acepta en la ventana, en la web de este PC o respondiendo en una terminal. Un agente que lance `vstack try` se
  queda ahí.

**Lo que esto no hace:** el código de la rama se ejecuta, con los permisos del usuario. La huella protege la orden, no
los ficheros que ejecuta (`build.ps1`, `vite.config.ts`), ni los scripts de otro paquete elegido con `--filter`.
VeinStack no aísla a los agentes del PC: uno que ya corre como el usuario podría escribir en `~/.veinstack`.

## Cómo corre

```text
vstack try / ventana / web ──▶ launch.json ──▶ guardián (`vstack` sin consola) ──▶ una orden por parte ──▶ hijos
                                               │  Job Object que muere con él
                                               ├─ state.json   estado, un solo escritor
                                               ├─ log-*.txt    registros con tope
                                               └─ entradas de Tailscale, si se pidieron
```

- **Un guardián por tarea**, apartado de quien lo arrancó: sobrevive a cerrar la ventana, la terminal o el agente.
- **Job Object:** el árbol entero muere al parar, y también si el guardián muere.
- **PID reutilizado:** el estado guarda el PID del guardián y cuándo nació, y solo se reconoce si coinciden los dos.
- Los valores pasan al guardián en un fichero que él borra al leerlo.
- La app no recibe variables `VSTACK_*`, `NF_*` ni las de la sesión de un agente. Recibe un `VSTACK_HOME` propio y
  vacío: probar una rama de VeinStack no toca la base real.
- Una app sigue hasta que alguien la para, se cierra o se apaga el PC. No hay parada por falta de uso.

| Estado | Cuándo |
|---|---|
| `idle` | Nunca se arrancó |
| `preparing` | Enciende servicios, corre la preparación y deja lista la base |
| `starting` | En marcha, sin responder todavía o sin ventana (escritorio) |
| `ready` | Todas las partes responden en su puerto, o hay ventana |
| `ended` | Terminó sola y bien; por ejemplo, se cerró la ventana de la app |
| `failed` | Lleva `reason` (`code`, `message` y la parte) y las últimas líneas |
| `stopped` | La paró la persona |

`reason.code`: `prepare_failed`, `cannot_start`, `exit_code`, `ended_early` (acabó sin error antes de estar lista),
`not_ready` (10 minutos sin responder), `service_failed` (un servicio que hace falta no arrancó), `database_failed` (no
se pudo copiar, crear o migrar la base), `wrong_port`, `part_ended` (una parte acabó y se pararon las demás),
`keeper_lost` (alguien cerró el guardián) y `restarted` (se reinició el PC).

**Los pasos se ven todos desde el principio,** y cada uno dice si está hecho, en curso o pendiente. Solo salen los que
tocan:

1. Dar nombre y puertos, y escribir los `.env`.
2. Arrancar los servicios que hacen falta y están parados. La base común no, si la tarea tiene la suya.
3. La preparación.
4. Descargar la imagen, si falta. Copiar la base y arrancarla, o arrancar una vacía.
   El registro cuenta cuántas piezas de la imagen van y avisa de que la común espera durante la copia.
5. Migrar y poner los datos de prueba.
6. Arrancar la app y esperar a que responda.

**Registros.** 1 MB por tarea como mucho. Se leen por partes de hasta 64 KB con un cursor. Cada línea es
`{app, stderr, text}`: `app` es la parte, `services`, `prepare` o `database`; `stderr` no siempre es un error; `text` conserva los
colores del terminal y ningún otro código.

## Desde el móvil

Se prueba desde la PWA igual que en el PC (P): se arranca la tarea, se ven sus registros, se abre y se para.

- La dirección es la del PC en Tailscale, con el mismo puerto: `http://pc.red.ts.net:4311`.
- VeinStack publica los puertos de todas las partes mientras la app corre y los retira al pararla. Nunca con Funnel. Los
  ve cualquiera de la red de Tailscale del PC, no solo la persona dueña. Si no pudo quitar uno, lo reintenta al abrir
  VeinStack.
- Si la app usa direcciones de VeinStack y corre con las del PC, hay que reiniciarla con las del móvil: responde
  `restart_for_phone` y la pantalla lo pregunta. Si no usa ninguna, sirve la misma. Arrancada para el móvil, el PC la
  abre con esa misma dirección.
- Con Vite, VeinStack añade el nombre del PC a los permitidos. Next.js pide configurarlo en el proyecto, y VeinStack lo
  dice antes de arrancar (`phoneNote`).
- Todas las tareas comparten nombre en el móvil y, por tanto, sesión: al probar otra puede pedir entrar de nuevo.
- Es HTTP: fuera de `localhost` no hay cámara, portapapeles ni cookies `Secure`. HTTPS queda para después.

| | Este PC | Móvil, persona dueña |
|---|---|---|
| Ver estado y registros, abrir y parar | Sí | Sí |
| Arrancar órdenes ya aceptadas | Sí | Sí; `try.fromPhone: false` en `~/.veinstack/config.yaml` lo apaga, junto con arrancar y parar servicios |
| Servicios y bases de tareas: ver, arrancar, parar y leer registros | Sí | Sí, con lo ya aceptado |
| Elegir la rama de un repositorio en Try it | Sí | Sí; en «How it starts», no |
| «Start Docker» | Sí | Sí, si `try.fromPhone` no es `false` |
| Migrar un servidor remoto, borrar la base de una tarea, aceptar o editar el fichero de Compose | Sí | No |
| App de escritorio | Sí | No |
| Aceptar órdenes, ver o editar valores, puerto fijo, configuración | Sí | No |

## Terminal

| Orden | Qué hace |
|---|---|
| `vstack try [<tarea>] [--restart] [--no-open]` | Arranca la app y espera a que esté lista. Sin tarea, la del worktree en que se está |
| `vstack try [<tarea>] --from <repositorio>=<rama>` | De qué rama sale un repositorio que la tarea no toca; `<repositorio>=`, de su checkout principal, y `<repositorio>` solo, como diga el proyecto. Se repite, y se recuerda |
| `vstack try --database copy\|empty\|shared\|none [--fresh]` | Dónde corren las migraciones de la rama. Sin la opción, en una terminal lo pregunta. `--fresh` hace de nuevo la base propia |
| `vstack try setup [--propose <fichero>\|-]` | Cómo arranca el proyecto y qué hay propuesto. Con la opción, un agente propone la ficha |
| `vstack try status`, `vstack try stop`, `vstack try logs [--from <cursor>]` | Estado, parar y registros |
| `vstack db …` | La base propia de una tarea: ver «`vstack db`» |
| `vstack services …` | Los servicios del proyecto: ver «`vstack services`» |
| `vstack env [<tarea>]` | Direcciones, claves y de dónde sale cada una, y las que faltan. Sin valores |
| `vstack run -- <orden>` | Ejecuta con las variables y el puerto de ese worktree, y devuelve su código de salida |
| `vstack shots <tarea> <lista>` | Las dos versiones de cada pantalla y qué cambió: ver [architecture.md](architecture.md) |
| `vstack attempt report … --migrations "<nombres>"` | El agente dice qué migraciones trae su resultado, o `none` |
| `vstack clean [--yes]` | Entre otras cosas, las bases de worktrees que ya no existen |

## La pantalla del proyecto

«Environments», en la barra lateral, tiene cuatro pestañas y cada una su dirección (`view=environments&tab=…`):

- **Worktrees**: el checkout principal y los demás, con su tarea, su estado y su dirección. Dar o quitar un puerto fijo
  pregunta antes, y dice quién lo pierde y qué apps se reinician. Al arrancar una app cuyas órdenes nadie ha aceptado,
  las enseña.
- **Services**: los servicios comunes, con estado, dirección, memoria y sus botones, uno a uno o todos; debajo, las
  bases propias de las tareas, con su tamaño y además «Delete» con la base parada. Aquí se lee y se acepta también el
  fichero de Compose, cuando nadie lo ha aceptado o ha cambiado, y se ven las bases borradas en el último día. Es el único sitio donde se manejan: «Worktrees» no repite
  nada de esto.
- **Shared .env**: las claves del checkout principal, y qué worktrees tienen la suya.
- **How it starts**: la preparación, las partes, la base y qué fichero de Compose y qué servicios hacen falta, con de
  dónde salen, y lo que propone un agente. Con varios repositorios, también de qué rama sale cada uno. «Edit it» cambia el nombre del fichero y qué servicios necesita la app. Si no encuentra la app o la base, hay un botón que copia el encargo para un
  agente. Al guardar solo se escribe lo que cambia respecto de lo detectado, así que lo demás sigue a la rama.

Desde el móvil solo se ven nombres, y nada de la configuración se cambia. En una pantalla estrecha las pestañas se llaman
«Worktrees», «Services», «.env» y «Start». La página mira `GET /api/try` cada 5 segundos, 2 mientras algo
arranca, y vuelve a leer los worktrees una vez de cada doce. Con «Services» a la vista lee también los servicios.

## HTTP para las pantallas

Todo lo de una tarea vale también para un worktree sin ella: `/api/worktrees/<id>/…` en vez de `/api/tasks/<TAREA>/…`.

| Petición | Respuesta |
|---|---|
| `GET /api/try` | Las apps arrancadas. Es la barata para refrescar: no mira git |
| `GET …/try` | `{task, state, worktree, name, problem, app, run, mayStart, mayAccept}`, y `repositories` si el proyecto tiene varios: `name`, `main`, `worktree`, `from` (`task`, `main` o `branch`), `branch`, `picked`, `usual`, `mayPick`, `problem` |
| `GET …/try/log?from=<cursor>` | Líneas y el cursor siguiente |
| `POST …/try/start` `{accept?, restart?, database?}` | La vista. `accept` es la `fingerprint` que se enseñó. `database` es `{choice, seen, fresh?, far?}`: `choice` es `copy`, `empty`, `shared` o `none`; `seen`, el de `app.database`; `far`, el nombre del servidor remoto que se va a migrar |
| `POST …/try/branch` `{repository, branch, usual?}` | La vista. De dónde sale un repositorio que la tarea no toca: `branch: null`, de su checkout principal; `usual: true`, como diga el proyecto |
| `GET …/try/branches?repository=` | `{branches}`, la última cambiada primero |
| `GET /api/tasks/<TAREA>/migrations` | `{migrations: [{name, changed}], marked, delivered}` para quien revisa. `marked`: lo que dijo el agente; `null` si no ha dicho nada. `delivered`: si ya ha entregado |
| `POST …/try/stop`, `…/try/open` | La vista; al abrir, `{kind, url, shown}` |
| `GET …/env` | `{id, name, addresses, files, missing, …}` |
| `POST …/env/change` `{changes: [{file, key, scope, action, value?}]}` | `{behind, environment}`. `scope`: `worktree` o `all`. `action`: `set`, `remove` o `reset` (volver al común) |
| `POST …/env/reveal` `{file, key, shared?}` | `{value}`: un solo valor |
| `POST …/env/seen` | Ya ha visto lo que VeinStack encontró escrito a mano |
| `GET /api/environments?project=` | Worktrees del proyecto, con estado, dirección, tarea y quién tiene cada puerto fijo |
| `GET /api/environments/shared?project=` | Los `.env` comunes y qué worktrees tienen el suyo |
| `GET /api/environments/app?project=` | Cómo arranca: lo detectado, lo corregido, `settings`, `accepted` (las partes que vienen de una propuesta), `compose` (qué hace su fichero de Compose; `there` dice si ya existe) y `proposal` (`by`, `seen`, `settings`, `prepare`, `parts`, `problem`, `database`, `compose`) o `null` |
| `POST /api/environments/app/save?project=` `{settings}` | Guarda el bloque `try` entero |
| `POST /api/environments/proposal/accept?project=`, `…/discard`, `…/correct` `{seen, settings?}` | Lo mismo que `app`. `seen` es el de `proposal`: si ha cambiado, `proposal_changed` |
| `GET /api/environments/request?project=` | `{coordinator: {thread, title}, last: {id, chat, state, at, reason, waits}}`: quién coordina y lo último que se le pidió, o `null`. `state`: `pending`, `sent` o `failed`; `waits`: VeinStack lo sigue intentando. Se reintenta a mano con `POST /api/messages/<ID>/retry` |
| `POST /api/environments/request/send?project=` `{comment?}` | Lo pide, y contesta lo mismo |
| `GET /api/environments/services?project=` | `{docker, file, accepted, services, databases, change, found, problem, hints, deleted, mayStart, mayAccept}`. `docker`: `running`, `off` o `missing`. Cada servicio: `name`, `key` (con qué se pide la base de una tarea), `image`, `state`, `address`, `memory`, `needed`, `users`, `older`, `loses` y `loose` (se arrancó sin Compose). `change` y `found` llevan `seen`, y `change` también `values`, solo con nombres. No enciende nada |
| `GET /api/environments/services/log?project=&name=&from=` | Líneas y el cursor siguiente, en microsegundos; `name` es un servicio o la tarea de una base |
| `POST /api/environments/services/do?project=` `{action, names, confirmed?, losing?}` | Los servicios. `action`: `start`, `stop`, `restart` o `update`. Sin `confirmed`, uno en uso responde `service_in_use`; sin `losing`, uno que perdería datos responde `service_loses_data`. Los dos dicen `users` y `loses` |
| `POST /api/environments/services/accept?project=` `{seen}` | Acepta el fichero que se enseñó, nuevo o cambiado |
| `POST …/database/do` `{action}` | La base propia de una tarea: `start`, `stop` o `delete` |
| `POST /api/environments/docker/start` | «Start Docker». Contesta enseguida; el estado llega con `services` |
| `POST /api/environments/port?project=` `{port, worktree}` | Da el puerto fijo; `worktree: null` lo suelta. `{restarted, notRestarted, environments}` |

- **`app`**: `fingerprint`, `accepted`, `acceptedBefore`, `prepare`, `parts` (con `command`, `scripts`, `port`, `fixedPort`,
  `hasFixedPort`, `url`, `phoneNote`), `missing`, `phoneProblem` y `database`.
- **`app.databaseNote`**: el aviso, si no pregunta y nadie ha dicho si la rama trae migraciones.
- **`app.database`**: `null` si no hay que preguntar. Lleva `engine`, `variable`, `onStart` (la parte que migra al
  arrancar), `migrations`, `seen`, `pending` (falta elegir), `marked`, `delivered`, `once` (la común vale para un solo
  arranque), `kind` (`docker`, `remote` o `file`), `shared`, `place`, `far` (el servidor remoto), `server` (`state`,
  `image`, `size`, `waits`, `at`: el Docker de las bases de tareas), `own`, `ownReady`, `options` (`choice` y `problem`,
  que dice por qué no se puede), `users` (`name`, `task`, `running`), `chosen` (`choice`, `at`, `migratedAt`,
  `failure`), `migrate`, `seed` y `problem`. Quien pide aceptar tiene que enseñar todas las órdenes.
- **`run`**: `state`, `url`, `sharedUrl`, `shareProblem`, `forPhone`, `outdated`, `changedKeys` y `moved` (los repositorios que ahora saldrían de otro sitio; falta reiniciar),
  `startedAt`, `readyAt`, `endedAt`, `reason`, `tail`, `parts`, `services` (los que ha tenido que arrancar), `steps`
  (todos los de este arranque, en orden) y `databaseStep` (el que está en curso). Los pasos son `services`, `ready`, `download`,
  `copy`, `create`, `open`, `migrate` y `seed`.
- **Fichero de `env`**: `state` es `written`, `git`, `not_ignored` o `main`. Cada clave lleva `source` (`git`, `common`,
  `worktree`, `vstack`), `changed`, `shared`, `template` y, si VeinStack halló el fichero escrito a mano, `found`
  (`kept`, `same`, `replaced`, `added`).

Un rechazo lleva `code` y un mensaje que se puede enseñar. Son 409 salvo que se diga:

| Código | Qué pasa |
|---|---|
| `command_not_accepted`, `unreadable_command` | Hay que enseñar las órdenes y mandar su huella; una no se puede enseñar bien |
| `env_missing` | Faltan valores: están en `app.missing` |
| `choose_database`, `database_changed` | Falta elegir la base, o las migraciones han cambiado desde que se miró |
| `no_migrations`, `database_unavailable`, `database_far` | No hay nada que elegir, esa opción no se puede (el mensaje dice por qué), o falta escribir el nombre del servidor remoto |
| `no_database`, `database_unreachable`, `database_refused` | La común no existe, no responde o no deja entrar |
| `database_unknown`, `copy_not_accepted` | Un agente pide arrancar sin que nadie haya dicho qué base hay, o copiar sin permiso |
| `docker_off`, `docker_missing` | Docker está apagado o no está en este PC |
| `compose_not_accepted`, `compose_changed`, `compose_exists`, `invalid_compose` | Falta aceptar el fichero, es otro que el que se miró, ya había uno con ese nombre o Compose no lo entiende |
| `service_in_use`, `service_loses_data`, `service_failed`, `services_elsewhere`, `unknown_service` | Lo usa una app en marcha, perdería datos, no arrancó, es de otra carpeta o no existe |
| `database_not_connected`, `app_running` | La variable no llevaría a la base propia, así que no se migra; o la app está en marcha y hay que reiniciarla para cambiar de base |
| `port_in_use`, `no_port`, `worktree_busy` | Otro programa tiene el puerto fijo, no quedan libres, o ya corre otra app en ese worktree |
| `no_repository`, `no_branch`, `branch_fixed` | El proyecto no tiene ese repositorio, él no tiene esa rama, o la tarea trabaja en él y no se elige |
| `no_worktree`, `no_app`, `no_environment`, `no_project`, `no_part`, `unknown_part` | Falta lo que se pide o no existe |
| `not_ready`, `no_window`, `cannot_start`, `unsupported` | No se puede abrir o arrancar |
| `restart_for_phone`, `not_shared`, `still_shared`, `tailscale_*` | Hay que reiniciar para el móvil, o Tailscale no publicó o no retiró |
| `invalid_key`, `invalid_change`, `no_value`, `unknown_file`, `unknown_key`, `unwritable_value` | El cambio no vale |
| `tracked_file`, `not_ignored`, `set_by_vstack`, `template_only_shared` | Ahí no se escribe, o la clave la decide la configuración del proyecto |
| `no_proposal`, `proposal_changed` | No hay propuesta, o es otra que la que se miró |
| `no_coordinator`, `already_asked` | Ningún chat coordina el proyecto, o lo último que se le pidió sigue en camino |
| `invalid_try_proposal` | La propuesta de `vstack try setup --propose` no vale: dice en qué |
| `project_config_not_edited`, `invalid_project_config` | VeinStack no pudo cambiar el fichero del proyecto sin romperlo |
| `not_from_phone`, `accept_on_computer`, `desktop_from_phone`, `env_on_computer` (403) | Desde el móvil no |
| `only_the_person` (403) | Lo pide un agente, y es de la persona |
| `not_found` (404); `io`, `environments_unreadable` (500) | No existe; o fallo del disco |

## Comprobar

`node --no-warnings src/web/check/environments.mjs <vstack.exe>` lo recorre entero con una tienda inventada (Vite y
Node), Chrome y un Tailscale falso; también pulsa la página: aceptar, arrancar, cambiar un valor, reiniciar, abrir y
parar. Instala Vite desde npm en una carpeta temporal.

`node --no-warnings src/web/check/repositories.mjs <vstack.exe>` hace lo mismo con el back y el front en dos repositorios: la propuesta
de un agente, la sesión en los dos, elegir una rama en la página y dos tareas a la vez. Con `--shots <carpeta>` guarda las pantallas.

`node --no-warnings src/web/check/ask-coordinator.mjs <vstack.exe>` pide la ficha al coordinador en un T3 Code inventado: sin
coordinador, con comentario, con T3 Code cerrado y de vuelta, y lo que luego propone. Con `--shots <carpeta>` guarda las pantallas.

`node --no-warnings src/web/check/databases.mjs <vstack.exe> [--docker]` recorre las migraciones: marcadas y sin marcar,
copia con alguien dentro, vacía, común, dos tareas a la vez, una que falla y el borrado. Siempre con SQLite, con un
servidor remoto inventado y con un Docker falso. Con `--docker` usa el de verdad: solo crea contenedores con una etiqueta de
prueba, en puertos libres, y solo toca y borra esos.

`node --no-warnings src/web/check/services.mjs <vstack.exe> [--docker]` hace lo mismo con los servicios: quién puede qué, que
nada de un Compose sin aceptar arranca, que ningún valor sale, y la página entera, de aceptar el fichero a encender Docker.

**Falta probar con Tailscale y un móvil de verdad**, con el acceso desde el móvil encendido:

1. Acepta y arranca en el PC una app con web y API. Ábrela desde el móvil: pide reiniciar, y luego carga y lee de su API.
2. `tailscale serve status` enseña sus puertos, sin «Funnel on», y la entrada del tablero sigue igual.
3. Párala: los puertos desaparecen de la lista y el móvil ya no la abre.
4. Desde el móvil, una orden nueva no se puede aceptar y no se ve ningún valor.

## Por qué con puerto

Pablo eligió la dirección con puerto. Las dos opciones usan un nombre por tarea y separan las sesiones:

| | Con puerto: `http://tdw-005.localhost:4310` | Sin puerto: `http://tdw-005.tienda.localhost` |
|---|---|---|
| Qué hace falta | Nada | Un proxy de VeinStack en el puerto 80, encendido mientras haya algo en marcha |
| Si VeinStack falla o se cierra | La app sigue | La app sigue, pero su dirección no abre |
| Recarga en caliente y subidas | Directas | Pasan por el proxy, que tiene que soportarlas |
| Puerto ocupado | VeinStack elige otro | Si otro programa tiene el 80, vuelve a hacer falta el puerto |
| Web y API | Mismo nombre: la sesión llega a las dos | Un nombre por parte, o repartir por rutas |

El proxy se puede añadir después sin rehacer lo demás.
