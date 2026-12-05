// The site does not always live at the root of its domain (on GitHub Pages it is under
// /redwoods/), so anything that names a page or a file by an absolute path goes through here.

const base = import.meta.env.BASE_URL.replace(/\/$/, '');

/** A path within the site ('/lab/', '/media/x/y.png') as an address that works wherever it is served. */
export const site = (path: string) => (path.startsWith('/') && !path.startsWith('//') ? base + path : path);
