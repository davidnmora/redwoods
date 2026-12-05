# content

`forest.json` is the single source of truth for the site. Edit it by hand or through the dev-only authoring UI
(which rewrites the whole file). Types and validation live in `src/content/forest.ts`; an invalid file throws at import.

## Structure

- `intro`: `welcome` (the opening text), `about` (plain text) and `links`. Each link `label` is an exact substring of
  `about`, so the page can turn that phrase into a link.
- `groves`: family circles. Each has `trees`; each tree has `items`.
- A grove's `near` maps other grove ids to 0..1 (1 = neighbours). List each pair once; it is symmetric.
- Item `kind`: video, short, project, article, talk or tool. `date` is `YYYY` or `YYYY-MM`, or omitted.
- Item `media`: `image`/`gif`/`video` with `src` as `/media/<itemId>/<file>` (files live in `public/media/`), or
  `youtube` with the 11 character video id. `alt` is required text, even if short.
- Optional `related: ["<itemId>"]` links an item to another one (for example a project and its video).
- Optional `meta` on items holds `views` and `duration` (YouTube).

## Rules

- Ids are lowercase-dashed, unique across the whole file (groves, trees and items), and stable: they become URLs.
- Blurbs are at most two short sentences, in your own words. Leave a blurb empty rather than invent anything.
- The YouTube grove holds every video and short exactly once (ids look like `yt-<youtubeid>`).
- Every `near` and `related` reference must exist, and local `/media/` files must be copied in by hand.
- Keep original image files; do not re-encode. Anything over 3 MB deserves a second look.
