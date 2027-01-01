/** What format 4 is for, with one short example: the instructions, the prompts and the guide of the agents say the same. */
export const FOUR_ADVICE =
  'What repeats is written once (format 4; the commands value_define, template_define, transition_define, effect_define and package_edit set it by themselves): a chain `web -> api -> db : reads` is one connection for each arrow; a constant `value version "2.1"` is used as `{{version}}` in titles and labels; a template `template service [tech: nestjs]` gives its fields to the boxes with `[as: service]`, for example `api "API {{version}}" [as: service]`.';

/** The commands of format 4: what closes its chapter, for the two formats. */
export const FOUR_NOTE = `
### Commands of format 4
They raise the \`format\` by themselves, and it is never lowered.

- Constant: \`value_define\`. Template: \`template_define\`; \`from_box\` makes it from a box that exists, and \`set_fields\` with \`as\` gives it to a box.
- Style based on another: \`style_rule\` with \`set_base\`. Transition: \`transition_define\`. Effect: \`effect_define\`. Rings, light and sparks: \`motion_define\`.
- Package: \`package_edit\` adds the copy of an \`.oakpack\`, updates it whole and removes it. Do not change a copy by hand.

Use a template or a style when two or more boxes repeat the same fields, and a constant when the same text is in several places. What is used only once goes on its element.
`;

/** How to change a diagram with commands: the end of the chapter `commands`. */
export const COMMANDS_NOTE =
  '\n\n## Commands to change a diagram\n' +
  'They do the same as the editor and raise the `format` by themselves when it is needed. Several go together in one call, as operations `{ "op": "command", "name": "…", "args": { … }, "page": "p1" }` of `canvas_edit` (a file) or of `cloud_edit_doc` (a document of the account); in the assistant of the editor they go in `run_commands`. Before you use one, ask for its arguments with `command_help`. If you have the command as a tool of its own, call it directly.\n' +
  '\n## Shapes and size\n`list_shapes` lists the catalog of shapes (for `add_node` with `shape`); `resize` resizes nodes, free shapes and mind map nodes.\n' +
  '\n## Look and movement with commands\n' +
  '1. Look: `style_rule` creates named styles and colors; `style` puts `class` on the elements. `look_apply` changes the background, the zones, the boxes and the lines of any type at once.\n' +
  '2. Own animation: `motion_define` (`set`, with `durationMs` and `frames`). Always running: `motion` on an element or in a style. At one moment: the action `play`.\n' +
  '3. Packets: `packet_define` (`set_packet`; `set_icon` saves an own icon, used as `own:<name>`). Always along a connection: `carry`. At one moment: the action `send`.\n' +
  '4. Steps: `animation_edit`. `set` with `preset: "scene"` moves only the actions; `add_step` adds a step; `add_action` puts `send`, `play`, `set`, `show`, `hide` or `run` in it. What goes in `then` starts when the action that holds it ends; those of one list start together. To put, change, move or remove an action, say its place in the step, counting from 0 (`[0, 1]`: the second of those inside the first one): `path` inside the `args` of a command (`actionPath` if it is a tool of its own).\n\n' +
  'Before you take something as done: look at the problems that the change gives back (`validate` gives each error with its line and how to fix it), and `explain_element` with `id: "animate"` gives what happens in each step and at which millisecond (`motion <name>`, `packet <name>` and `style <name>` give who uses them). The still image shows everything and no packet on its way; `render_diagram` with `formats` `gif`, `mp4`, `svg-animated` or `html` gives the movement.\n';

/** What goes after docs/GUIDE.md and docs/DSL.md wherever the whole guide is served. */
export const GUIDE_TOOLS_NOTE = FOUR_NOTE + COMMANDS_NOTE;
