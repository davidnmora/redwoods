# content

`forest.json` is the single source of truth for the site. Edit it by hand or in the dev-only editor at `/edit/` (`npm run dev`), which
rewrites the whole file on Save. Types and validation live in `src/content/forest.ts`; an invalid file throws at import.

## Structure

- `intro`: `welcome` (the opening text, shown only when the page is opened without a `#item` address: `\n` starts a new line, ` | ` splits a line into beats, and each beat fades in by itself; the squirrel runs in after the fourth beat and anything after that appears once it has settled), `about` (plain text) and `links`. Each link `label` is an exact substring of
  `about`, so the page can turn that phrase into a link.
- `groves`: family circles. Each has `trees`; each tree has `items`.
- A grove's `near` maps other grove ids to 0..1 (1 = neighbours). List each pair once; it is symmetric.
- Item `kind`: video, short, project, article, talk or tool. `date` is `YYYY` or `YYYY-MM`, or omitted.
- Item `size`: sm, md, lg or xl, how big its card hangs. Omitted means md.
- A tree's `items` hang in order from the ground up: the first lowest, each next one higher, as
  far as the limbs allow.
- Item `media`: `image`/`gif`/`video` with `src` as `/media/<itemId>/<file>` (files live in `public/media/`), or
  `youtube` with the 11 character video id. `alt` is required text, even if short.
- Optional `related: ["<itemId>"]` links an item to another one (for example a project and its video).
- Optional `meta` on items holds `views` and `duration` (YouTube).

## Rules

- Ids are lowercase-dashed, unique across the whole file (groves, trees and items), and stable: they become URLs.
- Blurbs are at most two short sentences, in your own words. Leave a blurb empty rather than invent anything.
- The YouTube grove holds every video and short exactly once (ids are short readable slugs, e.g. `nostalgia-chords`: they become the page address, `#nostalgia-chords`).
- Every `near` and `related` reference must exist, and local `/media/` files must be copied in by hand.
- Keep original image files; do not re-encode. Anything over 3 MB deserves a second look.

## Collaborators

`people` at the top of the file lists the people you made things with: `{ "id": "michelle-jia", "name": "Michelle Jia", "url": "optional link" }`.
Tag a piece with `"with": ["michelle-jia"]` on the item. Each person who is tagged on at least one
item becomes a squirrel in the forest: it waits by the nearest piece it is tagged on, follows you
round that tree if you pass close, and catches up when you visit another piece of theirs. A person
with no tagged items is kept in the list but does not appear.

## Short tree titles

Tree titles show in the place bar and over the trees in the zoomed-out view, so keep them short.
Where a title was shortened from its source, keep the source's wording in `originalTitle` (for
example the YouTube channel section "the structures of creativity" is the tree "understanding
creativity"). It is a note for you; the site does not show it.
