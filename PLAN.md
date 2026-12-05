# Plan

The working plan for this site, kept current as work lands. Newest decisions win; history is in git.

## Vision

A personal site as a small redwood forest, painted live in watercolor and pencil.

- **Gently 3D.** Everything is really rendered in 3D, but you never fly a camera: you drag, or steer
  a squirrel with the arrow keys, and the view eases a few degrees around the world to follow.
- **Trees are bodies of work.** Each redwood covers a medium or a larger body of work; thoughts,
  projects and ideas hang in its branches. Related trees stand close (family circles), unrelated
  ones stand apart.
- **Redwoods as they are in Boulder Creek:** huge, old, wise; trunks in fibrous blacks, browns, reds.
- **It opens above the canopy,** mist rolling through the tree tips, and text fades in:
  "welcome, beloved. we're all just pretending... so i thought perhaps it'd be fun to pretend to be
  squirrels".
- **You are a squirrel.** Dragging moves the view and the squirrel jumps and scurries to keep up;
  arrow keys (and space to jump) control it directly. Its animation and jump feel deserve real care.
- **Content stays in the world.** Arriving at a hanging thing brings up a title, a line or two and a
  link around it, the camera frames it and the rest of the scene quietens. No modals, no page changes.
- **A playground.** Sliders for everything, and lab pages to compare versions side by side.
- **Desktop and mobile both matter.**

## What David loves about the real ones (design targets)

- **Jumps:** so nimble, so quick, so effortless. A beautiful arc to every jump. They stiffen
  their body as they go. And the way they use their tail.
- **Redwoods:** huge, wise; trunks with a textured mix of blacks, browns and reds. His photos are
  in `reference/`: the bark is shaggy, long strips hung from their top ends and peeling free,
  silver-grey where weathered over cinnamon beneath, near-black in the furrows, with knots. The
  trees stand in tight families a few steps apart, bare and straight for a long way up, leaning
  slightly away from each other, the foliage thin and feathery and high.
- **Fog:** very thick right above the tree tops, then much, much thinner going down. Two kinds
  at once: a thin one between the camera and the scene, and one that moves between the trees in
  depth. All of it moving very slowly.

- **Motion:** as little swaying as possible, to avoid motion sickness. Things move because the
  squirrel touched them, and settle quickly.

## Decisions

| Topic | Decision |
| --- | --- |
| Stack | Vite + TypeScript + Three.js. No UI framework for the world (reviewed 2026-12-05: still right; the DOM layer is a handful of small modules writing transforms). The content authoring tool, when built, may be Svelte, as its own dev-only page. Tweakpane for dev panels. |
| Three.js | Plumbing only (scene graph, math, instancing, render targets). Shaders and passes are ours. |
| Look | Watercolor wash + pencil outline, after Wild's tree, moving toward its own palette (fog greys, bark reds, deep greens). |
| World shape | Mostly side-on. The squirrel moves on a climbable graph: trunks, branches, and jump edges between neighbouring trees. Up means climb. |
| Navigation | One movement system, two drivers: arrow keys steer; dragging moves the camera and the squirrel pathfinds over the same graph to catch up. |
| Content | JSON in `content/`, real HTML in the page for every item (deep links, no-WebGL and reduced-motion fallback). An authoring UI for David, dev-only. |
| Generators | Redwood, squirrel and movement are written from scratch as pure functions of (params, seed). No physics engine, no Blender animation. |
| Old site | `personal-website` stays live until this is ready, then the domain moves. |

## Layout of the code

| Path | What |
| --- | --- |
| `src/params/` | The params registry: schema, presets, Tweakpane panel. |
| `src/paint/` | The watercolor renderer: passes, shaders, look params. |
| `src/flora/` | Generators that return paint data (redwood first). |
| `src/lab/` | The lab shell: variants side by side, panel, URL state. |
| `src/content/` | Typed loader for `content/forest.json`. |
| `src/world/` | The home page: grove layout, camera rig, intro. |
| `src/dev/` | Dev-only Vite plugin that writes presets and content to disk. |
| `lab/<name>/index.html` | One page per lab. |
| `presets/<module>/<name>.json` | Named slider settings, committed. |
| `scripts/shoot.mjs` | Headless screenshots of any page, so agents can see their work. |

