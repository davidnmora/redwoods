# Plan

What the owner wants, the decisions made, and what is next. What is built is in the code and
`git log`; this file does not track it.

## Vision

A personal site as a small redwood forest, painted live in watercolor and pencil.

- **Gently 3D.** Everything is really rendered in 3D, but you never fly a camera: you steer a
  squirrel, or drag, and the view eases a few degrees to follow.
- **Trees are bodies of work.** Each redwood is a medium or a body of work; projects, videos and
  thoughts hang in its branches. Related trees stand close, as families; unrelated ones apart.
- **You are a squirrel.** Arrow keys and space, or drag and tap and it finds its own way.
- **Content stays in the world.** Arriving at a hanging thing brings its title, a line or two
  and a link up beside it; the view frames it and the rest quietens. No modals, no page changes.
- **Collaborators are squirrels too,** waiting by what they helped make.
- **A playground** for the owner to keep creating in: sliders for everything, labs to compare.
- **Desktop and mobile both matter.**

## What the owner loves about the real ones (design targets, in his words)

- **Jumps:** "so nimble, so quick, so effortless." "A very beautiful arc-y-ness to their jump."
  "They sort of stiffen their body as they jump." "The way they use their tail."
- **Climbing:** "they sort of get their bellies closer and stretch/spread their hands, pull
  themselves up in little shoves."
- **Redwoods** (Boulder Creek; photos in `reference/`): "huge, wise", trunks with "this beautiful
  textured mix of blacks, browns, reds". Shaggy strips of bark, silver where weathered over
  cinnamon. They stand in tight clusters. Some branches "clearly reach way out and touch a branch
  on the tree next to it, but most don't".
- **Fog:** "very thick right above the tops of the trees, then much much thinner as you go
  down"; some between the camera and the scene (thin), some moving between the trees; all of it
  moving "waaay more slowly".
- **Motion:** as little swaying as possible; things respond to the squirrel and "quickly dampen
  to nothing, to reduce motion sickness".
- **Look:** watercolor and pencil outline, after [Wild](https://wild.as)'s tree, but its own
  thing. Credit Wild in the README.

## Decisions

| Topic | Decision |
| --- | --- |
| Stack | Vite + TypeScript + Three.js, no UI framework for the world (reviewed 2026-12-05, again 2026-12-13: the DOM layer is a handful of small modules writing transforms). Svelte 5 only for the dev-only content editor (`/edit/`), kept out of the built site. Tweakpane for dev panels. |
| Three.js | Plumbing only (scene graph, matrices, buffers, render targets). Shaders and passes are ours. |
| World shape | Side-on. Trunks, limbs, jumps between them. Up means climb. |
| Navigation | One movement system, several drivers: keys; drag or tap (route-finding plays the same inputs); the opening and the collaborators use it too. |
| Content | `content/forest.json` (see `content/README.md`). Item ids are the page addresses. YouTube trees follow the owner's own channel sections. |
| Generators | Trees, squirrel and movement are written from scratch as pure functions of (params, seed). No physics engine, no authored animation. |
| Docs | Code and git are the source of truth. `CLAUDE.md` and this file stay short. |
| Old site | `personal-website` stays live until this is ready, then the domain moves. |

## Next

Roughly in order of how much they would be noticed.

- **Route-finding is greedy** (`src/world/autopilot.ts`): no search over the trunks, limbs and
  bridges. It can stall; collaborators that stall simply appear at their destination.
- **Cards crowd** in the busy YouTube trees, close in and especially zoomed out.
- **Content editor** (`/edit/`, dev-only) edits titles, blurbs, kind, size, date and
  collaborators, and reorders and moves pieces between trees. Not yet: adding or removing pieces
  and trees, links and media, moving trees between groves, undo.
- **A busy tree runs out of room** for its list order: in `more-videos` the last pieces hang
  lower than the order asks.
- **The plain-HTML layer:** the same content as real markup for no-WebGL, reduced motion, screen
  readers and search engines.
- **Squirrel:** legs are one stretchy bone (no elbow or knee); the far-side legs are hidden in a
  climb; the bound and the shoves were tuned from stills, not by feel. A jump lab with
  trajectory traces and A/B presets would help.
- **Redwood:** bark strips are too tidy next to the photo; foliage should be thinner and more
  feathery; a family should share a root flare.
- **Ground** (`src/paint/floor.ts`; painted in the composite, not a mesh): with the home page's
  sun most trunk shadows fall hidden behind the trunks, so close in the shade reads as one soft
  band; the bark strokes that hang below the foot of a trunk sit over the ground; marks drawn
  near the bottom of the close view are out of frame when zoomed out.
- **Phones:** nothing has been tried on a real device. No reduced stroke counts or resolution
  tiers for slow GPUs yet; pinch and touch are tested only in emulation.
- **YouTube blurbs are empty** (the channel pages carry no descriptions): the owner to write.
- **Media** is 8 MB of PNG; WebP would cut it a great deal.
- **Launch:** deploy, move the domain, retire `personal-website`.

## Open questions

- Whether hanging media should be painted (pigment on the sheet) or pasted (as now, a card
  blended into the paper).
- Night, seasons, weather: later, if at all.
