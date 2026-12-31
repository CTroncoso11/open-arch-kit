# Lenguaje `.oak` — referencia

`.oak` es una forma corta, en texto plano y por líneas, de escribir **cualquier diagrama** del kit. Un archivo `.oak` se traduce al mismo objeto JSON que tendría el `.json` equivalente (ver `docs/GUIDE.md` para el significado de cada campo) y se valida con el mismo esquema.

```
flow right
title "Ingesta de pedidos"
lane ingest "Core ingest"
  start
  recv "Recibir mensaje" [sub: "payload JSON"]
  valid? "¿Válido?"
  batch "Guardar el lote"
recv -> valid
valid -> batch : válido
```

API (`oak-format/engine/dsl/index.js`, sin dependencias de Node, apta para el navegador):

- `parseOak(text)` → `{ data, errors, locate }`. Nunca lanza excepciones: cada problema es un `Diagnostic` con línea y columna exactas y un mensaje que dice cómo corregirlo. `locate(['nodes', 3, 'tech'])` devuelve el tramo de texto que produjo ese valor, para mostrar los errores del esquema (zod) en la línea correcta.
- `toOak(data)` → texto **canónico**. Lanza un error si `data` no es un diagrama ni un documento de páginas.

## 1. Reglas léxicas

- **Una sentencia por línea.** Las líneas vacías no cuentan.
- **Comentarios:** `#` hasta el final de la línea, cuando el `#` empieza una palabra (`C#` no es comentario). Dentro de comillas nunca es comentario.
- **Indentación = anidamiento.** Una línea más indentada que la anterior queda *dentro* de ella (carriles, zonas, columnas, miembros, ramas de un mapa mental, controles…). Da igual si usas 2 o 4 espacios (tab = 4), pero sé consistente.
- **Comillas:** `"…"` con escapes de JSON (`\"`, `\\`, `\n`, `é`). Se necesitan cuando el texto tiene `" [ ] { } # @`, espacios al borde, o empieza con una flecha, `-`, `*` o `:`. En atributos también cuando el valor tiene espacios o comas.
- **Ids:** letras, números, `_ . -` (como en JSON). Un id que no cumple esto se escribe entre comillas.
- **Palabras clave** solo cuentan al inicio de la sentencia. Un nodo cuyo id es palabra clave (`title`, `lane`, `zone`, `shape`, `comment`…) se escribe con prefijo: `node title "Título"`.
- **Flechas** separadas por espacios: `a -> b`, no `a->b`.

## 2. Cabecera y directivas

La **primera línea** es el tipo, con dirección opcional: `flow`, `architecture`, `gantt`, `sequence`, `er`, `class`, `state`, `mindmap`, `gitgraph`, `chart`, `sankey`, `topic`, `wireframe`; dirección `right` o `down`. En `chart` también va el tipo de gráfico (`chart donut`). Un archivo con estilos, animaciones propias, paquetes, iconos propios o acciones lleva además `format 2` (`architecture right format 2`, ver **Estilos y colores**). Uno con datos, cuerpos, escenarios, trazas, tablas vivas, medidores, mapas de calor, `on tap`, los gráficos nuevos o las acciones nuevas lleva `format 3` (`architecture right format 3`, ver **Datos, cuerpos y vistas (format 3)**), que incluye todo lo de `format 2`. Uno con constantes, plantillas, transiciones, efectos o paquetes de estilos lleva `format 4` (ver **Reutilizar y compartir (format 4)**), que incluye todo lo anterior.

Directivas (al inicio de línea, sin indentar; el `:` tras la palabra es opcional):

| Directiva | Campo | Ejemplo |
|---|---|---|
| `title`, `kicker`, `lead` | texto | `title "Dónde vive cada pieza"` |
| `aspect` | número | `aspect 2.4` |
| `iconColor` | `theme` \| `brand` | `iconColor brand` |
| `lang` | `es` \| `en` | `lang en`: el idioma de las palabras que escribe el propio dibujo (`es` si no se escribe) |
| `legend` | booleano | `legend off` (sola = `true`) |
| `direction` | `right` \| `down` | normalmente va en la primera línea |
| `set clave: valor` | cualquier campo | `set $schema: "…"` — campos sin sintaxis propia |

En `architecture` con `lang en`, un título igual al nombre en español de una tecnología genérica se dibuja en inglés: `Tienda` sale `Store` y `Usuario` sale `User`. Pasa también si lo escribiste tú y la caja no lleva `tech`, y pasa igual con `stereotype` (`servicio` sale `service`). Un título con más palabras (`Tienda central`) queda como está.

Booleanos: la palabra sola es `true`; `off`, `false` o `no` es `false` (`workdays`, `workdays off`).

Directivas propias de cada tipo: `today`, `scale`, `workdays`, `holidays`, `summaries`, `critical`, `barText` (gantt); `autonumber` (sequence); `layout` (mindmap); `mainBranch` (gitgraph); `kind`, `unit`, `yMin`, `yMax`, `showValues`, `categories` (chart); `unit` (sankey); `device` (wireframe).

## 3. Atributos `[…]`

Al final de una sentencia: `[clave: valor, bandera, …]`.

- `clave: valor` — cualquier campo del objeto (`tech: gcp.cloudrun`, `status: prop`, `width: 200`).
- **Bandera** (palabra sola): un booleano en `true` (`box3d`, `milestone`, `activate`) o un valor de enumeración que solo una clave admite (`[actor]` → `kind: actor`, `[pk]` → `key: pk`, `[decision]` → `kind: decision`). Si el valor es ambiguo (`prop` es `status` y `variant` en arquitectura) se pide la forma `clave: valor`. `shadow`, `motion` y `speed` ceden la palabra: `[soft]` en arquitectura sigue siendo `variant: soft` y `[normal]` en una conexión, `weight: normal`; en esos casos escribe `shadow: soft` o `speed: normal`.
- **Valores:** palabra (`gcp.pubsub`, `2w`, `2026-11-02`), número (`-12.5`), booleano, texto entre comillas, lista `[a, "b c"]` u objeto `{x: 1, y: 2}`.
- Un campo que el esquema no conoce **no se pierde**: se guarda en `data` y además se informa como diagnóstico (con sugerencia si parece un error de tipeo).
- Una lista vacía explícita se escribe `[children: []]` (para distinguirla de "sin lista").
- `icon` lleva un icono de Oak (`db`), el logo de una marca (`si:react`), un producto de la nube (`cloud:aws-lambda`), uno de una biblioteca (`aws4:lambda`) o, con `format 2`, uno del archivo (`own:caja`). `tech` lleva una clave del catálogo (`postgres`, `aws.lambda`). El catálogo y los iconos de Oak están en `docs/GUIDE.md`, en **Tecnologías (`tech`) e íconos**.

## 4. Posiciones

Las posiciones que guarda el editor visual (`positions` en flow, architecture, er, class y state) van al final de la línea que declara el id: `api "Core API" @ 120,40`. Una posición bloqueada (`"locked": true`) lleva la palabra `locked` al final: `api "Core API" @ 120,40 locked`. Las posiciones de ids que no se declaran en ninguna línea van en un bloque:

```
positions
  fantasma 10, 20
  fijo 30, 40 locked
```

`locked` solo vale para posiciones de nodos; en una forma o un comentario es un error.

## 5. Conexiones

`origen -> destino : etiqueta [atributos]`. La etiqueta va después de `:` hasta el final (o hasta los atributos); no necesita comillas salvo los casos de la sección 1. Una conexión por línea.

| Flecha | Significado |
|---|---|
| `->` | conexión (sin `kind`) |
| `-->` | igual que `->` (alias de Mermaid) |
| `<->` | `kind: both` |
| `[kind: …]` | `flow`, `ret`, `prop`, `risk`, `sync`, `async`, `plain`; bandera: `[ret]` |

Estilo de la conexión, cada uno opcional y sobre el aspecto del `kind`. Todos valen en flow, architecture y las transiciones de state; en las relaciones de er y class, todos menos `line` y `dash`, que ahí son parte de la notación:

| Atributo | Valores | Bandera |
|---|---|---|
| `route` | `ortho` (default), `curved`, `straight` | `[curved]` |
| `line` | `solid`, `dashed`, `dotted` | `[dashed]` |
| `dash` | rayas propias, `[raya, hueco, …]`: de 2 a 6 números de `0.5` a `64` píxeles; gana a `line` cuando están juntos | no |
| `weight` | `thin`, `normal`, `thick` o un número de `0.5` a `24` (píxeles); la punta crece con el número | `[thick]` |
| `headSize` | de `0.5` a `4`: multiplica el tamaño de la punta | no |
| `color` | `teal`, `green`, `amber`, `red`, `gray`, `blue`, `"#rrggbb"` o un color del archivo | `[red]` |
| `opacity` | de `0` a `1` | no |
| `motion` | `none` (quieta siempre), `dashes`, `dot`, `glow` o una animación del archivo | `[dot]` |
| `speed` | `slow`, `normal`, `fast` | `[fast]` |
| `travel` | `forward` (normal), `back` (al revés), `both` (va y vuelve); solo con `motion: dashes`, `motion: dot` o `carry` | no |
| `carry` | un paquete del archivo que pasa siempre por la conexión, a la velocidad de `speed` y en el sentido de `travel` | no |
| `every` | cada cuánto sale un paquete de `carry`: de `200ms` a `60s`; `1200ms` si no se escribe | no |
| `class` | uno o más estilos del archivo (ver **Estilos y colores**) | no |

```
a -> b : sí [route: curved, line: dashed, weight: thick, color: red]
b -> c [straight, dotted, blue]
c -> d [color: "#7c3aed"]
d -> e [motion: dot, speed: fast]
```

Dos parejas no van juntas en la misma conexión y dan error: `carry` con `motion: dot`, y `speed` con una animación propia si no hay `carry`. Con `carry`, `speed` cambia la velocidad del paquete, y la animación propia sigue con su tiempo. Si uno de los dos viene de un estilo, gana lo escrito en la conexión.

`motion`, `speed`, `travel`, `dash` y `headSize` valen también en las flechas libres. `class`, `opacity`, `travel`, `dash`, `headSize`, `carry`, `every`, una animación propia, un `weight` con número, un color con nombre propio y, en er y class, `color` y `weight` necesitan `format 2`:

```
architecture right format 2
app "App"
api "API"
app -> api : va y vuelve [weight: 4, opacity: 0.8, motion: dot, travel: both]
```

Trazado manual (lo escribe el editor visual; sin él la conexión se enruta sola). Vale en flow, architecture, state y en las relaciones de er y class:

| Atributo | Valores | Bandera |
|---|---|---|
| `via` | puntos de paso `[x y, x y]` (hasta 64; admite negativos) | no |
| `exit` | lado de salida del origen: `top`, `right`, `bottom`, `left` | no (escribe `exit: right`) |
| `enter` | lado de llegada al destino: `top`, `right`, `bottom`, `left` | no (escribe `enter: top`) |
| `labelAt` | posición de la etiqueta a lo largo del trazado, de `0` a `1` | no |

```
a -> b : sí [via: [120 40, -20 300], exit: right, enter: top, labelAt: 0.3]
```

El color libre va **entre comillas**: un `#` suelto empieza un comentario. La forma canónica escribe `clave: valor`.

## 6. Tipos

Los nodos de flow, architecture, er, class y state aceptan además `shadow` (`none`, `soft`, `deep`, `hard`) y `rotate` (grados en el sentido del reloj, de -360 a 360): `api "Core API" [shadow: deep, rotate: 30]`. Con `format 2` aceptan también, aunque las listas de abajo no los repitan: `class`, `opacity`, el borde (`line`, `dash`, `weight`), las esquinas (`radius`), un degradado (`fillTo`, `fillAngle`), el detalle de la sombra (`shadowColor`, `shadowX`, `shadowY`, `shadowBlur`, `shadowOpacity`) y una animación propia (`motion`). Sus valores están en **Estilos y colores**.

### Otras figuras y puntas

**Otros `kind`.** `[kind: …]` cambia la figura de una caja. Las que no se escriben en los ejemplos de abajo:

| Tipo | `kind` |
|---|---|
| flow | `terminator`, `data`, `document`, `multi-document`, `predefined`, `database`, `manual-input`, `manual-operation`, `preparation`, `connector`, `off-page`, `delay`, `display`, `annotation`, `loop-limit`, `internal-storage`, `stored-data`, `direct-data`, `sequential-data`, `sort`, `collate`, `merge`, `extract`, `or`, `summing-junction`, `punched-card`, `paper-tape`, `parallel-mode`; DFD: `dfd-process`, `dfd-external`, `dfd-store`; UML: `call-behavior`, `object-node`, `pin`, `send-signal`, `accept-event`, `accept-time`, `flow-final`; BPMN: `bpmn-task`, `bpmn-subprocess`, `bpmn-call`, `bpmn-event`, `bpmn-gateway`, `bpmn-data-object`, `bpmn-data-store` |
| architecture (C4) | `person`, `external-person`, `system`, `external-system`, `container`, `component`, `database`, `queue`, `webapp`, `mobile`; zonas: `boundary`, `enterprise-boundary`, `system-boundary`, `container-boundary`, `deployment-node` |
| class | `object`, `package`, `component`, `node`, `actor`, `usecase`, `note`, `artifact`, `device`, `execution-environment`, `provided-interface`, `required-interface`; un `component` lleva `ports: provided\|required\|both` |
| state | `junction`, `deep-history`, `entry-point`, `exit-point`, `terminate` |
| er | `weak-entity`, `associative`, `attribute`, `key-attribute`, `multivalued`, `derived`, `relationship`, `identifying-relationship`, `view`, `routine` |

En una caja BPMN, `marker` pone su señal: en tareas `user`, `service`, `script`, `manual`, `send`, `receive`, `rule`; en eventos `start`, `intermediate`, `end` y sus variantes (`start-message`, `start-timer`, `catch-message`, `throw-message`, `catch-timer`, `catch-error`, `end-error`, `end-terminate`…); en compuertas `exclusive`, `parallel`, `inclusive`, `event-based`, `complex`. `w` y `h` fijan el tamaño de una caja.

Las puntas de una conexión de flow, architecture y state son `start` y `end`: `none`, `arrow`, `open`, `triangle`, `triangle-filled`, `diamond`, `diamond-filled`, `circle`, `circle-filled`, `cross`, `slash`, `cf-one`, `cf-zero-one`, `cf-many`, `cf-zero-many`. Sus extremos llevan texto con `fromCard`, `toCard`, `fromRole` y `toRole` (también en class).

### flow — actividad UML

