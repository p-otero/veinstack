# Entornos por tarea: direcciones, `.env` y «Try it»

**Diseño aprobado por Pablo el 24-12-2026; motor, órdenes, HTTP y pantallas construidos.** Las 27 pantallas aprobadas (P)
viven en nf-stack, en la rama `feat/task-environment-screens-design`, en `docs/blood-port/screens.md`. Las del proyecto están en
`src/page/project` y la pestaña `Try it` de la tarea en `src/page/trial`. Lo pedido por Pablo va marcado con (P).

## Qué cumple

- NF da a cada tarea o worktree su dirección, y dos a la vez no se pisan (P).
- No obliga a instalar nf-ports ni nada en el proyecto (P). NF no ejecuta nf-ports ni portless.
- Gestiona los `.env`: los mismos para todos los worktrees, o editados en uno (P).
- Una tarea es una app y, normalmente, un worktree (P). La app puede tener partes, como web y API, que arrancan y paran
  juntas.

## La pieza central: el entorno

Un **entorno** es un worktree con lo que necesita para funcionar. NF lo prepara la primera vez que alguien lo mira, lo
usa (`nf env`, `nf run`) o arranca su app, y lo conserva mientras exista el worktree.

| Parte | Qué es | Dónde se guarda |
|---|---|---|
| Nombre y puertos | `tdw-005`, y un puerto fijo por parte | `~/.veinstack/environments/index.json` |
| Cambios de `.env` | Las claves que cambian solo en ese worktree | `~/.veinstack/environments/<id>.json` |
| `.env` final | Los valores comunes, los cambios y las direcciones | En el worktree |
| Cómo arranca | Partes, orden y preparación | Detectado en la rama; se corrige en `~/.veinstack/projects/<PREFIJO>.yaml` |
| La app en marcha | Estado y registros | `~/.veinstack/try/<TAREA>/` |

Cuando la carpeta de un worktree desaparece, NF libera su nombre, sus puertos y sus cambios la siguiente vez que mira. Si
falta también el checkout principal (un disco sin conectar), no toca nada.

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

**Los puertos** van en bloques de diez por worktree, de 4310 a 9999, saltando los de NF, los que Chrome no abre y los de
programas conocidos. Se reservan con un bloqueo, así que dos a la vez no reciben el mismo. No cambian entre arranques; solo
si otro programa ocupa uno al arrancar, NF da otro a esa parte y rehace el `.env`.

**Cómo recibe cada parte su puerto:** la variable `PORT`, o la que diga `portEnv`; el argumento de su herramienta si no
hace caso de la variable, como Vite; o `{port}` escrito en la orden. NF comprueba que escucha ahí. Si a los 30 segundos
escucha en otro, la app falla con `wrong_port` y dice en cuál.

**Puerto fijo.** Un acceso con Google o similar exige una dirección registrada. Con `port: 3000` en una parte, lo tiene
el worktree que elija la persona y se abre en `http://localhost:3000`; los demás usan el suyo (P). Es de todo el PC: un
solo worktree cada vez, también entre proyectos. Toda su app pasa a `localhost`, para que la sesión llegue a sus partes.

## `.env`: comunes y por worktree

Cuatro capas; cada una pisa a la anterior:

1. Lo que trae la rama en git.
2. **Comunes:** los `.env` del checkout principal, que se editan desde NF (P). No hay un almacén nuevo.
3. **De este worktree:** solo las claves que cambian.
4. **De NF:** puertos y direcciones.

- NF escribe el resultado en el worktree, con los nombres de fichero del proyecto y en cada carpeta que los use. Así lo
  usan también los tests y el agente.
- Solo escribe si git ignora ese fichero. Si no, da los valores a los programas que arranca y lo dice (`not_ignored`).
- Nunca pisa un fichero que no escribió: compara, y las diferencias pasan a ser cambios de ese worktree. La pantalla las
  enseña hasta que la persona dice que las ha visto.
