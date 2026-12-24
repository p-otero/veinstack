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

### El puerto

NF elige uno libre y lo da por tres vías: la variable `PORT`, `{port}` en la orden, y el puerto de `previewUrl` si
la orden lo lleva escrito (`vite --port 5173` pasa a llevar el nuevo). Una app que ignora las tres nunca llega a
«lista», y el fallo lo explica. Al volver a arrancar se repite el último puerto si sigue libre, para no perder la
sesión del navegador.

## Quién decide qué se ejecuta

**Ninguna orden se ejecuta hasta que la persona la acepta**, venga de donde venga.

- Cada app tiene una huella: tipo, orden, dirección, comprobación y, si la orden es `npm|pnpm|yarn|bun run X`, también
  el texto de `X`, `preX` y `postX` en el `package.json` del worktree.
- Las huellas aceptadas se guardan en `~/.nf/try/accepted/<PREFIJO>.json`, fuera del repositorio.
- Si una rama cambia algo de eso, la huella es otra: NF no arranca y enseña la orden nueva y la aceptada antes.
- Se acepta la huella que se enseñó. Si cambió entre medias, no vale.
- Se acepta en la ventana, en la web de este PC o en una terminal respondiendo a una pregunta. Sin terminal no hay
  opción que lo salte, así que un agente que lance `nf try` se queda ahí. Desde el móvil no se acepta (D).

**Lo que esto no hace:** el código de la rama se ejecuta, que es justo lo que se quiere probar, con los permisos del
usuario. La huella protege la orden, no lo que hace el programa. Un agente que ya corre como el usuario también
podría escribir en `~/.nf`; NF no aísla a los agentes del PC.

## Cómo corre

```text
nf try / ventana / web ──▶ launch.json ──▶ guardián (`nf` sin consola) ──▶ cmd /c <orden> ──▶ hijos
                                               │  Job Object que muere con él
                                               ├─ state.json   estado, un solo escritor
                                               ├─ log-*.txt    registros con tope
                                               └─ entrada de Tailscale, si se pidió
```

- **Un guardián por tarea**, apartado de quien lo arrancó: sobrevive a cerrar la ventana, la terminal o el agente.
- **Job Object:** el árbol entero muere al parar, y también si el guardián muere, sin dejar hijos sueltos.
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
quitarla, el puerto queda apuntado y se reintenta al consultar el estado. A diferencia del tablero, la app no
comprueba quién entra: la ve cualquiera de tu red de Tailscale (D).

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