## Phases

Status: `[x]` done, `[~]` in progress, `[ ]` not started.

### 1. Foundations
- [x] Repo, Vite + TS + Three
- [x] Pushed to GitHub (private: github.com/davidnmora/redwoods)
- [x] Params registry (schema, presets on disk, panel)
- [x] Lab shell with side-by-side variants (`/lab/redwood/`, self-test harness at `/lab/_selftest/`)
- [x] Watercolor renderer ported from the study and generalised to many objects and pigments,
      with inner pencil lines, depth haze, drifting mist and wind sway
- [x] First-pass redwood (rough on purpose: it exists to exercise the renderer and the lab)
- [x] Screenshot script
- [x] Content model, seeded from the old site (8 pieces) and the YouTube channel (25 videos)
- [x] Opening view on the home page: the grove above the mist, the welcome text (no squirrel yet)

### 2. Studies (in the labs)
- [~] Redwood: second bark pass after the photos (hanging strips with pencil edges, silver over
      cinnamon, knots); families clustered on the home page. Next: raggedness of the strips
      (they are too tidy), thinner and more feathery foliage, shared root flare of a family.
- [~] Fog: ceiling on the tree tops, three slow sheets in depth, thin veil in front, distance haze.
      Next: a fog lab; light shafts.
- [x] Squirrel as a jointed figure (`src/fauna/squirrel.ts` `createSquirrelRig`, `src/world/rig.ts`):
      chest and haunch on a flexing waist, head, four legs that swing, spread and stretch, a tail
      of five segments. Running is a bound; climbing is belly to the bark, back to the viewer,
      legs spread, in shoves; in the air it is long and stiff with the paws reaching; the tail is
      a chain, so a flick or a landing runs down it as a wave. `/lab/squirrel/` shows the parts
      in set poses; `/lab/motion/` is a bare tree to play on, with loops and slow motion.
      Each foot is its own part with its own place on the surface: it plants, the body passes
      over it, it lifts and swings to the next place; the four step at their own moments, and a
      paw stays flat to the limb or bark whatever its leg is doing.
      Next: legs are one stretchy bone (no elbow or knee); the far-side legs are hidden in a climb.
- [x] Limbs that touch (`ExtraLimb` in the tree generator, `bridge` in `src/world/climb.ts`): a few
      limbs reach right across to a neighbour's and can be walked over; most stop short and
      must be jumped from. There is always one across the open ground between two families.
- [x] Limbs bend (`src/world/bends.ts`, `bendOf` in the shaders): a limb bows under a squirrel
      (most at the tip), dips when landed on, and kicks and rings when sprung off, settling in
      under a second. Everything growing on the limb bows with it.
      Cards hanging from a bowed limb go down and up with it.
- [~] Squirrel movement (`src/world/motion.ts`): scurry, climb, whisk round a trunk,
      crouch-and-spring jump with variable height, catch limbs and trunks. Tune at `/lab/motion/`
      or `/?tune`. Next: trajectory traces and A/B presets in the lab; a wobble at the tip of a
      thin limb; landing scrabble.
- [ ] Hanging things: how a GIF, an image or a note hangs and reads in paint

### 3. World
- [ ] Forest layout from content relatedness, with hand overrides
- [~] Climbable world from the trees' skeletons (`src/world/climb.ts`). Pathfinding is still a
      greedy autopilot (`src/world/autopilot.ts`) that can get stuck; a real graph search is next.
- [~] Camera rig: follows close, looks ahead, eases out with speed, swings a few degrees with travel
- [~] Drivers: arrow keys / WASD + space; drag the view and the squirrel follows; tap to send it.
      Touch is untested on a real phone.
- [~] Intro: close in at the tree tips, thick mist veil behind the welcome text, which fades on
      first input