- Nodo: `id "Etiqueta" [atributos] @ x,y`. Sin `kind` = acción.
- Tipo de nodo como prefijo: `start [id]`, `end [id]`, `decision id`, `fork id`, `note id`, `action id` (`kind` explícito). Sin id, el id es la palabra (`start` → id `start`). Atajo: `valido? "¿Válido?"` = decisión.
- Atributos: `sub`, `tech`, `icon`, `status`, `class`, `fill`, `stroke`, `line`, `weight`, `opacity`, `z`, `textColor`, `font`, `fontSize`, `align`, `valign`, `shadow`, `rotate` (colores libres `"#rrggbb"`, entre comillas).
- Carril: `lane id "Título"` con sus nodos indentados debajo. Si los nodos no pueden quedar dentro (orden distinto, repetidos), la forma canónica usa `lane id "Título" [nodes: [a, b]]`.

```
flow right
title "Ingesta: de payload a tabla consolidada"
aspect 2.4

lane ingest "Core ingest · NestJS"
  start
  recv "Recibir mensaje" [sub: "pull · ≤ 5.000 en vuelo"]
  decision valid "¿Válido?"
  end end1
lane pg "PostgreSQL"
  history "INSERT price_history" [status: prop] @ 300,120

start -> recv
recv -> valid
valid -> history : válido [kind: prop]
valid -> end1 : inválido
```

### architecture — contexto, despliegue, C4

- Nodo: `id "Título" [tech, stereotype, lines, icon, variant, box3d, status, width, source, class, fill, stroke, line, weight, opacity, z, textColor, font, fontSize, align, valign, shadow, rotate] @ x,y`. El título es opcional si hay `tech`. `source` = de dónde viene en el código (`"src/render"`, `"dep:postgres"`); lo escribe `discover`.
- Zona: `zone id "Título" [kind: gcp|country|store|plain, note: "…"]`; sus nodos y subzonas van indentados (recursivo).
- Conexión: además de `kind` y `label`, `evidence: ["src/cli.ts:12", …]` = líneas del código que la prueban (la escribe `discover`).

```
architecture right
iconColor brand

user "App de clientes" [tech: mobile]
zone gcp "GCP · VPC" [kind: gcp]
  api "Core API" [tech: gcp.cloudrun, lines: ["NestJS", "min ≥ 1"], status: exist]
  db [tech: gcp.cloudsql, box3d]
  zone run "Cloud Run" [note: "«execution environment»"]
    job "Job nocturno" [variant: prop, status: prop]

user -> api : HTTPS 443
api -> db : SQL [kind: sync]
api <-> job
```

### gantt

- `section "Título" [color, collapsed]` y sus tareas indentadas: `id "Nombre" [start, after, lag, duration, end, milestone, status, progress, owner, color, label]`.
- `after: a` o `after: [a, b]`; `lag: 2d` espera tras la última predecesora. Fechas `YYYY-MM-DD`, duración `5d` / `2w`.
- `color`: `teal` | `green` | `amber` | `red` | `gray` | `blue` (sirve como bandera: `[blue]`). `collapsed` pliega la sección: solo se ve su barra resumen.
- `marker "Etiqueta" [date: 2027-02-26, color: amber]`: línea vertical con etiqueta, sin indentar.
- `baseline id [start: 2026-12-07, end: 2026-12-18]`: fechas acordadas de una tarea (línea base), sin indentar; una por tarea.
- Directivas: `holidays 2026-12-25, 2027-01-01` (feriados), `summaries` (barra resumen por sección), `critical` (ruta crítica), `barText label|owner|name|none` (texto sobre las barras), `workload` (carga por persona).

```
gantt
today "2026-12-14"
workdays
holidays 2026-12-25
critical
workload

marker "Cierre de año" [date: 2026-12-31, color: amber]
section "Análisis y diseño" [blue, collapsed]
  relev "Relevamiento" [start: 2026-11-02, duration: 2w, status: done, owner: Arquitectura]
  diseno "Diseño aprobado" [after: [relev], milestone]
section "Construcción"
  ingest "Ingesta por lotes" [after: diseno, lag: 2d, duration: 3w, status: active, progress: 70, owner: Datos, label: "Lote 1"]
baseline ingest [start: 2026-11-16, end: 2026-12-04]
```

### sequence

- Participantes: `participant id "Nombre"` (sin `kind`), o con el tipo como palabra: `actor`, `service`, `database`, `queue`, `external`. Atributos: `tech`, `icon`, `status`.
- Mensaje: `a -> b : texto` (sin `kind`), `a ->> b` (`async`), `a --> b` (`reply`); `create`, `destroy` y `sync` explícito con `[kind: …]`. Atributos: `activate`, `deactivate`, `status` y `labelAt`, el lugar del texto en la línea, de `0` a `1`.
- Nota: `note over a, b : texto`, `note left of a : texto`, `note right of a : texto`, `note a : texto` (sin `side`).
- Separador: `divider Texto`.
- Bloques: `loop|alt|opt|par|critical|break "etiqueta"`, pasos indentados, ramas `else "etiqueta"` y cierre `end`. También se acepta sin indentar (estilo Mermaid); ahí `end` es obligatorio.

```
sequence
autonumber

actor cli "Cliente"
service api "Core API" [tech: nestjs]
database db

cli -> api : POST /login [activate]
api -> db : SELECT user
db --> api : fila
note over api, db : hash bcrypt
alt "credenciales ok"
  api --> cli : 200 [deactivate]
else "error"
  api --> cli : 401
end
```

### er — entidad–relación

- `entity id "Etiqueta" [status, class, fill, stroke, line, weight, opacity, z, textColor, font, fontSize, align, valign, shadow, rotate] @ x,y` y sus columnas indentadas: `nombre tipo [pk|fk|uk, nullable, note: "…"]`. El `id` es el nombre de la tabla en SQL; la etiqueta (opcional) es el nombre visible.
- Relación con pata de gallo: izquierda `||` uno, `|o` cero o uno, `}|` muchos, `}o` cero o muchos; derecha `||`, `o|`, `|{`, `o{`. Centro `--` identificante, `..` no identificante. `a -> b` = relación sin cardinalidades (se pueden dar con `[fromCard: …, toCard: …]`). Admite `fromColumns` y `toColumns`: `fromColumns[i]` de `from` se empareja con `toColumns[i]` de `to`, con la misma cantidad de columnas; el lado muchos guarda la clave. En N:N no llevan columnas y el SQL crea una tabla de unión. Se permiten varias relaciones entre las mismas dos entidades.

```
er right
entity users "Usuarios"
  id uuid [pk]
  email "varchar(255)" [uk, nullable: false]
entity orders
  id uuid [pk]
  user_id uuid [fk]

users ||..o{ orders [fromColumns: [id], toColumns: [user_id]]
```

### class — clases UML

- `class Id "Etiqueta" [stereotype, status, class, fill, stroke, line, weight, opacity, z, textColor, font, fontSize, align, valign, shadow, rotate] @ x,y` y sus miembros indentados, tal cual: un miembro con `(` es método, si no, atributo. Para forzarlo (o si empieza con `#`, que sería comentario): `attr "#id: int"`, `method "run"`.
- `namespace id "Título"` con sus clases indentadas.
- Relaciones: `--|>` herencia, `..|>` implementación, `*--` composición, `o--` agregación, `-->` asociación, `..>` dependencia, `--` sin `kind`. Otros `kind`: `directed-association`, `usage`, `include`, `extend`, `anchor`. Se aceptan invertidas (`<|--`). Cardinalidad entre comillas junto a la flecha: `A "1" --> "*" B : etiqueta`.

```
class down
namespace ventas "Ventas"
  class Order "Pedido" [stereotype: «entity»]
    +id: UUID
    +total(): Money
  class Item
class Base [stereotype: «abstract»]

Order --|> Base
Order "1" *-- "1..*" Item : contiene
```

### state — máquina de estados

- `state id "Etiqueta" [entry, exit, do, note, status, class, fill, stroke, line, weight, opacity, z, textColor, font, fontSize, align, valign, shadow, rotate] @ x,y`; los subestados van indentados (estado compuesto).
- Pseudoestados como prefijo: `start [id]`, `end [id]`, `choice id`, `fork id`, `join id`, `history id`.
- Transiciones: `a -> b : evento [kind: …, class, route, line, weight, color, opacity, motion, speed, travel]` (en cualquier nivel).

```
state down
start
state idle "Inactivo" [entry: "limpiar caché"]
state running "Procesando"
  start s0
  state fetch "Leer"
choice ok "¿Ok?"
end done

start -> idle
idle -> running : start()
running -> ok
ok -> done : sí
```

### mindmap — mapa mental

- `root Etiqueta [tech, icon, note, status]` y las ramas indentadas: `Etiqueta [atributos]`. Se aceptan viñetas `- ` y `* `. Un nodo sin etiqueta: `[tech: gcp.bigquery]`.

```
mindmap
layout right
root Producto [icon: layers]
  Crecimiento [status: prop]
    SEO
    Referidos
  Retención [note: "churn mensual"]
```

### gitgraph

- `commit [mensaje] [id, tag, kind: normal|highlight|reverse]`, `branch nombre`, `checkout nombre` (alias `switch`), `merge nombre [id, tag]`, `cherry-pick id [tag]`.

```
gitgraph
mainBranch "main"
commit Inicial [id: c1, tag: v1.0]
branch feature/login
commit "Pantalla de login" [highlight]
branch arreglo
commit "Corrige el inicio" [id: c2]
checkout main
merge feature/login [tag: v1.1]
cherry-pick c2
```

### chart

- Primera línea `chart bar|hbar|stacked|line|area|pie|donut`; con `format 3`, también `combo|scatter|radar|funnel|heatmap` (ver **Datos, cuerpos y vistas (format 3)**).
- `categories Ene, Feb, "Mar 2027"`; una serie por línea: `series Nombre 12, 19, 9 [status]` (nombre con espacios entre comillas).
- Con `format 3`, un gráfico puede leer un `dataset` con una línea `data` (ver **Datos, cuerpos y vistas (format 3)**), y un `scatter` lleva sus puntos con `points 9, 45990, pagado [size: 3, label: L]`.

```
chart bar
unit "M CLP"
yMin 0
categories Ene, Feb, Mar
series Ventas 12, 19, 9
series "Costos fijos" 8, 9, 7 [status: prop]
```

### sankey — flujo de cantidades (format 3)

- Cabecera `sankey right|down format 3`. El ancho de cada banda es la cantidad.
- Directiva `unit "$"`. Nodos: `id "Título" [color]` (con prefijo `node` si el id es palabra reservada). Conexiones: `origen -> destino : valor`, un número mayor que 0.
- O `data dataset [steps: [col1, col2, …], sum: total, color: estado]` para leer un `dataset` en vez de escribir las conexiones. No van juntas.
- Un ciclo es un error. Está explicado en **Datos, cuerpos y vistas (format 3)**.

### topic — temas, particiones y grupos (format 3)

- Cabecera `topic id "Título" format 3`. Línea `partitions N [key: columna]`; eventos `event clave "etiqueta" [partition: 0, offset: 0]`; grupos `group id "Título" [pace: 1500ms, stop: 2300ms, back: 7300ms, committed: [3, 2, 3]]`.
- Está explicado en **Datos, cuerpos y vistas (format 3)**.

### wireframe

- `screen "Título" [device: phone|tablet|desktop]` y sus controles indentados: `control Texto [items, icon, variant, width, height, checked, value, note]`; los controles contenedores (`row`, `column`, `card`, `section`…) llevan hijos indentados.
- `width: 240` o `width: fill`; `items: [Inicio, Perfil]`.

```
wireframe
device phone
screen "Login"
  navbar Mi App [items: [Inicio, Perfil]]
  column [width: fill]
    title Bienvenido
    input Email
    checkbox Recordarme [checked]
    button Entrar [variant: primary]
```

## 6b. Estilos y colores (`format`, `color`, `style`, `class`)

Un archivo puede dar nombre a sus colores y a sus estilos, y usarlos en muchos elementos. Cambias el estilo una vez y cambian todos.

**Cuándo usarlo:** cuando dos o más elementos llevan el mismo aspecto. Un aspecto que se usa una sola vez se escribe en el propio elemento.

```
architecture right format 2
title "Compra"

color marca "#c33c00"

style node [shadow: soft]
style .critico [fill: "#fde8e8", stroke: marca, weight: 2.5]
style .pago [color: marca, weight: 3.5, line: dashed]
style .retirado [opacity: 0.5]

app "App" [tech: react]
api "API" [tech: nestjs, class: critico]
db "Pedidos" [tech: postgres, class: critico, fill: "#ffffff"]
viejo "Reportes" [tech: java, class: [critico, retirado]]

app -> api : Paga [class: pago]
api -> db : Guarda
db -> viejo [class: retirado]
```

### La llave: `format 2` y `format 3`

- Va en la **primera línea**, en cualquier tipo de diagrama. Sin ella, `color` y `style` son nombres de caja, como siempre, y ningún archivo viejo cambia.
- Hay cuatro formatos: `2` trae esta sección y **Animaciones, paquetes y acciones**; `3` trae todo lo de `2` y, además, **Datos, cuerpos y vistas (format 3)**; `4` agrega **Reutilizar y compartir (format 4)**, y `5`, **Todo se puede cambiar**. Usar algo de estas secciones sin el formato que le toca es un error que dice qué escribir. Los comandos del editor y del agente lo agregan solos.
- Con `format 2` o `3`, una línea sin indentar que empieza con `color`, `style`, `motion`, `packet` o `icon` y no sigue con una flecha es siempre una definición: si está mal escrita es un error en su línea, nunca una caja. Con `format 3` pasa lo mismo con `dataset`, `body`, `scenario`, `on tap`, `trace` y `heat`. En flow y architecture, una caja con uno de esos nombres se escribe con prefijo: `node packet "Paquete"`, `node dataset "Tabla"`.
- Un número mayor que el que entiende el programa se rechaza: «Este archivo usa el formato 6 y este programa entiende hasta el 5».

### Definir

| Línea | Qué hace |
|---|---|
| `color marca "#c33c00"` | da nombre a un color libre, entre comillas: `"#rrggbb"`, con o sin transparencia |
| `style node [propiedades]` | el aspecto de todas las cajas (en er y class, entidades y clases) |
| `style edge [propiedades]` | el de todas las conexiones |
| `style shape [propiedades]` | el de todas las formas libres |
| `style zone [propiedades]`, `style page [propiedades]` | el de todas las zonas y el de la página, con `format 5` |
| `style .critico [propiedades]` | un estilo con nombre, para usarlo con `class` |
| `motion latido 600ms`, con sus líneas `at` debajo | una animación (ver **Animaciones, paquetes y acciones**) |
| `packet pedido "Pedido" [atributos]` | un paquete que viaja por las conexiones (igual) |
| `icon caja "<svg …>"` | un icono propio (igual) |

