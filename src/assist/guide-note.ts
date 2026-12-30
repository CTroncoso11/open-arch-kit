/** What format 4 is for, with one short example: the instructions, the prompts and the guide of the agents say the same. */
export const FOUR_ADVICE =
  'Lo que se repite se escribe una vez (format 4; los comandos value_define, template_define, transition_define, effect_define y package_edit lo ponen solos): una cadena `web -> api -> db : lee` es una conexión por cada flecha; una constante `value version "2.1"` se usa como `{{version}}` en títulos y etiquetas; una plantilla `template servicio [tech: nestjs]` da sus campos a las cajas con `[as: servicio]`, por ejemplo `api "API {{version}}" [as: servicio]`.';

/** The commands of format 4: what closes its chapter, for the two formats. */
export const FOUR_NOTE = `
### Comandos de format 4
Suben solos el \`format\`, que nunca se baja.

- Constante: \`value_define\`. Plantilla: \`template_define\`; \`from_box\` la hace con una caja que ya existe, y \`set_fields\` con \`as\` la pone en una caja.
- Estilo basado en otro: \`style_rule\` con \`set_base\`. Transición: \`transition_define\`. Efecto: \`effect_define\`. Aros, luz y chispas: \`motion_define\`.
- Paquete: \`package_edit\` agrega la copia de un \`.oakpack\`, la actualiza entera y la quita. No cambies una copia a mano.

Usa una plantilla o un estilo cuando dos o más cajas repitan los mismos campos, y una constante cuando un mismo texto esté en varios lugares. Lo que se usa una sola vez va en su elemento.
`;

/** How to change a diagram with commands: the end of the chapter `commands`. */
export const COMMANDS_NOTE =
  '\n\n## Comandos para cambiar un diagrama\n' +
  'Hacen lo mismo que el editor y suben solos el `format` cuando hace falta. Varios van juntos en una llamada, como operaciones `{ "op": "command", "name": "…", "args": { … }, "page": "p1" }` de `canvas_edit` (un archivo) o de `cloud_edit_doc` (un documento de la cuenta); en el asistente del editor van en `run_commands`. Antes de usar uno, pide sus argumentos con `command_help`. Si tienes el comando como herramienta propia, llámala directo.\n' +
  '\n## Formas y tamaño\n`list_shapes` lista el catálogo de formas (para `add_node` con `shape`); `resize` redimensiona nodos, formas libres y nodos de mapa mental.\n' +
  '\n## Aspecto y movimiento con comandos\n' +
  '1. Aspecto: `style_rule` crea estilos y colores con nombre; `style` pone `class` en los elementos. `look_apply` cambia de una vez el fondo, las zonas, las cajas y las líneas de cualquier tipo.\n' +
  '2. Animación propia: `motion_define` (`set`, con `durationMs` y `frames`). Siempre en marcha: `motion` en un elemento o en un estilo. En un momento: la acción `play`.\n' +
  '3. Paquetes: `packet_define` (`set_packet`; `set_icon` guarda un icono propio, que se usa como `own:<nombre>`). Siempre por una conexión: `carry`. En un momento: la acción `send`.\n' +
  '4. Pasos: `animation_edit`. `set` con `preset: "scene"` mueve solo las acciones; `add_step` agrega un paso; `add_action` pone en él `send`, `play`, `set`, `show`, `hide` o `run`. Lo que va en `then` empieza cuando termina la acción que lo lleva; las de una misma lista empiezan juntas. Para poner, cambiar, mover o quitar una acción se dice su lugar en el paso, contando desde 0 (`[0, 1]`: la segunda de las que van dentro de la primera): `path` dentro de los `args` de un comando (`actionPath` si es una herramienta propia).\n\n' +
  'Antes de dar algo por hecho: mira los problemas que devuelve el cambio (`validate` dice cada error con su línea y cómo arreglarlo), y `explain_element` con `id: "animate"` dice qué pasa en cada paso y en qué milisegundo (`motion <nombre>`, `packet <nombre>` y `style <nombre>` dicen quién los usa). La imagen quieta muestra todo y ningún paquete en viaje; `render_diagram` con `formats` `gif`, `mp4`, `svg-animated` o `html` da el movimiento.\n';

/** What goes after docs/GUIDE.md and docs/DSL.md wherever the whole guide is served. */
export const GUIDE_TOOLS_NOTE = FOUR_NOTE + COMMANDS_NOTE;