### 4. Content
- [x] Hanging items, first pass (`src/world/hangings.ts`): every item is a card on a string under
      a limb of its tree (DOM over the painting, multiply-blended). Arriving focuses it: the card
      grows, title / blurb / links appear beside it (below it on a phone), the view frames it and
      the painting fades back. Tap a card to send the squirrel; `#item-id` deep links.
      Next: cards overlap in the crowded YouTube trees; unfocused cards are faint; untested by
      hand: deep link on load, tap-to-go, real touch.
- [x] Collaborators (`people` and `with` in the content file; `src/world/friends.ts`): each tagged
      person is a squirrel with its own coat and a name above it. It waits by the nearest piece it
      helped make, follows you round that tree if you pass close, and catches you up at another
      piece of theirs. Next: following is only as good as the greedy autopilot; Eleanor Collier has no site linked yet.
- [x] Wayfinding (`src/world/wayfinding.ts`): a place bar at top centre (grove, tree, arrows to
      the neighbouring groves, a whole-forest button; chevrons only on phones) and a zoomed-out
      view of the whole forest (scroll, pinch, the button; Escape or a tap comes back) with a
      label over every grove and tree, each a button that sends the squirrel there.
      Zoomed out, the cards stay on the trees (hover grows one and names it, a click goes to
      it), the keys still move the squirrel, and one button at the bottom right goes out and back.
      Next: cards crowd in the middle of the zoomed-out view; pinch untested on real devices.
- [x] First landing (plain URL only): the view starts above the trees, tips at mid-screen, and
      drifts down; the words come in beat by beat ("we apologize:" / "the entity believing
      itself to be david" / "can no longer be found." / "here's a squirrel instead."); the
      squirrel runs up the trunk into view and settles; then the keys and "drag" fade in beside
      it. Any input ends it. Item addresses are short slugs (`#ugly-notes`).
- [x] Idle squirrels flick their tails at random (how you tell which things are alive).
- [ ] The plain-HTML layer (no WebGL, reduced motion, search engines)
- [ ] Authoring UI (dev-only): add, edit, move items and trees; saves to `content/`

### 5. Launch
- [ ] Mobile performance tiers (resolution cap, stroke counts)
- [ ] Accessibility: keyboard, reduced motion, screen readers via the HTML layer
- [ ] Deploy, move the domain

## Known rough edges

- Ground strokes read as faint vertical hairs at the foot of a trunk from some angles.
- No cast shadows yet (the study had one for its single tree).
- Stroke counts are fixed per tree: no level of detail for distant trees or for phones yet.
- YouTube items have no blurbs (the channel pages carry no descriptions).
- Media is resized to 1600 px wide (8 MB in all); converting to WebP would cut it much further.
- The mist cannot hide the squirrel (by design), but foliage in front of it still can.
- Trees sway a little in the wind and the squirrel does not sway with them.
- The lab's bottom sheet covers part of the grid on a phone while it is open.

## Open questions

- How the squirrel and a 60 m tree share a frame: stylised scale, or camera zoom, or both.
- Whether hanging media are painted (pigment on the sheet) or pasted (a photo pinned to the picture).
- Night, seasons, weather: later, if at all.

## Log

- 2026-12-05: Plan agreed. Repo created. Phase 1 built: renderer, params, lab, content, opening view.
- 2026-12-05: After first look: zoomed the opening right in, thick mist veil, first playable squirrel.
- 2026-12-05: Feet plant individually; limbs bridge between some trees and bend under the squirrels; zoomed-out view keeps the cards.
- 2026-12-05: The squirrel is a jointed figure with real gaits; movement lab added.
- 2026-12-05: Wayfinding (place bar, zoom out with labels), new opening words and first-landing hints, readable item addresses.
- 2026-12-05: Collaborators tagged and turned into companion squirrels.
- 2026-12-05: YouTube grove regrouped to the owner's own channel sections (4 trees + "more videos"). Cards swing only when the squirrel disturbs them; tree sway cut to a quarter.
- 2026-12-05: Reference photos in. Bark reworked, families clustered, fog reshaped (ceiling + sheets, slow).