- Los nombres empiezan con una minúscula y llevan solo minúsculas sin tilde, números y `-`, hasta 40 caracteres. Cada clase de definición tiene los suyos: un color, un paquete y una caja pueden llamarse igual. Definir dos veces el mismo es un error.
- Un color con nombre vale en `fill`, `fillTo`, `stroke`, `color`, `textColor` y `shadowColor`: en un estilo, en un elemento, en una animación, en un paquete y en `set`. La paleta (`teal`, `green`, `amber`, `red`, `gray`, `blue`) vale en los mismos campos y no se puede redefinir.
- Hasta 100 colores y 100 estilos por archivo, contando los de todas sus páginas. Los demás límites están en **Animaciones, paquetes y acciones**.

### Usar: `class`

`[class: critico]`, o varios: `[class: [critico, urgente]]`. Vale en nodos, conexiones y formas libres. El nombre va sin el punto.

### Quién gana

De menos a más:

1. El aspecto del tema, del `kind`, de la variante y del `status`.
2. `style node`, `style edge`, `style zone` o `style shape`.
3. Las clases, **en el orden en que están definidas en el archivo**, no en el orden de `class`.
4. Lo escrito en el propio elemento.

En el ejemplo, `db` es blanca aunque su clase la pinte de rosa.

### Qué toma cada elemento

| Propiedad | Caja | Conexión | Relación de er y class | Forma libre | Flecha libre | Zona | Pieza | Mensaje o flujo |
|---|---|---|---|---|---|---|---|---|
| `fill` | sí | — | — | sí, `true` o `false` | — | sí | sí | — |
| `fillTo`, `fillAngle`, `stroke` | sí | — | — | — | — | sí | sí | — |
| `radius` | sí | — | — | sí | — | sí | sí | — |
| `color` | — | sí | sí | sí | sí | — | — | sí |
| `textColor`, `font`, `fontSize` | sí | — | — | sí | sí | sí | sí | — |
| `align`, `valign` | sí | — | — | sí | sí | — | sí | — |
| `shadow`, `shadowColor`, `shadowX`, `shadowY`, `shadowBlur`, `shadowOpacity` | sí | — | — | sí | — | sí | sí | — |
| `line`, `dash` | sí | sí | — | sí | sí | sí | sí | sí |
| `weight`, `opacity` | sí | sí | sí | sí | sí | sí | sí | sí |
| `motion` | sí, `none` o una animación del archivo | sí | sí | sí, como una caja | sí | sí, como una caja, desde `format 5` | sí, como una caja | — |
| `route`, `speed`, `travel` | — | sí | sí | — | sí | — | — | — |
| `start`, `end` | — | sí | — | — | sí | — | — | — |
| `headSize` | — | sí | sí | — | sí | — | — | — |
| `carry`, `every` | — | sí | sí | — | — | — | — | — |
| `glow`, `glowColor` | sí | sí | sí | sí | sí | sí | sí | sí |
| `figure`, `subColor` | sí | — | — | — | — | sí | sí | — |
| `iconColor`, `iconFill`, `rotate`, `scale`, `shiftX`, `shiftY` | sí | — | — | — | — | — | sí | — |
| `titleFill`, `titleCase`, `titlePlace` | — | — | — | — | — | sí | — | — |
| `corner`, `labelFill`, `labelStroke`, `labelColor`, `labelFont`, `labelSize` | — | sí | sí | — | — | — | — | sí |

- Un estilo con nombre puede mezclar: cada elemento toma solo lo suyo. `style .critico [fill: "#fde8e8", stroke: red, color: red]` pinta el fondo y el borde de una caja, y la línea de una conexión.
- `align` y `valign` no cambian el texto de una flecha libre.
- En er y class la línea y las puntas dicen el tipo de relación: `line`, `dash`, `start` y `end` son un error en `style edge`, y si vienen de una clase se ignoran.
- Una **zona** es lo que rodea a otros: zona, carril, namespace, estado compuesto, bloque de sequence, sección de gantt o pantalla de wireframe. Una **pieza** es cualquier parte de sequence, gantt, mindmap, gitgraph, chart, wireframe, sankey o topic, y un **mensaje o flujo**, sus líneas. Las tres columnas y las filas desde `glow` piden `format 5`.
- En `style node`, `style edge`, `style zone` y `style shape`, una propiedad que ese elemento no toma es un error.
- No entran en un estilo: la posición, el tamaño, `z`, `icon`, `tech`, `kind`, `status` ni los textos. Son de cada elemento.
- En gantt, sequence, mindmap, gitgraph, chart, wireframe, sankey y topic, `style node` y `style edge` visten las piezas y las líneas desde `format 5`; antes, los estilos servían solo para las formas libres.

### Qué valor lleva cada propiedad

| Propiedad | Valores |
|---|---|
| `fill`, `stroke`, `color`, `textColor` | la paleta, `"#rrggbb"` o un color del archivo; en una forma libre, `fill` es `true` o `false`. En la propia forma y en `style shape` valen también `on` y `off`, o `fill` sola; en un estilo con nombre, `on` es el nombre de un color |
| `fillTo` | el segundo color de un degradado que empieza en `fill` o, sin `fill`, en el color normal de la caja |
| `fillAngle` | la dirección del degradado, de `0` a `360` grados; `90`, de arriba abajo, si no se escribe |
| `line` | `solid`, `dashed`, `dotted` |
| `dash` | `[raya, hueco, …]`: de 2 a 6 números de `0.5` a `64` píxeles; gana a `line` cuando están juntos |
| `weight` | `thin`, `normal`, `thick` o un número de `0.5` a `24` píxeles. En el borde de una caja los nombres miden 1, 1.25 y 2.4; en una forma libre, 1, 1.5 y 2.5 |
| `opacity` | de `0` a `1` |
| `radius` | de `0` a `64` píxeles; solo redondea las siluetas rectangulares, las demás lo ignoran. En su propia línea, una forma libre acepta hasta `999` |
| `shadow` | `none`, `soft`, `deep`, `hard` |
| `shadowColor` | un color |
| `shadowX`, `shadowY` | cuánto se corre la sombra, de `-64` a `64` píxeles |
| `shadowBlur` | cuánto se difumina, de `0` a `64` píxeles |
| `shadowOpacity` | de `0` a `1` |
| `headSize` | de `0.5` a `4`: multiplica la punta |
| `motion` | `none` o una animación del archivo; en una línea, también `dashes`, `dot` y `glow` |
| `carry`, `every` | un paquete del archivo y cada cuánto sale, de `200ms` a `60s` |

- Un detalle de sombra sin `shadow` parte de `soft`. `shadow: none` la quita aunque haya un color.
- `shadowX: 0, shadowY: 0` con un color da un halo alrededor de la caja.
- Sobre un degradado, el texto elige claro u oscuro con el promedio de los dos colores. `textColor` lo fija.
- `font`, `fontSize`, `align` y `valign` están en `docs/GUIDE.md`; `route`, `start`, `end`, `speed` y `travel`, en **Conexiones**.

```
architecture right format 2
title "Todo el aspecto"

color marca "#c33c00"

style .tarjeta [fill: "#fff6ef", fillTo: "#ffdcc7", fillAngle: 120, stroke: marca, radius: 16, shadowColor: marca, shadowY: 10, shadowBlur: 24, shadowOpacity: 0.25]
style .halo [shadowX: 0, shadowY: 0, shadowBlur: 18, shadowColor: green]
style .borrador [dash: [8, 4, 2, 4], shadow: none]
style .canal [color: marca, weight: 3, dash: [2, 6], headSize: 1.6]

api "API" [class: tarjeta]
db "Pedidos" [tech: postgres, class: halo]
futuro "Reportes" [class: borrador]

api -> db : guarda [class: canal]
db -> futuro
```

### Todo se puede cambiar (`format 5`)

Con `format 5`, los 13 tipos de diagrama se visten por completo: la página, las zonas, las cajas, las líneas y cada pieza. Los comandos ponen el formato solos.

**La página:** `style page [ … ]`. Hay una sola, y vale para todo el dibujo.

| Propiedad | Qué hace |
|---|---|
| `fill`, `fillTo`, `fillAngle` | el fondo, liso o en degradado |
| `aura`, `auraTo` | dos luces suaves: una arriba a la izquierda y otra abajo a la derecha |
| `pattern`, `patternColor`, `patternSize` | un dibujo sobre el fondo: `none`, `grid`, `dots`, `lines`, `cross` o `diagonal`, cada `6` a `200` píxeles |
| `patternMotion`, `auraMotion` | cómo se mueven solos el dibujo y las luces: `none`, `drift` (avanzan) o `pulse` (aparecen y se apagan) |
| `speed` | qué tan rápido se mueven: `slow`, `normal` o `fast` |
| `pad` | aire alrededor del dibujo, de `0` a `200` píxeles |
| `textColor`, `subColor`, `font` | los textos que no dicen otra cosa |
| `accent` | el color principal: líneas, puntas, encabezados |
| `surface`, `stroke` | el fondo y las líneas suaves de las piezas |
| `series` | hasta 8 colores para las ramas, las barras y los flujos: `series: ["#22d3ee", "#f472b6"]` |

**La forma y la luz** de una caja, una pieza o una zona:

| Propiedad | Valores |
|---|---|
| `figure` | la silueta: `rect`, `pill`, `ellipse`, `cut`, `hexagon`, `slant`, `tag`, `ticket` o `diamond`. No cambia qué es la caja |
| `glow`, `glowColor` | un brillo de `0` a `40` píxeles; sin color, el del borde o la línea |
| `scale`, `rotate` | el tamaño con que se dibuja, de `0.25` a `4`, y el giro en grados |
| `shiftX`, `shiftY` | cuánto se corre, de `-4000` a `4000` píxeles. Las conexiones siguen a una caja corrida, girada o agrandada así |
| `subColor`, `iconColor`, `iconFill`, `titleFill` | los textos secundarios, el icono, su recuadro y el fondo del título de una zona |
| `titleCase`, `titlePlace` | el título de una zona: `upper` (en mayúsculas) o `plain` (como lo escribes), y `inside` (adentro), `border` (sobre el borde) o `above` (encima) |

**Las líneas:** `corner` curva sus esquinas, de `0` a `64` píxeles; `labelFill`, `labelStroke`, `labelColor`, `labelFont` y `labelSize` visten su etiqueta.

```
flow right format 5
title "Llamada a una herramienta"

style page [fill: "#05080f", aura: "#0e749055", auraTo: "#7e22ce45", pattern: grid, patternColor: "#67e8f90f", pad: 44, font: mono, textColor: "#e6edf7"]
style zone [fill: "#0b122066", stroke: "#1f3a4d", line: dashed, radius: 18, textColor: "#67e8f9"]
style node [fill: "#0a1a22", stroke: "#22d3ee", radius: 12, subColor: "#7fb0b8", iconColor: "#67e8f9", glow: 6]
style edge [color: "#22d3ee", corner: 18, end: open, labelFill: "#0a1220", labelStroke: "#1f3a4d", labelColor: "#a5f3fc"]
style .riesgo [fill: "#210d1c", stroke: "#f472b6", figure: hexagon, glowColor: "#ec4899"]

lane pedido "Pedido"
  user "Usuario" [icon: user]
  plan "Planificador" [icon: gear, sub: "elige la herramienta"]
lane permisos "Permisos"
  gate "Aprobación" [icon: lock, class: riesgo]

user -> plan : pide
plan -> gate : revisa [line: dashed, color: "#f472b6"]
```

El comando `look_apply` pone un aspecto completo de una vez: `signal` (el del ejemplo), `blueprint`, `terminal`, `paper`, `pastel` o `ink`; `none` lo quita. En el editor están en **Aspectos listos**, sin nada seleccionado.

### Transparencia

Un color libre se escribe `"#rrggbb"` o, corto, `"#rgb"`. Con un par más al final lleva transparencia: `"#rrggbbaa"` (corto `"#rgba"`), donde `00` no se ve y `ff` es sólido; `80` es la mitad.

Solo la llevan **los fondos y los bordes** (`fill`, `fillTo`, `stroke` y, en `format 5`, `iconFill`, `titleFill`, `labelFill`, `labelStroke`, `patternColor`, `aura`, `auraTo` y `surface`). Los demás colores son sólidos: ahí un color con transparencia, o el nombre de uno, es un error. Para que todo un elemento se vea menos, usa `opacity`; para una sombra, `shadowOpacity`.

```
architecture right format 2
color velo "#2f6db533"

api "API" [fill: velo, stroke: "#2f6db580"]
db "Pedidos" [fill: "#e0f2fe80"]
api -> db
```

### Nombres que no existen

Un `class`, un color, una animación, un paquete o un icono sin definición no apaga el dibujo: se ignora y sale un aviso. `validate`, el editor de texto y guardar con las tools sí lo dan como error, con una sugerencia.

### Con el agente y el editor

El comando `style_rule` crea, cambia, renombra, ordena y borra estilos y colores; `look_apply` pone un aspecto completo; `motion_define` hace lo mismo con las animaciones y `packet_define` con los paquetes y los iconos propios. `style` pone la `class` y cualquier propiedad de la tabla a los elementos. `explain_element` dice de qué clase viene cada valor.

### En JSON

`format`, `colors` y `styles` van en la raíz. `order` es el lugar del estilo: gana el mayor. En el texto es el orden de las líneas.

```json
{
  "type": "architecture", "direction": "right", "format": 2,
  "colors": { "marca": "#c33c00" },
  "styles": { "node": { "order": 1, "shadow": "soft" }, ".critico": { "order": 2, "fill": "#fde8e8", "stroke": "marca" } },
  "nodes": [ { "id": "api", "title": "API", "class": "critico" }, { "id": "db", "title": "Pedidos" } ],
  "edges": [ { "from": "api", "to": "db", "weight": 3 } ]
}
```

### Un archivo nuevo en un programa anterior

- **`.oak`**: un Oak anterior a los estilos marca un error en la primera línea, porque no conoce `format`.
- **JSON**: no revisa `format`. Si los nombres y los números nuevos están solo dentro de `styles`, dibuja el archivo **sin** el aspecto nuevo y sin avisar. Lo rechaza si un elemento lleva un color con nombre propio, la paleta en `fill` o `stroke`, o si una conexión o una forma libre lleva un `weight` con número. También puede rechazarlo por un icono `own:`, una animación propia en una conexión, el preset `scene` o un paso que no nombra elementos.

