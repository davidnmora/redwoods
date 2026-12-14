# redwoods

David Mora's personal site: a redwood forest painted live in watercolor, explored as a squirrel.

The code and git history are the source of truth. This file holds only what is hard to infer
from them. `PLAN.md` holds what the owner wants and what is next; keep both short, and fix them
in the same commit when a change makes them wrong.

## Run

Node 22 (`nvm use`). `npm run dev` (site at `/`, labs at `/lab/`), `npm run check` (types),
`npm run build`. `/edit/` (dev only) edits `content/forest.json` as tables and saves it.

`docs/` is the built site, served by GitHub Pages from `main` at `/redwoods/`. Never edit it by
hand. `npm run build` rewrites it; commit it when a change should go live. Name pages and files
through `site()` (`src/util/url.ts`), never a bare `/path`, or they break under `/redwoods/`.

## You cannot judge this by reading the code. Look at it.

- `npm run shoot -- "<path>"` takes a screenshot into `shots/`; open the PNG.
- `npm run drive -- "<path>" -- "<step>" ...` plays a page like a visitor (keys, pointer, waits,
  teleporting the squirrel) and takes screenshots along the way. `npm run drive -- --help`.
- Any `#hash` on `/` skips the opening sequence. `/?tune` puts the sliders on the real page.
- Labs: `/lab/redwood/`, `/lab/squirrel/` (set poses), `/lab/motion/` (a bare tree, loops, slow motion).
- Pages expose `window.__ready`, and on the home page `__squirrel`, `__world`, `__friends`,
  `__overview(on)`. Cards carry `data-item-id` and `data-world="x,y"`.
- Both scripts print console errors; shader compile errors only show up there.

## Things that are easy to break

- **The world is side-on.** Movement is in x and y only; depth (z) just follows whatever is
  held. "Reachable" means "overlaps on screen". Don't add depth to the rules of movement.
- **Generators are pure functions of (params, seed)** returning plain `PaintData`, no Three.js.
  One extra `random()` call reshuffles everything after it for every seed: the whole forest
  changes. Add new randomness at the end of a generator, or from its own seeded stream.
- **Every content tree needs its own x.** Limb bending is matched to a tree by the x it stands
  at (`Painter.setBends`).
- **`clear` things (the squirrels)** are never fogged, are drawn in front of nearby foliage, and
  have other strokes wiped from under them (layer 1 in the painter). Keep new heroes on that path.
- **DOM over the canvas** (`hangings`, `wayfinding`, name tags): per frame, write `transform`
  and `opacity` only; no layout reads; toggle classes on state changes.
- **Item ids are addresses** (`#ugly-notes`): don't rename them. Media folders keep older names
  on purpose.
- **Never write copy in David's voice.** Blurbs come from him or from his existing text; an empty
  blurb is correct when there is no source.
- **Little idle motion** (motion sickness): things move because the squirrel touched them, and
  settle fast. Honour `prefers-reduced-motion`.

## How the owner likes to work

A playground: every tunable is a declared param (`src/params/schema.ts`) so it gets a slider, a
preset file and URL state for free. New studies get a lab page. He iterates by looking, so say
what you checked by eye and what you did not.
