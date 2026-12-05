# Presets

A preset is a named set of slider values for one module (bark, crown, paint look, ...).

- Files live at `presets/<module>/<name>.json`; `<module>` is the module id from `defineParams`.
- The shape is `{ "module", "name", "note"?, "values" }`, and `values` holds only what differs from
  the module's defaults, so presets survive new parameters being added.
- Presets are read at build time (`import.meta.glob`), so deployed pages get them for free.
- In dev (`npm run dev`) the panel's "save" and "save as" write the file through `PUT /__save/...`
  (see `src/dev/vite-plugin-save.ts`); the endpoint only accepts `presets/<slug>/<slug>.json`.
- Names are lowercase slugs (`a-z`, `0-9`, `-`). A preset named `default` is what labs start from.
- "copy" in a panel puts the changed values on the clipboard as JSON, for pasting into chat.
- Commit preset files like any other source file.