## 7. Formas libres y comentarios (todos los tipos)

Las mismas dos sentencias sirven en **cualquier** tipo de diagrama, sin indentar, en cualquier lugar del cuerpo. Las coordenadas son las del dibujo (las mismas de `positions`; ver `docs/GUIDE.md`).

- **Forma:** `shape id tipo "Texto" [atributos] @ x,y`. Tipos: `rect`, `ellipse`, `diamond`, `text`, `arrow`. Atributos: `width`, `height`, `color` (`teal`, `green`, `amber`, `red`, `gray`, `blue`; también como bandera: `[amber]`; o un color libre `"#rrggbb"` entre comillas), `fill` (relleno suave; sin `fill` solo se dibuja el borde), `z` (orden de apilado, entero; 0 por defecto, mayor = más al frente; se comparte con los nodos), `line`, `dash` y `weight` (línea del borde o de la flecha), `radius`, `opacity`, `class`, `motion` (una animación propia), `textColor`, `font`, `fontSize`, `align`, `valign` (estilo del texto; en `arrow` solo cuentan `textColor`, `font` y `fontSize`), `shadow` con su detalle y `rotate` (sombra y giro; no aplican a `arrow`) y `group` (las formas con el mismo grupo se mueven juntas; `"tarjeta/botones"` es el grupo `botones` dentro de `tarjeta`). Una tabla o lista (`table`, `list`) lleva sus celdas en `rows`, fila por fila: `shape t table [rows: [[Plan, Precio], [Base, 10]], header] @ 40,40`; `header` destaca la primera fila, `colWidths` y `rowHeights` dan los tamaños y `listStyle` (`none`, `bullet`, `number`) la marca de la lista.
- **Más formas:** `triangle`, `right-triangle`, `pentagon`, `hexagon`, `octagon`, `star`, `cross`, `parallelogram`, `trapezoid`, `cloud`, `cylinder`, `cube`, `document`, `note`, `card`, `callout`, `callout-oval`, `callout-cloud`, `tape`, `heart`, `lightning`, `donut`, `no-symbol`, `frame`, `stick-figure`, `person`, `brace`, `bracket`, `swimlane`, `group-box`, `block-arrow`, `block-arrow-double`, `step`, `process-arrow`, `container`, `partial-rect`, `icon` (con `icon: db`) y, de UML, `subject`, `expansion-region`, `lifeline`, `activation`, `destroy`, `fragment`, `interaction-frame`, `gate`. Las que apuntan a un lado toman `direction: right|left|up|down`; `partial-rect` toma `sides: [top, left]`; `fixed` guarda la proporción.
- **Flecha:** el punto final va después de la posición: `shape a1 arrow "texto" [color: red] @ 40,140 -> 220,140`. Con `from` y `to` queda pegada a dos elementos (nodos, zonas, tareas u otras formas) y los sigue: `shape a2 arrow [from: r1, to: api, route: ortho] @ 40,140 -> 220,140`. `route`: `ortho`, `curved` o `straight` (por defecto). `motion`, `speed` y `travel` la mueven, como en una conexión, y `headSize` cambia su punta. No lleva `carry`.
- **Comentario:** `comment id "Texto" [on: idDelElemento, by: Nombre, at: 2026-12-14T10:00:00Z, resolved] @ x,y`, con sus respuestas indentadas: `reply "Texto" [by: Nombre, at: …]`. Los comentarios **nunca** se dibujan al exportar; solo los muestra el panel.
- El texto también se acepta al final (`comment c1 @ 300,40 [on: api] "¿Va?"`); la forma canónica lo pone antes de los atributos.

```
flow right
api "Core API"
db "Base de datos"
api -> db : SQL

shape r1 rect "Revisar" [width: 160, height: 60, color: amber, fill, group: g1] @ 40,20
shape n1 text "Nota libre" @ 40,100
shape a1 arrow [color: red] @ 40,140 -> 220,140

comment c1 "¿Esto va en Cloud Run?" [on: api, by: Ana, at: 2026-12-14T10:00:00Z] @ 300,40
  reply "Sí, con min 1" [by: Luis]
```

## 7b. Animación (todos los tipos)

El bloque `animate` guarda el guion de la reproducción. Va sin indentar, en cualquier tipo de diagrama, y en JSON es el campo `animate`.

- **Cabecera:** `animate [preset] [duración] [loop|once]`. Presets: `build` (los elementos aparecen acumulándose), `walkthrough` (un paso resaltado y el resto atenuado), `pulse` (todo visible y las conexiones en marcha) y, con `format 2` o `3`, `scene` (todo visible y solo se mueven las acciones). La duración total lleva `s` o `ms` (`8s`, `800ms`) y estira o encoge todos los tiempos por igual. Todo es opcional.
- **Pasos** (indentados, uno por línea): `step a, b` revela esos ids. `step a -> c` también marca la conexión (sus extremos cuentan como ids del paso). Una parte sin id (un mensaje, una rama, una serie) se nombra por su ruta JSON: `step steps.2`. Opcionales al final: `: Etiqueta` (el texto que se ve bajo el dibujo mientras dura el paso, en `build`, `walkthrough` y `scene`) y `hold 2s` (cuánto se queda el paso; sin él, 1,7 segundos, o 2,6 con texto).
- **Acciones** (con `format 2` o `3`), indentadas debajo de su paso: mandar un paquete, reproducir una animación, cambiar un aspecto, mostrar u ocultar. Con ellas el paso puede ir sin ids: `step : "Sale el pedido"`. Están en **Animaciones, paquetes y acciones**; las de `format 3`, en **Datos, cuerpos y vistas (format 3)**.
- Sin pasos, el orden es automático: según las conexiones y, si no hay, de arriba abajo y de izquierda a derecha.

```
animate build 8s loop
  step api, db
  step api -> db : "Consulta SQL" hold 2s
```

JSON equivalente: `"animate": { "preset": "build", "durationMs": 8000, "loop": true, "steps": [{ "ids": ["api", "db"] }, { "ids": ["api", "db"], "edges": [{ "from": "api", "to": "db" }], "label": "Consulta SQL", "holdMs": 2000 }] }`. Un nodo llamado `animate` se declara con el prefijo `node`.

## 7c. Animaciones, paquetes y acciones (`motion`, `packet`, `icon`, `send`, `play`, `set`, `show`, `hide`)

Todo esto pide `format 2`; las acciones nuevas (`count`, `write`, `camera`, `insert`, `update`, `delete`, `select`, `data` y los valores de medidor en `set`) y los campos de un paquete piden `format 3` (ver **Datos, cuerpos y vistas (format 3)**). Primero se define arriba del archivo lo que se va a usar; después, dentro de `animate`, cada paso dice qué pasa y en qué orden.

```
architecture right format 2
title "Compra"

color marca "#c33c00"

style node [shadow: soft]
style .critico [fill: "#fde8e8", stroke: marca, weight: 2.5]
style .pago [color: marca, weight: 3.5, line: dashed]

motion latido 600ms
  at 0% [scale: 1]
  at 50% [scale: 1.1, ease: out]
  at 100% [scale: 1]

packet pedido "Pedido" [color: amber, size: 20]
packet recibo [color: green]

app "App" [tech: react]
api "API" [tech: nestjs, class: critico]
db "Pedidos" [tech: postgres]

app -> api : Paga [class: pago]
api -> db : Guarda

animate scene loop
  step : "Sale el pedido"
    send pedido app -> api [over: 1s]
      play latido on api
      send pedido api -> db [over: 800ms]
        set db [fill: "#e3f4e1", over: 300ms]
  step : "Vuelve el recibo" hold 2s
    send recibo db -> api -> app
```

Se lee así: el pedido llega a la API; al llegar, la API late y otro pedido sale hacia la base; cuando ese llega, la base se pone verde. El primer paso dura 1000 + 800 + 300 = 2100 ms y el segundo, 2000 ms.

Tres escenas completas para copiar: `examples/pedido-con-paquetes.oak`, `examples/incidente-con-alarma.oak` y `examples/despliegue-sin-corte.oak`.

### `motion`: una animación propia

`motion nombre duración` y, debajo, un punto por línea: `at 50% [propiedades, ease: …]`. Con `format 3` puede llevar además `[burst: N]` después de la duración: `motion explosion 900ms [burst: 14]` hace salir de 4 a 40 chispas desde el centro de la pieza.

- Los puntos van en orden, de `0%` a `100%`, sin repetirse; aceptan decimales (`at 12.5%`). Lo que un punto no nombra se calcula entre sus vecinos. Si falta `0%` o `100%`, vale lo que la pieza muestra en ese momento.
- `ease` dice cómo se **llega** a ese punto: `linear`, `in` (arranca lento), `out` (frena al final), `smooth` (las dos; es el normal), `back` (se pasa un poco y vuelve) o una curva propia de cuatro números, `ease: [0.2, 0.9, 0.3, 1.2]`: el primero y el tercero de 0 a 1, los otros de -2 a 3.
- `none`, `dashes`, `dot` y `glow` son nombres de Oak: no se pueden definir.
- `scale`, `rotate`, `x` e `y` mueven solo el dibujo: ni la caja guardada ni la ruta de sus flechas cambian. `rotate` se suma al giro fijo. Con `format 3`, `scaleX` y `scaleY`, de -4 a 4, cambian el ancho y el alto por separado y multiplican a `scale`.

Hay dos maneras de usarla. **Siempre**: `[motion: latido]` en una pieza o en un estilo; se repite sin fin aunque el archivo no tenga `animate`. **En un momento**: `play latido on api` dentro de un paso.

Qué puede cambiar cada pieza:

| Propiedad | Caja | Forma libre | Conexión | Relación de er y class | Flecha libre | Cambia |
|---|---|---|---|---|---|---|
| `scale`, `scaleX`, `scaleY`, `rotate`, `x`, `y` | sí | sí | — | — | — | de a poco |
| `opacity`, `weight` | sí | sí | sí | sí | sí | de a poco |
| `fill`, `stroke`, `textColor` | sí | — | — | — | — | de a poco |
| `color` | — | sí | sí | sí | sí | de a poco |
| `shadowColor`, `shadowX`, `shadowY`, `shadowBlur`, `shadowOpacity`, `radius` | sí | sí | — | — | — | de a poco |
| `blur`, `glow` | sí | sí | — | — | — | de a poco |
| `shadow` | sí | sí | — | — | — | de golpe, solo en `set` |
| `dash`, `line` | sí | sí | sí | — | sí | de golpe, solo en `set` |
| `fillTo` | sí | — | — | — | — | de golpe, solo en `set` |

`scale` va de 0 a 4, `scaleX` y `scaleY` de -4 a 4, `rotate` de -3600 a 3600 grados, `x` e `y` de -4000 a 4000 píxeles, `blur` de 0 a 12 y `glow` de 0 a 24, los dos con `format 4`; el resto, como en un estilo. Las zonas, los carriles y los namespaces solo cambian su `opacity`.

Una animación puede mezclar propiedades: cada pieza toma solo las suyas. Es un error usarla donde no cambia nada, y también dar a `set` una propiedad que esa pieza no tiene.

```
motion alarma 800ms
  at 0% [shadowColor: red, shadowX: 0, shadowY: 0, shadowBlur: 0, shadowOpacity: 0.9]
  at 100% [shadowBlur: 40, shadowOpacity: 0, ease: out]
motion tiembla 400ms
  at 0% [x: 0]
  at 25% [x: -5, rotate: -1]
  at 75% [x: 5, rotate: 1]
  at 100% [x: 0, rotate: 0]
```

### `packet`: lo que viaja por una conexión

`packet nombre "Texto" [atributos]`. El texto y los atributos son opcionales: sin nada es un punto de color. En una `pill` el texto va dentro; en las otras figuras, dentro si cabe (`$`, `OK`) y arriba de la línea si no.

| Atributo | Valores |
|---|---|
| `shape` | `circle` (por defecto), `square`, `diamond`, `hexagon`, `pill` o `none`, que deja solo el icono |
| `icon` | cualquier icono de Oak o uno propio, `own:caja`; la forma queda de fondo |
| `color`, `textColor` | un color para la forma y otro para lo que lleva dentro |
| `size` | de `6` a `64` píxeles; `14` si no se escribe |
| `trail` | bandera: deja una estela del mismo color |

Con `format 3` un paquete añade `open`, `headers`, `body` y sus campos indentados (`nombre: valor [private]`); están en **Datos, cuerpos y vistas (format 3)**.

Un paquete viaja una vez con `send`, dentro de un paso, o pasa siempre con `carry` en la conexión:

```
flow right format 2
packet dato [color: teal, size: 10, trail]
leer "Leer"
guardar "Guardar"
leer -> guardar [carry: dato, every: 900ms, speed: fast]
```

### `icon`: un icono propio

`icon caja "<svg viewBox='0 0 24 24'>…</svg>"` y se usa con `[icon: own:caja]` en una caja o en un paquete. Lo normal es soltar un archivo `.svg` en el editor, que escribe la línea. A mano, usa comillas simples dentro del SVG para no tener que escribir `\"`.

