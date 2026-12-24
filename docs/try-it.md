# «Try it»: probar la app de una tarea

NF arranca la app en el worktree de la tarea, dice cuándo está lista, la abre, enseña sus registros y la para.
Lo marcado con (D) es una decisión pendiente de Pablo; está puesta la opción más segura.

## Qué se arranca

Cada proyecto ofrece una o varias apps. Salen de dos sitios que se suman:

1. **`t3.json` del worktree.** Cada script con `previewUrl` es una app web: NF usa su `name`, su `command` y la ruta
   de la dirección. T3 no admite claves propias en ese fichero, así que lo demás va en el segundo sitio.
2. **`try` en `~/.nf/projects/<PREFIJO>.yaml`**, para lo que falta. Una entrada con el nombre de un script lo
   completa; con `command`, lo sustituye o añade una app nueva.

```yaml
try:
  - name: Web                      # script de t3.json; solo añade lo que falta
    ready: /health                 # se espera un 2xx o 3xx; sin esto vale cualquier respuesta
    envFiles: [.env.local]         # se avisa si faltan
  - name: Escritorio
    kind: desktop                  # web por defecto
    command: npm run build && dist\app.exe
  - name: Tienda
    command: bunx vite --port {port} --strictPort
    url: /admin                    # ruta que se abre
```

**Aviso:** solo la NF en Blood entiende `try`. La NF en TypeScript rechaza las claves que no conoce, así que
escribirla mientras se usan las dos rompe la segunda. Hasta el cambio basta con `t3.json`.

### El puerto

NF elige uno libre y lo da por tres vías: la variable `PORT`, `{port}` en la orden, y el puerto de `previewUrl` si
la orden lo lleva escrito (`vite --port 5173` pasa a llevar el nuevo). Una app que ignora las tres nunca llega a
«lista», y el fallo lo explica. Al volver a arrancar se repite el último puerto si sigue libre, para no perder la
sesión del navegador.

## Quién decide qué se ejecuta

**Ninguna orden se ejecuta hasta que la persona la acepta**, venga de donde venga.

- Cada app tiene una huella: tipo, orden, dirección, comprobación y, si la orden usa `npm|pnpm|yarn|bun`, también
  el texto de los scripts del `package.json` del worktree a los que llega, con sus `pre` y `post`, y los que esos
  llaman a su vez.
- Una orden con caracteres de control, que podría enseñarse distinta de como es, se rechaza.
- Las huellas aceptadas se guardan en `~/.nf/try/accepted/<PREFIJO>.json`, fuera del repositorio.
- Si una rama cambia algo de eso, la huella es otra: NF no arranca y enseña la orden nueva y la aceptada antes.
- Se acepta la huella que se enseñó. Si cambió entre medias, no vale.
- Se acepta en la ventana, en la web de este PC o en una terminal respondiendo a una pregunta. Sin terminal no hay
  opción que lo salte, así que un agente que lance `nf try` se queda ahí. Desde el móvil no se acepta (D).

**Lo que esto no hace:** el código de la rama se ejecuta, que es justo lo que se quiere probar, con los permisos del
usuario. La huella protege la orden, no lo que hace el programa. Un agente que ya corre como el usuario también
podría escribir en `~/.nf`; NF no aísla a los agentes del PC. Tampoco cubre
esto:

- los ficheros que la orden ejecuta (`build.ps1`, `vite.config.ts`) no entran en la huella;
- los scripts de otro paquete elegido con `--filter` o `--workspace` no se siguen: se ve la orden, no su texto;
- entre comprobar la huella y arrancar pasa un instante en el que la rama podría cambiar;
- un agente capaz de escribir en una terminal de verdad podría responder a la pregunta.

## Cómo corre

```text
nf try / ventana / web ──▶ launch.json ──▶ guardián (`nf` sin consola) ──▶ cmd /c <orden> ──▶ hijos
                                               │  Job Object que muere con él
                                               ├─ state.json   estado, un solo escritor
                                               ├─ log-*.txt    registros con tope
                                               └─ entrada de Tailscale, si se pidió
```

- **Un guardián por tarea**, apartado de quien lo arrancó: sobrevive a cerrar la ventana, la terminal o el agente.
- **Job Object:** el árbol entero muere al parar, y también si el guardián muere, sin dejar hijos sueltos. Lleva
  nombre propio para que la ventana y las órdenes sepan qué procesos son de la app.
- **PID reutilizado:** el estado guarda el PID del guardián y el instante en que nació. Solo se reconoce si coinciden
  los dos.
- **Una app por tarea** y varias tareas a la vez, cada una en `~/.nf/try/<TAREA>/`.

## Estados

| Estado | Cuándo |
|---|---|
| `idle` | Nunca se arrancó |
| `starting` | En marcha, sin responder todavía (web) o sin ventana (escritorio) |
| `ready` | Responde en su puerto, o ha abierto una ventana |
| `ended` | Terminó sola y bien: por ejemplo, se cerró la ventana de la app |
| `failed` | Código distinto de 0, 10 minutos sin estar lista, o el guardián desapareció (se reinició el PC). Lleva `reason` y las últimas líneas |
| `stopped` | La paró la persona |

