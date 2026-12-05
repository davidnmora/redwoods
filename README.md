# redwoods

David Mora's personal site, as a small redwood forest painted live in watercolor and pencil. Each
tree is a body of work; thoughts and projects hang in the branches; you get around as a squirrel.

It is early. `PLAN.md` says what it is meant to become and what is next; `CLAUDE.md` is the short guide for coding agents.

## Inspiration and credit

The look owes a great deal to **[Wild](https://wild.as)** and their
[watercolor tree](https://tree.by.wild.builders/): the idea of treating a 3D render as data and
rebuilding the picture from it as pigment on paper, with a pencil line laid over the wash, is
theirs. The renderer here is written from scratch and uses none of their code or assets, and the
aim is to grow it into its own thing (fog greys, bark reds, the redwoods of Boulder Creek), but it
would not exist without their work.

## Run

    nvm use            # Node 22
    npm install
    npm run dev        # the site at /, the labs at /lab/

| Command | What |
| --- | --- |
| `npm run dev` | Dev server. Presets and content can be saved to disk from the page. |
| `npm run build` | Type-check, then build to `docs/`, which GitHub Pages serves from `main`. Commit it to publish. |
| `npm run check` | Type-check only. |
| `npm run shoot -- <path>` | Headless screenshot of a page into `shots/` (see `scripts/README.md`). |
| `npm run drive -- <path> -- <steps>` | Play a page (keys, pointer, waits) with screenshots along the way. |

## The playground

Everything tweakable declares its parameters once (`src/params/schema.ts`), and the dev panels,
the presets on disk and the URL state all come from that declaration.

- **Labs** live at `/lab/`. A lab shows several variants of one thing side by side, with one
  shared camera, and a panel bound to the selected variant: `/lab/redwood/`, `/lab/squirrel/`.
  `/lab/motion/` is a bare tree to play on, with loops and slow motion. `/?tune` puts the
  sliders over the real page.
- **Presets** are JSON files in `presets/<module>/<name>.json`. "save" in a panel writes the file
  (dev server only), so a slider session becomes a commit.
  `/lab/redwood/?presets=young,default,old-growth` opens three side by side.
- **A lab's whole state is in its URL**, so a link reproduces exactly what you were looking at.
- **Adding a lab** is a generator (a pure function from params to paint data), a ten-line page
  like `src/lab/redwood.ts`, an `index.html` under `lab/<name>/`, and a line in `src/lab/index.ts`.

## Content

`content/forest.json` holds the groves, trees and hanging items. See `content/README.md`.

## Layout

| Path | What |
| --- | --- |
| `src/paint/` | The watercolor renderer: passes, shaders, look params. |
| `src/flora/`, `src/fauna/` | Generators: the redwood, the squirrel (in jointed parts). |
| `src/world/` | The home page's world: what can be climbed, movement, the jointed figure, bending limbs, hanging cards, collaborators, wayfinding. |
| `src/params/` | The params registry: schema, presets, panels. |
| `src/lab/`, `lab/` | Lab pages. |
| `src/content/`, `content/` | The content file and its typed loader. |
| `presets/` | Named slider settings, committed. |
| `scripts/` | Screenshots and page-driving for agents. |
| `reference/` | The owner's photos. |