- Al editar se elige **solo este worktree** o **todos**. «Todos» cambia el checkout principal, conserva comentarios, orden
  y formato, y rehace los demás. Los worktrees con la app en marcha quedan marcados: hay que reiniciar para que lo reciba,
  y NF no reinicia solo (P).
- **Clave que falta:** está en `.env.example` y nadie le ha dado valor. NF la pide antes de arrancar. Se guarda solo en ese
  worktree, salvo que se elija «todos» (P).
- Las escrituras son atómicas.

**Lo que pone NF.** Si un valor del proyecto lleva la dirección local de una parte (`http://localhost:3001`), NF la
cambia por la de ese worktree. No toca la de otro programa, como una base de datos. `try.keep` nombra las claves que debe
dejar como están. También hay plantillas:

| Plantilla | Qué pone |
|---|---|
| `{url:api}` | La dirección de esa parte; en el móvil, la del móvil |
| `{port:api}` | Su puerto |
| `{port}` | El de la propia parte |
| `{host}` | El nombre, sin puerto: `tdw-005.localhost` |
| `{task}` | `tdw_005`, que vale como nombre de base de datos |
| `{branch}` | La rama, tal cual |

Una plantilla para «todos» se guarda en la configuración del proyecto (`try`), porque en el `.env` del checkout principal
sería un texto sin sentido para quien no use NF.

**Los valores no salen:** ni en errores, ni en el tablero, ni en el móvil, que solo recibe nombres. En el PC llegan
tapados, y se piden de uno en uno. NF los tapa también en los registros de la app, salvo los muy cortos.

## La app y sus partes

NF busca en la rama, por este orden: los scripts con vista previa de `t3.json`, los espacios de trabajo y el
`package.json`. Con varias partes en los espacios de trabajo, mandan ellas. La API arranca antes que la web. Un script que
lanza nf-ports o portless no cuenta. De `nfp.json` solo lee sus correcciones.

Lo que no acierte se corrige desde la pantalla del proyecto, que solo toca el bloque `try` del fichero:

```yaml
try:
  name: Tienda
  install: true                   # false: NF no instala los paquetes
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
  env: { DATABASE_URL: "postgres://localhost/tienda_{task}" }
  keep: [PUBLIC_SITE_URL]
```

**Aviso:** solo la NF en Blood entiende `try`. La NF en TypeScript rechaza las claves que no conoce, así que escribirla
mientras se usan las dos rompe la segunda.

**Preparación.** NF instala los paquetes si hay un fichero de versiones en git y faltan o ha cambiado. Uno que no está en
git no cuenta: lo acaba de crear la propia instalación. Las demás órdenes las escribe la persona y corren en cada arranque.

**Base de datos.** Una común para todas las tareas, y una propia en la que toque migraciones (P): se cambia `DATABASE_URL`
solo en su worktree. Migrar la común puede romper las demás tareas, que siguen con el código anterior. Por eso (P):

- El agente marca al entregar que su tarea trae migraciones, y quien la revisa lo ve. NF lo avisa también si la rama
  cambia ficheros de migración y nadie lo marcó.
- Al arrancar una tarea así, la persona elige: migrar una base propia, migrar la común o arrancar sin migrar. Ninguna
  migración corre sin esa elección.

**Sin hacer todavía.** Hoy una migración solo corre si la persona la escribe en `prepare`, y entonces lo hace en cada
arranque.

## Quién decide qué se ejecuta

**Ninguna orden se ejecuta hasta que la persona la acepta**, venga de donde venga. Se aceptan juntas todas las de la app.

- La huella lleva las órdenes, sus carpetas y el texto de los scripts de `package.json` a los que llegan, con sus `pre` y
  `post`. Otro puerto u otra variable no vuelven a preguntar.
- Si una rama cambia algo de eso, NF no arranca y enseña lo nuevo y lo aceptado antes. Se acepta justo lo que se enseñó.
- Una orden con caracteres de control, que podría enseñarse distinta de como es, se rechaza.
- Lo aceptado se guarda en `~/.veinstack/try/accepted/<PREFIJO>.json`, fuera del repositorio.
- Se acepta en la ventana, en la web de este PC o respondiendo en una terminal. Un agente que lance `nf try` se queda ahí.

