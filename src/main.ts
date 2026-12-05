// The world (home page). Placeholder until the grove lands; see PLAN.md.
declare global {
	interface Window {
		/** Set once the first frame has been painted; the screenshot script waits for it. */
		__ready?: boolean;
	}
}
window.__ready = true;
export {};
