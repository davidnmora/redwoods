# scripts/shoot.mjs

Headless screenshot of any page, so you can SEE the render: run it, then open the PNG
(Read tool / image viewer). Starts Vite itself unless `--url` is given.

    npm run shoot -- <path> [more paths...] [options]

Pages must set `window.__ready = true` after their first painted frame. Shader compile
errors and page errors are printed prefixed with the path; exit code is 1 if there were any.

Examples:

    npm run shoot -- "/lab/redwood/?shot=1&presets=default,old-growth" --size 1400x900 --wait 1200
    npm run shoot -- /lab/redwood/ --mobile --frames 4 --every 300 --name mobile-anim

Options: `--size WxH` `--mobile` `--dpr N` `--wait MS` `--timeout MS` `--out DIR` (default
`shots/`) `--name NAME` `--url BASE` `--frames N --every MS` `--full` `--gpu auto|metal|swiftshader`.
Uses Metal (hardware ANGLE) if WebGL2 works there, else falls back to SwiftShader.
If Chromium is missing: `npx playwright install chromium`.