**Lo que esto no hace:** el código de la rama se ejecuta, con los permisos del usuario. La huella protege la orden, no
los ficheros que ejecuta (`build.ps1`, `vite.config.ts`), ni los scripts de otro paquete elegido con `--filter`. NF no
aísla a los agentes del PC: uno que ya corre como el usuario podría escribir en `~/.veinstack`.

## Cómo corre

```text
nf try / ventana / web ──▶ launch.json ──▶ guardián (`nf` sin consola) ──▶ una orden por parte ──▶ hijos
                                               │  Job Object que muere con él
                                               ├─ state.json   estado, un solo escritor
                                               ├─ log-*.txt    registros con tope
                                               └─ entradas de Tailscale, si se pidieron
```

- **Un guardián por tarea**, apartado de quien lo arrancó: sobrevive a cerrar la ventana, la terminal o el agente.
- **Job Object:** el árbol entero muere al parar, y también si el guardián muere.
- **PID reutilizado:** el estado guarda el PID del guardián y cuándo nació, y solo se reconoce si coinciden los dos.
- Los valores pasan al guardián en un fichero que él borra al leerlo.
- La app no recibe variables `VSTACK_*`, `NF_*` ni las de la sesión de un agente. Recibe un `NF_HOME` propio y vacío: probar una rama
  de NF no toca la base real.
- Una app sigue hasta que alguien la para, se cierra o se apaga el PC. No hay parada por falta de uso.

| Estado | Cuándo |
|---|---|
| `idle` | Nunca se arrancó |
| `preparing` | Corre la preparación |
| `starting` | En marcha, sin responder todavía o sin ventana (escritorio) |
| `ready` | Todas las partes responden en su puerto, o hay ventana |
| `ended` | Terminó sola y bien; por ejemplo, se cerró la ventana de la app |
| `failed` | Lleva `reason` (`code`, `message` y la parte) y las últimas líneas |
| `stopped` | La paró la persona |

`reason.code`: `prepare_failed`, `cannot_start`, `exit_code`, `ended_early` (acabó sin error antes de estar lista),
`not_ready` (10 minutos sin responder), `wrong_port`, `part_ended` (una parte acabó y se pararon las demás), `keeper_lost`
(alguien cerró el guardián) y `restarted` (se reinició el PC).

**Registros.** 1 MB por tarea como mucho. Se leen por partes de hasta 64 KB con un cursor. Cada línea es
`{app, stderr, text}`: `app` es la parte, o `prepare`; `stderr` no siempre es un error; `text` conserva los colores del
terminal y ningún otro código.

## Desde el móvil

Se prueba desde la PWA igual que en el PC (P): se arranca la tarea, se ven sus registros, se abre y se para.

- La dirección es la del PC en Tailscale, con el mismo puerto: `http://pc.red.ts.net:4311`.
- NF publica los puertos de todas las partes mientras la app corre y los retira al pararla. Nunca con Funnel. Los ve
  cualquiera de la red de Tailscale del PC, no solo la persona dueña. Si no pudo quitar uno, lo reintenta al abrir NF.
- Si la app usa direcciones de NF y corre con las del PC, hay que reiniciarla con las del móvil: responde
  `restart_for_phone` y la pantalla lo pregunta. Si no usa ninguna, sirve la misma. Arrancada para el móvil, el PC la abre
  con esa misma dirección.
- Con Vite, NF añade el nombre del PC a los permitidos. Next.js pide configurarlo en el proyecto, y NF lo dice antes de
  arrancar (`phoneNote`).
- Todas las tareas comparten nombre en el móvil y, por tanto, sesión: al probar otra puede pedir entrar de nuevo.
- Es HTTP: fuera de `localhost` no hay cámara, portapapeles ni cookies `Secure`. HTTPS queda para después.