Solo quedan las formas y los degradados (`g`, `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `linearGradient`, `radialGradient`): los textos, las imágenes, las hojas de estilo y los enlaces se quitan. Usa `currentColor` para que tome el color de la pieza. Un SVG mal formado, con más de 500 elementos o sin `viewBox` ni tamaño se rechaza entero.

### Las acciones de un paso

| Acción | Qué hace |
|---|---|
| `send pedido app -> api -> db` | el paquete viaja por esas conexiones y desaparece al llegar |
| `play latido on api`, `play brilla on app -> api` | reproduce una animación ahí |
| `set api [fill: green]`, `set app -> api [color: red]` | cambia el aspecto y lo deja así hasta el fin de la vuelta |
| `show api, app -> api [with: grow]` | hace aparecer esas piezas |
| `hide api [with: slide-down]` | las hace desaparecer |
| `count ventas 0 -> 1000 [before: "$", after: " CLP", with: up]` | el número del título de una caja o forma (`format 3`) |
| `write pedido "Pagado" [with: fade]` | cambia el subtítulo de una caja, su título con `on: title`, o el texto de una forma (`format 3`) |
| `camera api [zoom: 1.6, cut]`, `camera all`, `camera follow pedido [zoom: 1.6]` | lo que se ve en el jugador (`format 3`) |
| `insert pedidos 1013, Polera, …` | agrega una fila a un `dataset` (`format 3`) |
| `update pedidos 1012 [estado: pagado]` | cambia celdas de la fila con esa clave (`format 3`) |
| `delete pedidos 1013` | quita la fila (`format 3`) |
| `select pedidos [estado: pagado]` | marca las filas que cumplen y atenúa el resto hasta el siguiente paso (`format 3`) |
| `data pedido "POST /cobros" [id: 1042, token: none]` | cambia el título y los campos de un paquete (`format 3`) |
| `value stock 2` | cambia un dato del escenario y su etiqueta (`format 3`) |
| `set api [cpu: 80, over: 3s]` | además del aspecto, mueve los medidores de la caja (`format 3`) |

Las acciones nuevas se explican en **Datos, cuerpos y vistas (format 3)**.

**La indentación manda.** Las acciones del mismo nivel empiezan juntas. Una más indentada empieza **cuando termina** la de arriba:

- **Encadenar**: lo que va debajo de un `send` ocurre cuando el paquete llega. Así un paquete hace latir una caja, la pinta o se convierte en otro.
- **Dividir**: dos `send` debajo del mismo `send`.
- **Juntar**: dos `send` al mismo nivel, y lo que sigue en el paso siguiente, que espera al más largo.

Las opciones van entre corchetes, al final; en `set`, junto a las propiedades. Los tiempos llevan `s` o `ms`:

| Opción | Dónde | Qué dice | Sin ella |
|---|---|---|---|
| `over` | todas | cuánto dura: el viaje completo en `send`, **una** repetición en `play`, el cambio en las demás | `value`, 400 ms; `send`, 900 ms por tramo; `play`, lo que dura su animación; `set`, 250 ms; `show` y `hide`, 400 ms |
| `delay` | todas | cuánto espera antes de empezar | 0 |
| `ease` | todas menos `play`, `write`, `value` | la curva del viaje o del cambio, como en `motion` | `smooth` |
| `count`, `every` | `send` | cuántos paquetes salen y cada cuánto | 1 y 200 ms |
| `times` | `play` | cuántas veces se repite | 1 |
| `with` | `show`, `hide`, `count`, `write` | la transición (`fade`, `grow`, `draw`, `slide-…`; en `count`: `up`, `wheel`, `jump`; en `write`: `fade`, `type`, `flip`) | `fade`; en `count`, `up` |
| `zoom`, `cut` | `camera` | acercamiento de 1 a 4 y cambio inmediato | 1.6 y falso |

Un `send` termina cuando llega el **último** paquete: `delay + (count - 1) × every + over`. Un `play`, en `delay + times × over`. Un paso con acciones dura hasta que termina la última, o su `hold` si es más largo.

Transiciones de `with`: `fade`, `grow` (crece desde el centro), `draw` (se dibuja la línea; solo conexiones) y `slide-left`, `slide-right`, `slide-up`, `slide-down` (se mueve 24 píxeles hacia ese lado mientras aparece o se va). Solo las cajas y las formas libres crecen o se mueven: en una conexión, una flecha libre, una zona, un carril o un namespace, `grow` y las `slide-…` se ven como `fade`.

- **Cómo empieza una pieza.** Lo decide su primera acción: si es `show`, empieza oculta. Una conexión que ningún `show` ni `hide` nombra acompaña a sus dos cajas: se dibuja con la última que aparece, o con el primer `send` que la recorre, y se va con la primera que se oculta. Si un `set` cambia su `opacity`, queda en tus manos. En la imagen quieta se ve siempre todo.
- **Qué conexión.** `a -> b` es la primera del archivo en ese sentido; si no hay, la primera al revés, y el paquete la recorre al revés. Un `send` no usa flechas libres; en `play`, `set`, `show` y `hide` una flecha libre se nombra por su id.
- **Qué pieza.** Un id se busca primero entre las cajas, después entre las zonas, los carriles y los namespaces, y al final entre las formas libres.
- Un `send` de varios tramos reparte su tiempo según el largo de cada uno, y no se ve mientras cruza la caja del medio.
- Gantt, sequence, mindmap, gitgraph, chart y wireframe no tienen conexiones de este tipo: ahí `send` es un error, y las otras acciones sirven para las formas libres. Con `format 3`, en `sequence` los paquetes viajan por los mensajes.
- **Mensajes de `sequence`** (con `format 3`): el envío número n de `a` a `b` toma el mensaje número n de `a` a `b`, también dentro de los bloques. Se cuentan por su hora de inicio y, si empatan, por el orden del archivo; después del último se vuelve al primero. Cada tramo de un camino cuenta para su propio par y `count` es un solo envío. Si no hay mensajes en ese sentido, se usan los del otro, al revés. Cada vuelta, escenario y toque cuenta desde el primero. `play`, `set`, `show` y `hide` sobre `a -> b` nombran el primer mensaje.

```
architecture right format 2
packet pago [icon: payment, color: teal, size: 26]
packet acuse "OK" [color: green, shape: pill]

web "Web"
api "API"
banco "Banco"
correo "Correo"
web -> api
api -> banco
api -> correo

animate scene loop
  step : "El pago se divide"
    send pago web -> api
      send pago api -> banco [ease: out]
        send acuse banco -> api [delay: 200ms]
      show correo [with: slide-right]
        show api -> correo [with: draw, over: 600ms]
  step : "Tres correos seguidos"
    send acuse api -> correo [count: 3, every: 300ms]
      set correo [stroke: green, weight: 2.5, over: 600ms, ease: back]
```

### Quién gana cuando dos cosas cambian lo mismo

Cada propiedad de cada pieza muestra la capa activa más alta. De abajo arriba:

1. Su aspecto, con sus estilos.
2. Su animación continua (`[motion: …]`).
3. `set`, `show` y `hide`: desde que empiezan hasta el fin de la vuelta.
4. `play`: solo mientras dura. Al terminar se vuelve a ver lo de abajo.

Dentro de una capa gana la acción que empezó después; si empezaron juntas, la escrita después. Un `set` parte del valor que se ve cuando empieza.

### Las acciones con cada preset

Sin preset, un archivo con acciones usa `scene`.

| Preset | Qué pasa |
|---|---|
| `scene` | todo a la vista; solo se mueven las acciones |
| `build` | lo que nombran el paso y sus acciones aparece al empezar el paso; si algo aparece, las acciones esperan 480 ms |
| `walkthrough` | el paso se resalta y las acciones corren dentro |
| `pulse` | no tiene pasos: las acciones no corren |

### En qué archivos se ve

El editor, el SVG animado, el HTML, GIF, WebP, WebM y MP4 muestran lo mismo en el mismo instante. PNG, PDF y el SVG quieto muestran el dibujo completo, antes de la primera acción y sin paquetes; también quien pide menos movimiento en su equipo. El marco crece para que quepa todo lo que se mueve. GIF, WebP, WebM y MP4 llevan 20 cuadros por segundo hasta 20 segundos de vuelta, 10 hasta 40 y 5 hasta 60: si algo dura menos de dos cuadros puede no verse. Con `once` y acciones, el GIF y el WebP se reproducen una sola vez.

Lo que no para nunca (`every` y la duración de una animación propia) va al tiempo que escribes, y un GIF o un video dura hasta que todo vuelve a empezar junto: unos 2 segundos como mínimo. Si en 20 segundos los tiempos no coinciden en un cuadro entero, Oak los cambia un 2 % como máximo para que la vuelta cierre. Si eso no alcanza, prueba lo mismo hasta 40 segundos y después hasta 60. Y si coincidieran todavía más tarde, los cambia lo menos que puede. Con pasos, o con una duración total escrita en `animate`, manda esa duración y lo que no para va un poco más rápido o más lento para caber en ella, pero la vuelta nunca es más corta que el `every` o la animación más lentos.

Las conexiones sin movimiento propio son la excepción. En un archivo sin `animate`, las salidas animadas las muestran en marcha, con guiones que corren; en el HTML quedan quietas y solo se mueve lo que tiene `motion` o `carry`.

### Lo que no existe

Al dibujar, un paquete sin definición es un punto, uno con un icono que no existe se dibuja sin él, un `play` sin su animación no hace nada y una acción sin su pieza no se dibuja, pero lo indentado debajo sigue a su hora. `validate`, el editor de texto y guardar con las tools lo dan como error, con una sugerencia.

### Límites

Pasar uno es un error en su línea o un aviso, nunca un recorte en silencio.

| Cosa | Máximo |
|---|---|
| Animaciones y paquetes | 100 de cada uno por archivo |
| Puntos de una animación | 20 |
| Duración de una animación | de 100 ms a 60 s |
| Acciones | 200 por diagrama, en 8 niveles |
| Tramos de un `send` | 12 |
| Paquetes a la vez en pantalla | 60 |
| `count` y `times` | 600 |
| Cambios que se escriben en una vuelta, contando cada repetición de cada pieza | 200 000; lo que pasa de ahí se avisa y solo se dibujan sus primeras veces |
| Una vuelta con acciones | 60 s |
| Iconos propios | 40 por archivo, de 32 KB cada uno y 256 KB en total |

Los paquetes que pasan siempre (`carry`) no cuentan para los 60 en pantalla.

### En JSON

`motions`, `packets` e `icons` van en la raíz, junto a `colors` y `styles`; las acciones, en `actions` de cada paso, y lo indentado, en `then`. Los tiempos son milisegundos enteros. `on` es un id o `{ "from", "to" }`; en `show` y `hide`, una lista. En un punto de `motion` van `scaleX` y `scaleY`, y la animación lleva `burst` si lo pide. Las acciones de `format 3` tienen sus propios campos: `count {on, from, to, before?, after?, with?}`, `write {on, text, part?, with?}`, `camera {to?|follow?, zoom?, cut?}`, `insert {data, row}`, `update {data, key, cells}`, `delete {data, key}`, `select {data, where}`, `data {packet, title?, fields}`, `value {data, to}` y `set {…, metrics?}`. Tabla completa en `docs/GUIDE.md` y en **Datos, cuerpos y vistas (format 3)**.

```json
{
  "type": "architecture", "direction": "right", "format": 2,
  "motions": { "latido": { "durationMs": 600, "frames": [ { "at": 0, "scale": 1 }, { "at": 50, "scale": 1.1, "ease": "out" }, { "at": 100, "scale": 1 } ] } },
  "packets": { "pedido": { "label": "Pedido", "color": "amber", "size": 20 } },
  "nodes": [ { "id": "app", "title": "App" }, { "id": "api", "title": "API" } ],
  "edges": [ { "from": "app", "to": "api" } ],
  "animate": { "preset": "scene", "loop": true, "steps": [
    { "label": "Sale el pedido", "actions": [
      { "do": "send", "packet": "pedido", "path": ["app", "api"], "overMs": 1000, "then": [
        { "do": "play", "motion": "latido", "on": "api" },
        { "do": "set", "on": { "from": "app", "to": "api" }, "look": { "color": "green" }, "overMs": 300 }
      ] }
    ] }
  ] }
}
```

### Con el agente y el editor

`animation_edit` agrega, cambia, mueve, indenta y quita acciones dentro de los pasos; `motion_define` y `packet_define` hacen las animaciones, los paquetes y los iconos. Al renombrar un elemento sus acciones lo siguen, y al borrarlo salen con él.

### Para que se entienda

- Una idea por paso, con un texto corto. De tres a seis pasos bastan casi siempre.
- El movimiento cuenta algo: un paquete es un dato, un latido es que algo recibió, un cambio de color es que algo quedó distinto. Lo que no cuenta nada se queda quieto.
- Deja un `hold` de 2 a 4 segundos en el último paso, para que se alcance a leer antes de volver a empezar.

## 7d. Datos, cuerpos y vistas (format 3)

`format 3` va en la primera línea (`architecture right format 3`) y trae todo lo de `format 2` y, además, tablas de datos, cuerpos, campos de paquetes, endpoints, escenarios, `on tap`, trazas, latencias, tablas vivas, medidores, mapas de calor, acciones nuevas, gráficos con datos, `sankey` y `topic`. Sin `format 3`, una palabra nueva sigue siendo el nombre de una caja y ningún archivo viejo cambia.

Las definiciones nuevas (`dataset`, `body`, `scenario`, `on`, `trace`, `heat`) y `data` en un gráfico o un `sankey` ocupan el inicio de la línea: una caja con ese nombre se escribe con prefijo `node` (`node data "Dato"`). Una línea `word -> x` sigue siendo una conexión. Las columnas de un `dataset`, los campos de un paquete y los ids de las definiciones pueden ser cualquier palabra o texto entre comillas.

Tres ejemplos completos para copiar: `examples/compra-con-datos.oak`, `examples/compra-con-escenarios.oak` y `examples/compra-interactiva.oak`.

### `dataset`: una tabla de datos

```
architecture right format 3
dataset pedidos "Pedidos de prueba"
  columns id number, producto text, pagado bool
  row 1001, Zapatillas, true
  row 1002, "Polera, azul", none

api "API"
```

- `dataset id ["Título"]`, y debajo `columns nombre tipo, …` y una fila por línea: `row celda, celda, …`.
- Tipos: `text` (el de siempre), `number` y `bool`. `none` es `null`; `"none"` entre comillas es el texto. Un texto que parece número queda como texto si la columna es `text`.
- La primera columna es la clave de la fila: no puede quedar vacía ni repetirse. Un error es una fila con otra cantidad de celdas, una celda de otro tipo, una columna repetida o una clave repetida. Límites: 20 datasets, 30 columnas y 500 filas en cada uno.
- La imagen quieta muestra los datos del principio. Las tablas vivas, los gráficos y los medidores los leen; las acciones `insert`, `update`, `delete` y `select` los cambian durante la reproducción.

```json
{
  "type": "architecture", "format": 3,
  "datasets": {
    "pedidos": {
      "title": "Pedidos de prueba",
      "columns": [ { "name": "id", "type": "number" }, { "name": "producto", "type": "text" }, { "name": "pagado", "type": "bool" } ],
      "rows": [ [1001, "Zapatillas", true], [1002, "Polera, azul", null] ]
    }
  },
  "nodes": [ { "id": "api", "title": "API" } ],
  "edges": []
}
```

### `body`: el texto de un mensaje

```
architecture right format 3
cliente "Cliente"
api "API"
cliente -> api : POST /pedidos [body: pedido]

body pedido json [type: "application/json", title: "Pedido"] """
{ "id": 1 }
"""
```

- `body id formato ["…"] """` y el texto en las líneas siguientes; el `"""` de cierre va solo en su línea. Entre las comillas todo es texto crudo: no hay comentarios ni escapes, se guardan las líneas vacías y `\r\n` se lee como `\n`.
- Formatos: `json`, `xml`, `yaml`, `csv`, `form`, `multipart`, `sql`, `graphql` y `text`. Atributos opcionales: `type` (tipo MIME) y `title`. Límites: 100 cuerpos de 64 KB cada uno.
- Si el texto tiene una línea `"""`, no sirve el bloque: se escribe como texto entre comillas después del formato, `body x text "a\n\"\"\"\nb"`, y el lector lo acepta igual.
- Se usa con `[body: pedido]` en una conexión, un mensaje de secuencia, un endpoint o un paquete. Un nombre que no existe se trata como un `class` que no existe: al dibujar se ignora con un aviso, y `validate` lo da como error.
- La imagen quieta muestra el diagrama completo; el cuerpo se abre en el panel del jugador, nunca se dibuja entero encima.

```json
{
  "type": "architecture", "format": 3,
  "bodies": { "pedido": { "format": "json", "type": "application/json", "title": "Pedido", "text": "{ \"id\": 1 }" } },
  "nodes": [ { "id": "cliente", "title": "Cliente" }, { "id": "api", "title": "API" } ],
  "edges": [ { "from": "cliente", "to": "api", "label": "POST /pedidos", "body": "pedido" } ]
}
```

### Campos de un paquete

```
architecture right format 3
packet pedido "POST /pedidos" [open: arrive, headers]
  producto: "Zapatillas"
  total: 45990
  token: "tok_9f2" [private]
cliente "Cliente"
api "API"
cliente -> api

animate scene loop
  step : "Sale el pedido"
    send pedido cliente -> api
  step : "La API responde con otros datos" hold 2s
    data pedido "POST /cobros" [id: 1042, token: none]
```

- Las líneas indentadas bajo `packet` son sus campos: `nombre: valor`, con `valor` de una celda (texto, número, `true`, `false`, `none`). `[private]` marca un campo privado: se dibuja `•••` y su valor nunca se escribe en el SVG. Un campo con nombre de secreto (`password`, `token`…) se oculta igual aunque no lleve `[private]`. Hasta 12 campos, sin nombres repetidos.
- `[open: arrive, headers]` hace que el paquete se abra al llegar y muestra sus cabeceras: `Content-Type` sale del cuerpo del paquete, y `Authorization` solo aparece si un campo se llama como `token` o `authorization`. Las cabeceras necesitan un título de llamada (`POST /pedidos`). `open: always` (o `open` a secas) lo mantiene abierto. `body: cuerpo` le pone un cuerpo definido con `body`.
- La acción `data pedido "POST /cobros" [id: 1042, token: none]` cambia desde ese momento el título y los campos del paquete; `none` quita un campo.
- JSON: en `packets[id]` van `fields: [{ name, value, private? }]`, `open: "arrive" | "always"`, `headers` (booleano) y `body`. La imagen quieta no abre paquetes.

### Endpoints y latencia

```
architecture right format 3
cliente "Cliente"
api "API"
  endpoint crear POST /pedidos [status: 201, body: pedido, note: "Crea un pedido"]
  endpoint listar GET /pedidos
body pedido json "{\"id\": 1}"
cliente -> api : POST /pedidos [latency: 20ms]
```

- Un `endpoint` es una línea hija de una caja: `endpoint id MÉTODO ruta [status, body, note]`. Métodos: `GET POST PUT PATCH DELETE HEAD OPTIONS WS GRPC EVENT`. Hasta 12 por caja. `status` va de 100 a 599. El id de la fila se nombra como `api.crear` en una conexión, un `send`, un `play` y un `set`.
- JSON: en el nodo, `endpoints: [{ id, method, path, status?, body?, note? }]`.
- `api -> base [latency: 20ms]` pone la latencia de la llamada en la conexión; se dibuja como un texto chico sobre la línea. JSON: `latencyMs`. Va de 0 a 3 600 000 ms (una hora). La usan las trazas.

```json
{
  "type": "architecture", "format": 3,
  "bodies": { "pedido": { "format": "json", "text": "{\"id\": 1}" } },
  "nodes": [
    { "id": "cliente", "title": "Cliente" },
    { "id": "api", "title": "API", "endpoints": [ { "id": "crear", "method": "POST", "path": "/pedidos", "status": 201, "body": "pedido", "note": "Crea un pedido" } ] }
  ],
  "edges": [ { "from": "cliente", "to": "api", "label": "POST /pedidos", "latencyMs": 20 } ]
}
```

### Las acciones nuevas

Las acciones nuevas piden `format 3`, van en el mismo lugar que las de `format 2` y aceptan `delay`, `over`, `ease` y la indentación que encadena, divide y junta (ver **Las acciones de un paso** en 7c).

| Acción | Qué hace |
|---|---|
| `count ventas 0 -> 1000 [before: "$", after: " CLP", with: up]` | cuenta el número del título de una caja o forma. `with`: `up` (por defecto), `wheel`, `jump`. Dura 1200 ms si no se dice `over`. El separador de miles es el del idioma del documento. JSON: `{ "do": "count", "on": "ventas", "from": 0, "to": 1000, "before": "$", "after": " CLP", "with": "up" }` |
| `write pedido "Pagado" [with: fade]` | cambia el subtítulo de una caja, su título con `[on: title]`, o el texto de una forma libre. `with`: `fade` (por defecto), `type`, `flip`. Dura 500 ms si no se dice `over`. JSON: `{ "do": "write", "on": "pedido", "text": "Pagado", "part": "subtitle", "with": "fade" }` |
| `camera api [zoom: 1.6, cut]`, `camera all`, `camera follow pedido [zoom: 1.6]` | lo que se ve en el jugador: una pieza, todo el diagrama o el paquete del siguiente `send` de ese nombre hasta que llega. `zoom` va de 1 a 4 (1.6 por defecto); `cut` cambia de una vez, sin animación; dura 800 ms si no se dice `over`. JSON: `{ "do": "camera", "to": "api", "zoom": 1.6, "cut": true }` (sin `to` ni `follow` es `camera all`; con `follow`) |
| `insert pedidos 1013, Polera, none, 9` | agrega una fila al `dataset`; se ve en todas las tablas y gráficos que lo muestran. JSON: `{ "do": "insert", "data": "pedidos", "row": [1013, "Polera", null, 9] }` |
| `update pedidos 1012 [estado: pagado]` | cambia celdas de la fila con esa clave. JSON: `{ "do": "update", "data": "pedidos", "key": 1012, "cells": { "estado": "pagado" } }` |
| `delete pedidos 1013` | quita la fila con esa clave. JSON: `{ "do": "delete", "data": "pedidos", "key": 1013 }` |
| `select pedidos [estado: pagado]` | marca las filas que cumplen la condición y atenúa las demás hasta el siguiente paso. JSON: `{ "do": "select", "data": "pedidos", "where": { "estado": "pagado" } }` |
| `data pedido "POST /cobros" [id: 1042, token: none]` | cambia el título y los campos de un paquete; `none` quita un campo. JSON: `{ "do": "data", "packet": "pedido", "title": "POST /cobros", "fields": { "id": 1042, "token": null } }` |
| `value stock 2` | en un paso de un `scenario`, cambia uno de sus datos: su etiqueta pasa al valor nuevo y a naranja. Bajo `on tap` cambia los datos del escenario que se acaba de ver. En `animate` es un error: ahí no hay datos. Dura 400 ms si no se dice `over`; no lleva `ease`. JSON: `{ "do": "value", "data": "stock", "to": 2 }` |
| `set api [cpu: 80, over: 3s]` | además del aspecto, mueve los medidores de la caja. JSON: `{ "do": "set", "on": "api", "look": {}, "metrics": { "cpu": 80 }, "overMs": 3000 }` |

```json
{
  "type": "architecture", "format": 3,
  "datasets": { "pedidos": { "columns": [ { "name": "id", "type": "number" }, { "name": "producto", "type": "text" }, { "name": "estado", "type": "text" } ], "rows": [ [1012, "Zapatillas", "pendiente"] ] } },
  "motions": { "explosion": { "durationMs": 900, "burst": 14, "frames": [] } },
  "packets": { "pedido": { "label": "POST /pedidos", "fields": [ { "name": "id", "value": 1012 } ] } },
  "nodes": [ { "id": "api", "title": "API", "meter": "cpu", "value": 40, "unit": "%" } ],
  "edges": [],
  "animate": { "preset": "scene", "steps": [
    { "actions": [ { "do": "set", "on": "api", "look": {}, "metrics": { "cpu": 80 } }, { "do": "update", "data": "pedidos", "key": 1012, "cells": { "estado": "pagado" } } ] },
    { "actions": [ { "do": "camera", "to": "api", "zoom": 1.6 }, { "do": "write", "on": "api", "text": "Listo" }, { "do": "data", "packet": "pedido", "title": "POST /cobros" } ] }
  ] }
}
```

### `on tap`: tocar una pieza

```
architecture right format 3
packet pedido "Pedido"
api "API"
base "Pedidos"
api -> base

on tap api [hint: ring]
  send pedido api -> base
    camera base
```

- `on tap id [hint: ring|hand|none]` y, debajo, las acciones que corren al tocar esa pieza. Un `on tap` por pieza; el `hint` por defecto es `ring` y el anillo se marca con forma, no solo con color. Funciona en el editor, en el HTML exportado y en el visor, con mouse, toque o teclado (Enter o Space sobre la pieza).
- Mientras algo se está reproduciendo, un toque espera: no se pierde y nunca corre dos veces. La imagen quieta no muestra la pista.
- JSON: `taps: [{ on, hint?, actions }]`.

```json
{
  "type": "architecture", "format": 3,
  "packets": { "pedido": { "label": "Pedido" } },
  "nodes": [ { "id": "api", "title": "API" }, { "id": "base", "title": "Pedidos" } ],
  "edges": [ { "from": "api", "to": "base" } ],
  "taps": [ { "on": "api", "hint": "ring", "actions": [ { "do": "send", "packet": "pedido", "path": ["api", "base"], "then": [ { "do": "camera", "to": "base" } ] } ] } ]
}
```

### `scenario`: casos con su resultado esperado

```
architecture right format 3
packet post "POST /pedidos"
packet r503 "503"
packet r201 "201"
cliente "Cliente"
api "API"
base "Pedidos"
cliente -> api
api -> base

scenario caida "Base caída" [expect: 503]
  data tarjeta: buena, base: caida
  step : "El cliente compra"
    send post cliente -> api [over: 800ms]
      send post api -> base [over: 800ms]
  step : "Responde 503, justo lo esperado" hold 2400ms
    send r503 api -> cliente [over: 800ms]

scenario normal "Compra normal" [expect: 201]
  data stock: 3, reservas: 1 [on: base]
  data total: 46 [travels: true]
  data moneda: CLP
  step : "Compra" hold 2s
    send post cliente -> api
      value total 54
      send post api -> base
        value stock 2
          send r201 api -> cliente
```

- `scenario id ["Título"] [expect: texto o número]` y debajo líneas `data clave: valor, …` (opcionales) y pasos `step …` iguales a los de `animate`, con sus acciones. Van después del dibujo, sin indentar. Hasta 20 escenarios, sin ids repetidos.
- `data` dice con qué valores empieza el escenario. Se leen en una nota bajo el dibujo y, si se dice dónde, también en el dibujo:
  - `data stock: 3 [on: base]` pone el dato en una etiqueta sobre el borde de abajo de esa caja (o forma, zona o endpoint), desde el primer instante.
  - `data total: 46 [travels: true]` lo pone sobre cada paquete que lleva un `send`, con el valor de ese momento.
  - Un dato se ve en un solo lugar: `on` y `travels` no van juntos. Los datos de una misma línea comparten su lugar; para otro lugar va otra línea `data`. Sin lugar, el dato queda solo en la nota.
  - Un dato con nombre privado (ver **Privacidad**) se dibuja `•••`.
- `value stock 2`, en un paso, cambia el dato desde ese momento (ver **Las acciones nuevas**).
- El jugador deja elegir uno o correr todos seguidos. Con `expect`, se mira la etiqueta del último paquete que llega a la pieza que mandó el primero: si coincide —un número vale como palabra entera, `503 Sin servicio` responde `503`— se marca «como esperado»; si no, «no como esperado». La marca lleva texto y forma, no solo color.
- La imagen quieta no muestra escenarios ni sus marcas. Un formato animado muestra uno con `render archivo.oak --formats gif --scenario id`.
- JSON: `scenarios: [{ id, title?, expect?, data?, seen?, steps }]`. `seen` dice dónde se ve cada dato de `data`: `{ "stock": { "on": "base" }, "total": { "travels": true } }`; uno sin lugar no va en `seen`.

```json
{
  "type": "architecture", "format": 3,
  "packets": { "post": { "label": "POST /pedidos" }, "r503": { "label": "503" } },
  "nodes": [ { "id": "cliente", "title": "Cliente" }, { "id": "api", "title": "API" }, { "id": "base", "title": "Pedidos" } ],
  "edges": [ { "from": "cliente", "to": "api" }, { "from": "api", "to": "base" } ],
  "scenarios": [
    { "id": "caida", "title": "Base caída", "expect": 503, "data": { "tarjeta": "buena", "stock": 3, "total": 46 }, "seen": { "stock": { "on": "base" }, "total": { "travels": true } }, "steps": [
      { "label": "El cliente compra", "actions": [ { "do": "send", "packet": "post", "path": ["cliente", "api"], "then": [ { "do": "send", "packet": "post", "path": ["api", "base"] }, { "do": "value", "data": "stock", "to": 2 } ] } ] }
    ] }
  ]
}
```

### Latencias y `trace`

```
architecture right format 3
cliente "Cliente"
api "API"
catalogo "Catálogo"
carro "Carro"
cliente -> api [latency: 40ms]
api -> catalogo [latency: 120ms]
api -> carro [latency: 60ms]

trace "GET /inicio" [limit: 250ms]
  cliente -> api
    api -> catalogo
    api -> carro
```

- `api -> base [latency: 20ms]` pone un texto chico con la latencia en la línea; JSON `latencyMs`. Duración en las barras: los hijos del mismo nivel corren juntos; un nivel más profundo empieza cuando lo llama el de arriba. El tiempo de una llamada es su latencia propia más la cadena más larga de sus hijos que corren uno después de otro.
- `trace "Título" [limit: 250ms]` y, debajo, llamadas `origen -> destino`, con sus hijos más indentados. Las barras van debajo del dibujo, con el total y el límite; las llamadas que deciden el total se marcan con una forma y un texto, no solo con color. Hasta 200 llamadas, 20 niveles y un límite de 1 ms a una hora.
- Sirve en `architecture` y en `flow`, y usa sus conexiones. La imagen quieta muestra la traza completa.
- JSON: `traces: [{ title, limitMs?, calls: [{ from, to, calls? }] }]`.

```json
{
  "type": "architecture", "format": 3,
  "nodes": [ { "id": "cliente", "title": "Cliente" }, { "id": "api", "title": "API" }, { "id": "catalogo", "title": "Catálogo" }, { "id": "carro", "title": "Carro" } ],
  "edges": [
    { "from": "cliente", "to": "api", "latencyMs": 40 },
    { "from": "api", "to": "catalogo", "latencyMs": 120 },
    { "from": "api", "to": "carro", "latencyMs": 60 }
  ],
  "traces": [ { "title": "GET /inicio", "limitMs": 250, "calls": [ { "from": "cliente", "to": "api", "calls": [ { "from": "api", "to": "catalogo" }, { "from": "api", "to": "carro" } ] } ] } ]
}
```

### Tabla viva

```
architecture right format 3
dataset pedidos "Pedidos"
  columns id number, producto text, total number, estado text
  row 1001, Zapatillas, 45990, pagado
  row 1002, Polera, 12990, pendiente

api "API"
base "Pedidos" [table: pedidos, show: [id, producto, total, estado], rows: 6]
api -> base
```

- Una caja muestra las filas de un `dataset`: `[table: pedidos, show: [id, producto, total, estado], rows: 6]`. `rows` va de 1 a 20 (5 por defecto); `show` elige las columnas (las 4 primeras si no se escribe).
- Las filas nuevas van al final; se ven las últimas `rows`, y si sobran se escribe «y N más» arriba. Una forma libre usa `table`, `show` y `rows: 3` en el texto; en JSON, un nodo lleva `table`, `show` y `rows`, y una forma lleva `table`, `show` y `tableRows`.
- La imagen quieta muestra los datos del principio; durante la escena sigue las acciones `insert`, `update`, `delete` y `select`.

```json
{
  "type": "architecture", "format": 3,
  "datasets": { "pedidos": { "title": "Pedidos", "columns": [ { "name": "id", "type": "number" }, { "name": "producto", "type": "text" }, { "name": "total", "type": "number" }, { "name": "estado", "type": "text" } ], "rows": [ [1001, "Zapatillas", 45990, "pagado"], [1002, "Polera", 12990, "pendiente"] ] } },
  "nodes": [ { "id": "api", "title": "API" }, { "id": "base", "title": "Pedidos", "table": "pedidos", "show": ["id", "producto", "total", "estado"], "rows": 6 } ],
  "edges": [ { "from": "api", "to": "base" } ]
}
```

### Medidores

```
architecture right format 3
packet consulta
api "API" [meter: cpu, meterAs: bar, value: 40, warn: 70, crit: 85, max: 100, unit: "%"]
base "Pedidos" [meter: cpu, meterAs: dial, value: 62, warn: 70, crit: 85, max: 100, unit: "%"]
api -> base

animate scene loop
  step : "Sube la carga" hold 2s
    send consulta api -> base
      set api [cpu: 80, over: 3s]
      set base [cpu: 92, over: 3s]
```

- Una caja lleva un medidor: `[meter: cpu, meterAs: bar, value: 40, warn: 70, crit: 85, max: 100, unit: "%"]`. `meterAs`: `bar` (por defecto), `dial`, `line` o `number`. El estado se dice con una palabra además del color. `max` es mayor que 0.
- `set api [cpu: 80, over: 3s]` mueve el medidor llamado `cpu`; puede ir junto con propiedades de aspecto: `set api [fill: red, cpu: 80]`. JSON: en el nodo van `meter`, `meterAs`, `value`, `warn`, `crit`, `max` y `unit`; en `set`, `metrics: { "cpu": 80 }`.
- La imagen quieta muestra el valor inicial.

```json
{
  "type": "architecture", "format": 3,
  "nodes": [ { "id": "api", "title": "API", "meter": "cpu", "meterAs": "bar", "value": 40, "warn": 70, "crit": 85, "max": 100, "unit": "%" }, { "id": "base", "title": "Pedidos" } ],
  "edges": [ { "from": "api", "to": "base" } ]
}
```

### La consulta de datos (`data`)

- Un gráfico o un `sankey` lee un `dataset` con `data pedidos [by: producto, sum: total, split: estado]`, sin indentar, dentro de su cuerpo. JSON: `data: { from, by?, sum?, count?, avg?, split?, x?, y?, color?, size?, max?, steps?, sort?, top? }`.
- Campos: `from` (el dataset), `by` (la columna de las categorías), `sum` o `avg` (la columna que se suma o promedia), `count` (booleano; sin `sum` ni `avg` también cuenta filas), `split` (separa las series), `x` e `y` (puntos de un `scatter`), `color` (grupo del `scatter`, valor de un `heatmap` o color de las bandas de un `sankey`), `size` (tamaño del punto), `max` (tope de color de un `heatmap`), `steps` (de 2 a 30 pasos de un embudo o columnas por las que pasa un `sankey`), `sort` (`value` o `name`) y `top` (de 1 a 500; el resto se junta en «Otros» al final).
- Se usa solo uno de `sum`, `avg` o `count`. Un `none` en una columna de números no cuenta: se salta. Con `data` no van `categories`, `series`, `points` ni `matrix`. Una columna que no existe o que no es numérica es un error que dice cuál es.
- `sort: value` ordena de mayor a menor total; `sort: name` por nombre. En un eje de texto las categorías salen como aparecen; en un eje de número o fecha, ordenadas.

### Los gráficos nuevos y los datos en un gráfico

- Primera línea `chart bar|hbar|stacked|line|area|pie|donut|combo|scatter|radar|funnel|heatmap format 3`, o bien `data ...` en el cuerpo. Los tipos de siempre son 7; los nuevos son `combo`, `scatter`, `radar`, `funnel` y `heatmap`.
- **A mano**: `categories` y `series` como siempre; un `scatter` usa una línea por punto, `points 9, 45990, pagado [size: 3, label: "Muy pagado"]` (`x, y, grupo [size, label]`). JSON: `points: [{ x, y, group?, size?, label? }]`. Un `heatmap` a mano usa `categories` como columnas y cada `series` como una fila; en JSON también acepta `matrix: { x, y, values }`.
- **Con datos**: `data pedidos [by: producto, sum: total, split: estado]`; el gráfico dibuja lo que devuelve la consulta.
- `combo`: barras de las series y una línea con el acumulado, en dos paneles con un solo eje x compartido; nunca tiene dos ejes y.
- `scatter`: un punto por fila (`x`, `y`), con `color` y `size` opcionales. Cada grupo cambia de forma y de color, con leyenda.
- `radar`: de 3 a 8 ejes (las categorías). Cada serie es un polígono con guiones distintos. Los valores negativos se dibujan como 0. Si hay menos de 3 o más de 8 ejes avisa.
- `funnel`: un paso por categoría; usa solo la primera serie y muestra el valor, el porcentaje del inicio y lo que se pierde o suma. Los negativos se dibujan como 0.
- `heatmap`: una matriz de celdas `x` por `y`; con `data` pide `x` e `y` (también valen `by` y `split`) y un valor. Si varias filas caen en la misma celda, `sum` las suma, `avg` y `color` las promedian y `count` las cuenta; `max` fija el tope de color. Las celdas vacías quedan como huecos. Tiene leyenda de color.
- Con `format 3`, una torta o dona tiene como máximo 6 partes contando «Otros»: si hay más categorías, quedan las 5 más grandes y el resto se junta en «Otros». Los porcentajes se reparten con el método del mayor resto y suman 100; la dona escribe el total en el hueco.
- Las líneas y las áreas necesitan un eje ordenado (número o fecha); si las categorías son nombres, avisa y se dibujan igual.
- Un gráfico como forma libre va en cualquier tipo de diagrama y sigue las filas en vivo del dataset durante la escena: `shape ventas chart "Ventas" [chart: stacked, data: pedidos, by: producto, sum: total, split: estado, width: 420, height: 260] @ 400,0`. Necesita `chart` y `data`; `width` y `height` son el tamaño de la caja; el texto es el título. JSON: `{ "id": "ventas", "kind": "chart", "chart": "stacked", "text": "Ventas", "data": { "from": "pedidos", "by": "producto", "sum": "total", "split": "estado" }, "width": 420, "height": 260, "x": 400, "y": 0 }`.
- La imagen quieta de un gráfico con datos muestra los datos del principio; el gráfico como forma libre, su estado inicial.

```
chart combo format 3
dataset pedidos "Pedidos"
  columns id number, producto text, hora number, total number, estado text
  row 1001, Zapatillas, 9, 45990, pagado
  row 1002, Polera, 9, 12990, pagado
  row 1003, Mochila, 10, 29990, rechazado
data pedidos [by: hora, sum: total, sort: name]
```

```
chart heatmap format 3
dataset dia "Un día"
  columns servicio text, hora number, latency number
  row tienda, 14, 523
  row api, 14, 665
  row pagos, 14, 612
  row pedidos, 14, 65
data dia [x: hora, y: servicio, color: latency, max: 900]
```

```
architecture down format 3
dataset pedidos "Pedidos"
  columns id number, producto text, estado text, total number
  row 1001, Zapatillas, pagado, 45990
  row 1002, Polera, pagado, 12990
  row 1003, Mochila, rechazado, 29990

api "API" [tech: nestjs]
base "Pedidos" [tech: postgres]
api -> base

shape ventas chart "Ventas" [chart: stacked, data: pedidos, by: producto, sum: total, split: estado, width: 420, height: 260] @ 0,90
```

```json
{
  "type": "chart", "format": 3, "title": "Ventas por hora", "kind": "combo", "unit": "M CLP",
  "datasets": { "pedidos": { "columns": [ { "name": "hora", "type": "number" }, { "name": "total", "type": "number" } ], "rows": [ [9, 58980], [10, 45990] ] } },
  "data": { "from": "pedidos", "by": "hora", "sum": "total", "sort": "name" }
}
```

```json
{
  "type": "architecture", "format": 3,
  "datasets": { "pedidos": { "columns": [ { "name": "id", "type": "number" }, { "name": "producto", "type": "text" }, { "name": "total", "type": "number" }, { "name": "estado", "type": "text" } ], "rows": [ [1001, "Zapatillas", 45990, "pagado"], [1003, "Mochila", 29990, "rechazado"] ] } },
  "nodes": [ { "id": "api", "title": "API" } ],
  "edges": [],
  "shapes": [ { "id": "ventas", "kind": "chart", "chart": "stacked", "text": "Ventas", "data": { "from": "pedidos", "by": "producto", "sum": "total", "split": "estado" }, "width": 420, "height": 260, "x": 0, "y": 90 } ]
}
```

### Mapa de calor (`heat`)

```
architecture right format 3
dataset dia "Un día"
  columns servicio text, hora number, latency number
  row api, 14, 665
  row pagos, 14, 612
  row pedidos, 14, 65

api "API"
pagos "Pagos"
pedidos "Pedidos"
api -> pagos
api -> pedidos

heat latency [data: dia, on: servicio, time: hora, max: 900]
```

- `heat métrica [data: dataset, on: columna, time: otra, max: N]` pinta las cajas de `architecture` y `flow` con el valor de una columna del dataset, con el número escrito y una leyenda de color. `on` dice qué columna trae el id de cada caja; `métrica` es la columna que se mide. `max` fija el tope de la escala.
- Con `time`, el jugador tiene un deslizador de momentos; la imagen quieta muestra el último momento. Sin `time`, usa todas las filas (si hay varias del mismo id, promedia).
- JSON: `heat: { metric, data, on, time?, max? }`. Solo hay un `heat` por diagrama.

```json
{
  "type": "architecture", "format": 3,
  "datasets": { "dia": { "title": "Un día", "columns": [ { "name": "servicio", "type": "text" }, { "name": "hora", "type": "number" }, { "name": "latency", "type": "number" } ], "rows": [ ["api", 14, 665], ["pagos", 14, 612] ] } },
  "nodes": [ { "id": "api", "title": "API" }, { "id": "pagos", "title": "Pagos" } ],
  "edges": [ { "from": "api", "to": "pagos" } ],
  "heat": { "metric": "latency", "data": "dia", "on": "servicio", "time": "hora", "max": 900 }
}
```

### `sankey`: flujo de cantidades

```
sankey right format 3
unit "$"
web "Web"
pagado "Pagado" [color: green]
web -> pagado : 120
```

- Nodos `id "Título" [color]` y conexiones `origen -> destino : valor` con un número mayor que 0; un ciclo es un error. Se pueden escribir a mano o leer de un `dataset` con `data pedidos [steps: [ciudad, pago, estado], sum: total, color: estado]`: `steps` son las columnas de cada nivel, `sum`/`avg`/`count` la medida y `color` una columna que agrupa las bandas. No se mezclan conexiones escritas con `data`.
- Límites: 60 nodos y 200 conexiones. La imagen quieta muestra el Sankey completo.
- JSON: `type: "sankey"`, `unit?`, `nodes: [{ id, title?, color? }]`, `links: [{ from, to, value }]` o `data`. La dirección va en `direction`.

```json
{
  "type": "sankey", "format": 3, "title": "Por dónde pasan los pedidos", "unit": "$",
  "nodes": [ { "id": "web", "title": "Sitio web" }, { "id": "pagado", "title": "Pagado", "color": "green" } ],
  "links": [ { "from": "web", "to": "pagado", "value": 120 } ]
}
```

```
sankey right format 3
title "Pedidos por etapa"
dataset pedidos "Pedidos"
  columns id number, ciudad text, pago text, estado text, total number
  row 1001, Santiago, Tarjeta, pagado, 45990
  row 1002, Temuco, Transferencia, rechazado, 12990
data pedidos [steps: [ciudad, pago, estado], sum: total, color: estado]
```

### `topic`: temas, particiones y grupos

```
topic pedidos "Pedidos" format 3
partitions 3 [key: cliente]
event Ana "creado" [partition: 0, offset: 0]
event Beto "creado" [partition: 1, offset: 0]
event Ana "pagado" [partition: 0, offset: 1]
group correo "Correo" [pace: 1500ms, stop: 2300ms, back: 7300ms, committed: [2, 1, 0]]
```

- `topic id "Título" format 3`; `partitions N [key: columna]`; eventos `event clave "etiqueta" [partition: N, offset: M]`, con clave, partición y offset opcionales; grupos `group id "Título" [pace, stop, back, committed]`, con tiempos en milisegundos (`ms` o `s`) y una lista de offsets confirmados por partición. El offset confirmado es el siguiente que se va a leer.
- Hechos: sin `partition`, la partición es `(murmur2(clave) & 0x7fffffff) % particiones`. Los eventos sin clave se quedan en una misma partición por lote. Los offsets crecen por partición. El retraso (lag) es el offset final menos el confirmado. Leer no borra; el orden se respeta solo dentro de cada partición.
- Límites: 12 particiones, 200 eventos y 6 grupos. La imagen quieta muestra el tema completo.
- JSON: `type: "topic"`, `id`, `title?`, `partitions`, `keyName?`, `events: [{ key?, label, partition?, offset? }]`, `groups: [{ id, title?, paceMs?, stopMs?, backMs?, committed? }]`.

```json
{
  "type": "topic", "format": 3, "id": "pedidos", "title": "Pedidos", "partitions": 3, "keyName": "cliente",
  "events": [ { "key": "Ana", "label": "creado", "partition": 0, "offset": 0 }, { "key": "Beto", "label": "creado", "partition": 1, "offset": 0 } ],
  "groups": [ { "id": "correo", "title": "Correo", "paceMs": 1500, "stopMs": 2300, "backMs": 7300, "committed": [1, 1, 0] } ]
}
```

### Límites de `format 3`

Pasar uno es un error en su línea o un aviso, nunca un recorte en silencio. Los límites de `format 2` de **Límites** en 7c siguen valiendo.

| Cosa | Máximo |
|---|---|
| `dataset` | 20 por archivo; 30 columnas y 500 filas en cada uno |
| `body` | 100 por archivo, de 64 KB cada uno |
| Campos de un `packet` | 12, sin nombres repetidos |
| `endpoint` por caja | 12 |
| `scenario` | 20 por diagrama |
| Filas visibles de una tabla viva | de 1 a 20 |
| Partes de una torta o dona | 6 contando «Otros» |
| `sankey` | 60 nodos y 200 conexiones |
| `topic` | 12 particiones, 200 eventos y 6 grupos |
| Llamadas de un `trace` | 200 llamadas, 20 niveles |
| `latency` y `limit` de un `trace` | de 0 (límite desde 1 ms) a 3 600 000 ms |
| `burst` de una animación | de 4 a 40 chispas |
| `scaleX` y `scaleY` | de -4 a 4 |
| `steps` de una consulta | de 2 a 30 |
| `top` de una consulta | de 1 a 500 |
| `zoom` de `camera` | de 1 a 4 |

### La imagen quieta

- Los datos de un gráfico, una tabla viva o un medidor: los del principio.
- `heat`: el último momento.
- `trace`: completa, con sus barras.
- `scenario` y `on tap`: nada; no cambian el dibujo.
- `sankey`, `topic`, endpoints, latencias, cuerpos y campos de paquetes: el dibujo completo, sin acciones.
- `count`, `write` y `camera`: el estado inicial; el número y el texto de antes del cambio, y el diagrama completo.

### Privacidad

- Un campo de paquete con `[private]` se dibuja `•••` y su valor nunca se escribe en el SVG ni en el HTML.
- En el visor de cuerpos, los nombres `correo`, `mail`, `token`, `clave`, `password`, `contraseña`, `tarjeta`, `secret`, `rut`, `pass` y `cvv` (como palabra completa, con cualquier mayúscula y sin tilde) tapan todo su valor: también objetos y listas, atributos y elementos XML con atributos, YAML anidado por indentación, columnas CSV, campos de un formulario y partes multipart. Un botón lo muestra.
- El archivo guarda siempre lo que escribió la persona; lo que se oculta es lo que se ve.

## 7e. Reutilizar y compartir (format 4)

Necesita `format 4` en la cabecera (`architecture right format 4`), que incluye todo lo de `format 3`. Un archivo sin él se dibuja igual que siempre. El editor y los comandos suben el número solos, con aviso.

```
architecture right format 4
value company "Acme"
value version "2.1"
title "Pagos de {{company}}"
color marca "#b3541e"
style .base [radius: 10, stroke: marca]
style .critica [class: base, weight: 3]
template servicio [tech: nestjs, class: critica, status: prop]
transition caida 500ms
  at 0% [y: -60, opacity: 0, blur: 6]
motion aviso 900ms [burst: 12, burstColor: marca, burstFigure: star, ripple: 2, shine]
  at 0% [scale: 1, glow: 0]
  at 50% [scale: 1.05, glow: 18]
effect alerta target
  play aviso on target [times: 2]
    set target [stroke: red, over: 300ms]

web "Web"
api "API {{version}}" [as: servicio]
db "Base" [tech: postgres]
web -> api -> db : lee

animate scene
  step : "Falla la API"
    show api [with: caida]
      run alerta on api [delay: 200ms]
```

| Línea | Qué es | Dónde se usa |
|---|---|---|
| `a -> b -> c : texto` | una conexión por cada flecha, todas con el mismo texto y los mismos campos. Es solo una forma de escribir: en JSON son conexiones sueltas y `toOak` las junta | en lugar de una conexión |
| `value nombre "texto"` | una constante | `{{nombre}}` en los títulos y en las etiquetas de cajas, zonas, conexiones, mensajes y pasos. No en ids, cuerpos, iconos ni nombres. Una constante no nombra a otra, y un `{{…}}` sin constante queda como texto |
| `template nombre [campos]` | los campos de una caja, menos `id`, `x`, `y` y `locked` | `[as: nombre]` en una caja; también en un participante de `sequence` |
| `style .nombre [class: otro]` | un estilo que parte de otro, hasta 4 uno sobre otro y nunca en círculo | como cualquier estilo |
| `transition nombre 500ms` | los puntos de una entrada; al revés es la salida. Lo que un punto no dice en 100 % es la pieza misma | `[with: nombre]` en `show` y `hide` |
| `transition pages nombre` | cómo entra una página al cambiar a ella: `fade`, `slide`, `zoom` o una transición del archivo | en la raíz de un documento de páginas; se ve en el visor y en los enlaces compartidos |
| `effect nombre target` | acciones sobre `target`. Un efecto no ejecuta otro | `run nombre on pieza`, que solo lleva `delay` y lo que va debajo |

Quién gana en una caja, de menos a más: los estilos generales, lo que dice la plantilla con sus estilos, los estilos de `class` de la caja y lo escrito en la caja.

### Luz y desenfoque

Los puntos de un `motion` y la acción `set` toman `blur` (0 a 12) y `glow` (0 a 24, con el color del borde). Un `motion` toma `ripple` (de 1 a 5 aros que salen de la pieza), `shine` (una banda de luz que la cruza) y, para sus chispas, `burst` (de 4 a 40), `burstColor` (un color) y `burstFigure` (`drop`, `circle`, `square`, `star` o `heart`). A la vez se desenfocan o brillan 20 piezas como máximo.

### Paquetes de estilos (`package`)

Un paquete junta lo que se quiere usar en varios archivos, con dueño, nombre y versión. El archivo lleva la copia entera: se dibuja igual sin conexión y no cambia solo.

```
architecture right format 4
package acme/marca 1 [title: "Marca Acme", author: "Acme", license: MIT]
  palette teal "#0b4f59" "#7fd1de"
  color tinta "#1e3a5f"
  style .critica [stroke: tinta, weight: 3]
  template servicio [class: critica]
  value company "Acme"
api "API de {{company}}" [as: servicio]
db "Base" [class: marca.critica]
api -> db
```

- Un paquete lleva `palette`, `color`, `style`, `motion`, `packet`, `icon`, `value`, `template`, `transition` y `effect`. `palette nombre "#claro" "#oscuro"` da a un color de la paleta un tono para la página clara y otro para la oscura.
- Lo que trae se usa por su nombre o, si dos lo tienen, con el del paquete delante: `marca.critica` es de `acme/marca`. Lo del archivo gana sobre lo de un paquete, y un paquete gana sobre los que están antes.
- Un archivo lleva hasta 5 paquetes, que juntos pesan hasta 256 KB. Un archivo `.oakpack` es un solo paquete, escrito igual.
- `hash` es la huella del contenido. Si alguien cambia la copia a mano, Oak lo avisa, y actualizar el paquete pisa ese cambio.
- En el editor están en **Estilos → Paquetes**, y los que otros publican en **Comunidad**.

Un documento de páginas escribe todo esto en la raíz, para todas, o en una página, para ella.

### Elementos: cajas con partes y puertos (`format 6`)

Con `format 6`, un `template` dice qué hay dentro de sus cajas y dónde. Sirve en `architecture`, `flow`, `state` y `class`.

```
architecture right format 6

template servicio [w: 210, h: 92, radius: 14]
  part icon [kind: icon, x: 12, y: 11, size: 18, icon: server]
  part title [x: 52, y: 12]
  part sub [x: 52, y: 31, size: 11]
  part version [at: top-right, x: 12, y: 14, size: 10, sample: "v1"]
  part linea [kind: line, at: bottom, x: 12, y: 32]
  part equipo [at: bottom-left, x: 13, y: 8, size: 11]
  part salud [kind: status, at: bottom-right, x: 13, y: 12]
  port http [side: left]
  port sql [side: right]

pagos "Pagos" [as: servicio, stereotype: "NestJS", parts: { version: "v2.1", equipo: "Cobros", salud: warn }]
base "Base" [tech: postgres]
pagos.sql -> base
```

| Línea | Qué es |
|---|---|
| `part nombre [kind: text]` | algo dentro de la caja. `kind`: `text` (si no se dice), `icon`, `figure` (`rect`, `pill`, `circle`), `line` (`vertical: true` la pone de arriba abajo) o `status` (`ok`, `warn`, `error`, `off`) |
| `port nombre [side: right, along: 0.5]` | un punto del borde donde termina una conexión: `caja.puerto`. Sin `along`, los puertos de un lado se lo reparten |

- `part title` escribe el nombre de la caja, `part sub` su segunda línea y `part icon` dibuja su icono.
- `at` es uno de nueve lugares (`top-left`, `top`, `top-right`, `left`, `center`, `right`, `bottom-left`, `bottom`, `bottom-right`); `x` e `y` van desde ahí hacia adentro. La parte conserva su lugar si la caja crece.
- `group: cabecera` en varias partes hace que se muevan como una sola en el editor. No cambia el dibujo.
- La caja llena las partes con `parts: { nombre: "valor" }`. `label` es el texto de una caja que no dice uno; `sample` solo se ve al diseñar el elemento.
- Hasta 24 partes y 16 puertos. Un elemento no lleva otro dentro, pero puede basarse en otro con `as`.
- Un puerto que no existe lleva la conexión a la caja, y un aviso lo dice.

## 8. Páginas

Todo documento puede tener varias páginas. Uno con una sola se escribe como su diagrama; con dos o más, el archivo lleva un diagrama por página (el editor los muestra en la lista de páginas; `render` escribe un SVG/PNG por página, un HTML con pestañas y un PDF de varias páginas).

- Primera línea: `pages "Título"` (el título es opcional).
- Cada página: `page id "Nombre"` y **su diagrama indentado debajo** (línea de tipo, directivas y cuerpo, igual que un `.oak` normal, con 2 espacios más).
- O bien el diagrama en otro archivo, relativo al archivo de páginas: `page id "Nombre" [file: "flujo.oak"]` (sirve `.json`, `.oak`, `.mmd`, `.d2`, `.dsl`). Una página lleva una cosa o la otra, no ambas.
- **Estilos comunes:** `format` va en la línea `pages`, y nunca dentro de una página. Los `color`, `style`, `motion`, `packet` e `icon` sin indentar, antes de la primera `page`, valen en todas las páginas escritas en el archivo. Con `format: 3`, los `dataset` y `body` también van antes de la primera `page` y valen en todas las páginas en línea. Una página puede agregar los suyos: con el mismo nombre, el de la página reemplaza entero al común, y los estilos de la página van después de los comunes. Una página con `[file: …]` usa solo los de su propio archivo.

```
pages "Plataforma de precios"

page contexto "Contexto"
  architecture right
  user "App de clientes" [tech: mobile]
  api "Core API" [tech: gcp.cloudrun]
  user -> api : HTTPS 443

page ingesta "Ingesta" [file: "flow.json"]

page avance "Avance"
  chart bar
  categories Core, Ingesta
  series Hecho 80, 55
  shape meta text "Meta: 70 %" [color: green, fill] @ 40,8
```

```
pages "Compra" [format: 2]

color marca "#c33c00"
style .critico [stroke: marca, weight: 2.5]

page contexto "Contexto"
  architecture right
  api "API" [class: critico]
  db "Pedidos"
  api -> db

page flujo "Flujo"
  flow right
  style .critico [fill: marca]
  pagar "Pagar" [class: critico]
  avisar "Avisar"
  pagar -> avisar
```

## 9. Forma canónica y leyes de ida y vuelta

`toOak` escribe siempre el mismo texto para los mismos datos:

1. Línea de tipo (con `kind` de chart, `direction` y `format`), directivas de `Base` en orden (`title`, `kicker`, `lead`, `aspect`, `iconColor`, `legend`), directivas del tipo, `set` para campos sin sintaxis propia; una línea en blanco. Después los `color`, por nombre, los `style`, por su orden, y los `motion`, `packet` e `icon` y, con `format 3`, los `body` y `dataset`, por nombre. Un `order` guardado que no es el de su línea se escribe como atributo: `style .x [order: 5, …]`.
2. Declaraciones en el orden del JSON, anidadas con 2 espacios; etiquetas de declaración entre comillas; atributos en el orden del esquema, banderas para booleanos en `true`, y al final los campos desconocidos.
3. Conexiones / relaciones / transiciones, una por línea; luego las formas (`shape`), los comentarios (`comment`) y al final el bloque `positions` si quedan posiciones sueltas. Con `format 3`, después van los `scenario`, `on tap`, `trace` y `heat`.
4. En un documento de páginas: `pages "Título"` (con `[format: 2]` si lo tiene), sus definiciones comunes, una línea en blanco y cada `page` con su diagrama canónico indentado 2 espacios.

Leyes, probadas con todos los ejemplos y con casos que cubren cada campo de cada tipo:

- `parseOak(toOak(x)).data` es igual a `x` (incluidos valores por defecto explícitos, listas vacías explícitas y campos desconocidos).
- `toOak(parseOak(t).data)` es un punto fijo: aplicarlo otra vez da el mismo texto.

El texto canónico no conserva comentarios ni el formato libre (alias como `-->` en flow, `switch`, viñetas `-`, flechas invertidas en class): se normalizan.