`reason.code` de un fallo: `exit_code`, `ended_early` (acabó sin error antes de estar lista), `not_ready`,
`cannot_start`, `keeper_lost` (alguien cerró el guardián) y `restarted` (el PC se reinició).

## Registros

Salida normal y de error juntas, sin códigos de color. En disco, 1 MB por tarea como mucho: dos trozos de 512 KB, y
se borra el más viejo. Se leen por partes de hasta 64 KB con un cursor que no cambia al borrar.

## Datos

- La app no recibe ninguna variable `NF_*` ni las de la sesión de un agente (`T3CODE_*`, `CLAUDE*`, `CODEX_*`).
  Recibe un `NF_HOME` propio y vacío: así, probar una rama de NF no toca la base real.
- El token solo va en la página de NF. La app está en otro puerto, y por tanto en otro origen: una página suya no
  puede leer la de NF. Un programa malicioso en el PC sí podría pedirla, como cualquier otro del mismo usuario.
- **`.env`:** NF compara nombres, no contenidos. Si el checkout principal tiene uno que falta en el worktree, o falta
  uno de `envFiles`, lo dice por su nombre. No lo copia, no lo lee y no impide arrancar.

## Abrir

| Desde | Web | Escritorio |
|---|---|---|
| Este PC | `http://localhost:<puerto>` en el navegador predeterminado | Trae su ventana al frente |
| Móvil | Publica el puerto con `tailscale serve` y da la dirección | No se puede: lo dice |

La entrada de Tailscale la pone y la quita el guardián, solo mientras la app corre, y nunca con Funnel. Si no pudo
quitarla, el puerto queda apuntado y se reintenta al abrir NF y con `nf try status`. A diferencia del tablero, la app no
comprueba quién entra: la ve cualquiera de tu red de Tailscale (D).
Algunos servidores de desarrollo rechazan nombres que no conocen: Vite necesita el del PC en `server.allowedHosts`.

## Quién puede

| | Este PC | Móvil, persona dueña |
|---|---|---|
| Ver estado y registros, parar, abrir | Sí | Sí |
| Arrancar una orden ya aceptada | Sí | Solo con `try.fromPhone: true` en `~/.nf/config.yaml` (D) |
| Aceptar una orden nueva | Sí | No |

«Persona dueña» es la regla de aprobar: la cuenta de Tailscale dueña del PC. Los demás no pasan de la puerta.

## Operaciones

| Orden | HTTP y ventana |
|---|---|
| `nf try <tarea> [--app <nombre>] [--no-open]` | `POST /api/tasks/<TAREA>/try/start` `{app?, accept?}` |
| `nf try status [<tarea>]` | `GET /api/tasks/<TAREA>/try` y `GET /api/try` |
| `nf try stop <tarea>` | `POST /api/tasks/<TAREA>/try/stop` `{}` |
| `nf try logs <tarea> [--from <cursor>]` | `GET /api/tasks/<TAREA>/try/log?from=<cursor>` |
| (al terminar de arrancar) | `POST /api/tasks/<TAREA>/try/open` `{}` |

`GET /api/tasks/<TAREA>/try` mira git y los ficheros del proyecto. Para refrescar mientras corre basta `GET /api/try`,
que solo lee `~/.nf/try`.

La vista de una tarea es `{task, state, worktree, problem, apps, run, mayStart, mayAccept}`. Cada app lleva
`fingerprint`, que se devuelve en `accept`, y `acceptedBefore` (`{command, scripts}`) si la orden cambió desde la última
aceptada. `run` lleva `state`, `port`, `url`, `sharedUrl`, `shareProblem`, `reason`, `tail` y `missingEnv`.

| Código de rechazo | Qué pasa |
|---|---|
| `command_not_accepted` | Hay que enseñar la orden y mandar su huella |
| `which_app`, `unknown_app`, `no_apps` | Falta elegir app, no existe, o el proyecto no ofrece ninguna |
| `no_worktree` | Este PC no tiene el worktree de la tarea |
| `already_running`, `not_ready`, `no_window` | Ya hay otra en marcha, aún no está lista, o no tiene ventana |
| `not_shared`, `still_shared` | Tailscale no la publicó, o no se pudo quitar la entrada anterior |
| `no_port`, `cannot_start`, `unsupported`, `unreadable_command` | No se puede arrancar; el mensaje dice por qué |
| `not_from_phone`, `accept_on_computer`, `desktop_from_phone` (403) | Desde el móvil no |

## Por probar con Tailscale de verdad

Los tests usan uno falso. Con el acceso desde el móvil ya activado y `try.fromPhone: true`:

1. Acepta y arranca en el PC una app web, y ábrela desde el móvil: carga en `http://<pc>.<red>.ts.net:<puerto>`.
2. `tailscale serve status` enseña ese puerto, sin «Funnel on», y la entrada del tablero sigue igual.
3. Para la app: el puerto desaparece de la lista y el móvil ya no la abre.
4. Desde el móvil, una orden nueva no se puede aceptar.