| | Este PC | Móvil, persona dueña |
|---|---|---|
| Ver estado y registros, abrir y parar | Sí | Sí |
| Arrancar órdenes ya aceptadas | Sí | Sí; `try.fromPhone: false` en `~/.veinstack/config.yaml` lo apaga |
| App de escritorio | Sí | No |
| Aceptar órdenes, ver o editar valores, puerto fijo, configuración | Sí | No |

## Terminal

| Orden | Qué hace |
|---|---|
| `nf try [<tarea>] [--restart] [--no-open]` | Arranca la app y espera a que esté lista. Sin tarea, la del worktree en que se está |
| `nf try status`, `nf try stop`, `nf try logs [--from <cursor>]` | Estado, parar y registros |
| `nf env [<tarea>]` | Direcciones, claves y de dónde sale cada una, y las que faltan. Sin valores |
| `nf run -- <orden>` | Ejecuta con las variables y el puerto de ese worktree, y devuelve su código de salida |

## La pantalla del proyecto

«Environments», en la barra lateral, tiene tres pestañas y cada una su dirección (`view=environments&tab=…`):

- **Worktrees**: el checkout principal y los demás, con su tarea, su estado y su dirección. Dar o quitar un puerto fijo
  pregunta antes, y dice quién lo pierde y qué apps se reinician. Al arrancar una app cuyas órdenes nadie ha aceptado,
  las enseña.
- **Shared .env**: las claves del checkout principal, y qué worktrees tienen la suya.
- **How it starts**: la preparación y las partes, con de dónde salen. Al guardar solo se escribe lo que cambia respecto
  de lo detectado, así que lo demás sigue a la rama. Con los datos en `~/.nf` avisa de que el NF de TypeScript no
  entiende `try`.

Desde el móvil solo se ven nombres, y nada se cambia. La página mira `GET /api/try` cada 5 segundos, 2 mientras algo
arranca, y vuelve a leer los worktrees una vez de cada doce.

## HTTP para las pantallas

Todo lo de una tarea vale también para un worktree sin ella: `/api/worktrees/<id>/…` en vez de `/api/tasks/<TAREA>/…`.

| Petición | Respuesta |
|---|---|
| `GET /api/try` | Las apps arrancadas. Es la barata para refrescar: no mira git |
| `GET …/try` | `{task, state, worktree, name, problem, app, run, mayStart, mayAccept}` |
| `GET …/try/log?from=<cursor>` | Líneas y el cursor siguiente |
| `POST …/try/start` `{accept?, restart?}` | La vista. `accept` es la `fingerprint` que se enseñó |
| `POST …/try/stop`, `…/try/open` | La vista; al abrir, `{kind, url, shown}` |
| `GET …/env` | `{id, name, addresses, files, missing, …}` |
| `POST …/env/change` `{changes: [{file, key, scope, action, value?}]}` | `{behind, environment}`. `scope`: `worktree` o `all`. `action`: `set`, `remove` o `reset` (volver al común) |
| `POST …/env/reveal` `{file, key, shared?}` | `{value}`: un solo valor |
| `POST …/env/seen` | Ya ha visto lo que NF encontró escrito a mano |
| `GET /api/environments?project=` | Worktrees del proyecto, con estado, dirección, tarea y quién tiene cada puerto fijo |
| `GET /api/environments/shared?project=` | Los `.env` comunes y qué worktrees tienen el suyo |
| `GET /api/environments/app?project=` | Cómo arranca: lo detectado, lo corregido y `settings` |
| `POST /api/environments/app/save?project=` `{settings}` | Guarda el bloque `try` entero |
| `POST /api/environments/port?project=` `{port, worktree}` | Da el puerto fijo; `worktree: null` lo suelta. `{restarted, notRestarted, environments}` |

- **`app`**: `fingerprint`, `accepted`, `acceptedBefore`, `prepare`, `parts` (con `command`, `scripts`, `port`, `fixedPort`,
  `hasFixedPort`, `url`, `phoneNote`), `missing` y `phoneProblem`.
- **`run`**: `state`, `url`, `sharedUrl`, `shareProblem`, `forPhone`, `outdated` y `changedKeys` (falta reiniciar),
  `startedAt`, `readyAt`, `endedAt`, `reason`, `tail` y `parts`.
- **Fichero de `env`**: `state` es `written`, `git`, `not_ignored` o `main`. Cada clave lleva `source` (`git`, `common`,
  `worktree`, `nf`), `changed`, `shared`, `template` y, si NF halló el fichero escrito a mano, `found` (`kept`, `same`,
  `replaced`, `added`).

Un rechazo lleva `code` y un mensaje que se puede enseñar. Son 409 salvo que se diga:

| Código | Qué pasa |
|---|---|
| `command_not_accepted`, `unreadable_command` | Hay que enseñar las órdenes y mandar su huella; una no se puede enseñar bien |
| `env_missing` | Faltan valores: están en `app.missing` |
| `port_in_use`, `no_port`, `worktree_busy` | Otro programa tiene el puerto fijo, no quedan libres, o ya corre otra app en ese worktree |
| `no_worktree`, `no_app`, `no_environment`, `no_project`, `no_part`, `unknown_part` | Falta lo que se pide o no existe |
| `not_ready`, `no_window`, `cannot_start`, `unsupported` | No se puede abrir o arrancar |
| `restart_for_phone`, `not_shared`, `still_shared`, `tailscale_*` | Hay que reiniciar para el móvil, o Tailscale no publicó o no retiró |
| `invalid_key`, `invalid_change`, `no_value`, `unknown_file`, `unknown_key`, `unwritable_value` | El cambio no vale |
| `tracked_file`, `not_ignored`, `set_by_nf`, `template_only_shared` | Ahí no se escribe, o la clave la decide la configuración del proyecto |
| `project_config_not_edited`, `invalid_project_config` | NF no pudo cambiar el fichero del proyecto sin romperlo |
| `not_from_phone`, `accept_on_computer`, `desktop_from_phone`, `env_on_computer` (403) | Desde el móvil no |
| `not_found` (404); `io`, `environments_unreadable` (500) | No existe; o fallo del disco |

## Comprobar

`node --no-warnings src/web/check/environments.mjs <nf.exe>` lo recorre entero con una tienda inventada (Vite y Node),
Chrome y un Tailscale falso; también pulsa la página: aceptar, arrancar, cambiar un valor, reiniciar, abrir y parar. Instala Vite desde npm en una carpeta temporal.

**Falta probar con Tailscale y un móvil de verdad**, con el acceso desde el móvil encendido:

1. Acepta y arranca en el PC una app con web y API. Ábrela desde el móvil: pide reiniciar, y luego carga y lee de su API.
2. `tailscale serve status` enseña sus puertos, sin «Funnel on», y la entrada del tablero sigue igual.
3. Párala: los puertos desaparecen de la lista y el móvil ya no la abre.
4. Desde el móvil, una orden nueva no se puede aceptar y no se ve ningún valor.

## Por qué con puerto

Pablo eligió la dirección con puerto. Las dos opciones usan un nombre por tarea y separan las sesiones:

| | Con puerto: `http://tdw-005.localhost:4310` | Sin puerto: `http://tdw-005.tienda.localhost` |
|---|---|---|
| Qué hace falta | Nada | Un proxy de NF en el puerto 80, encendido mientras haya algo en marcha |
| Si NF falla o se cierra | La app sigue | La app sigue, pero su dirección no abre |
| Recarga en caliente y subidas | Directas | Pasan por el proxy, que tiene que soportarlas |
| Puerto ocupado | NF elige otro | Si otro programa tiene el 80, vuelve a hacer falta el puerto |
| Web y API | Mismo nombre: la sesión llega a las dos | Un nombre por parte, o repartir por rutas |

El proxy se puede añadir después sin rehacer lo demás.
