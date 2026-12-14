// What the editor does to the content, kept apart from the page so it is plain, typed functions.
// The editor works on a draft: the forest with every optional field it edits filled in, so each
// has something to bind to. `serialise` takes them out again, so a save changes only what was edited.
import forestJson from '../../content/forest.json';
import type { Forest, Grove, Item, Person, Size, Tree } from '../content/forest';

export type DraftItem = Item & { size: Size; with: string[]; date: string };
export type DraftTree = Omit<Tree, 'items'> & { originalTitle: string; items: DraftItem[] };
export type DraftGrove = Omit<Grove, 'trees'> & { trees: DraftTree[] };
export type DraftPerson = Person & { url: string };
export type Draft = Omit<Forest, 'groves' | 'people'> & { people: DraftPerson[]; groves: DraftGrove[] };

/** A fresh draft: of the given text of the file, or of the file as it was when the page loaded. */
export function load(text?: string): Draft {
	const forest = (text ? JSON.parse(text) : structuredClone(forestJson)) as Forest;
	return {
		...forest,
		people: (forest.people ?? []).map(({ id, name, url, ...rest }) => ({ id, name, url: url ?? '', ...rest })),
		groves: forest.groves.map((grove) => ({
			...grove,
			trees: grove.trees.map(({ id, title, originalTitle, ...tree }) => ({
				id,
				title,
				originalTitle: originalTitle ?? '',
				...tree,
				items: tree.items.map(({ id, kind, size, title, blurb, with: people, date, ...rest }) => ({
					id,
					kind,
					size: size ?? 'md',
					title,
					blurb,
					with: people ?? [],
					date: date ?? '',
					...rest
				}))
			}))
		}))
	};
}

/** The draft as the text of `content/forest.json`: defaults and empty optional fields left out. */
export function serialise(draft: Draft): string {
	const order = new Map(draft.people.map((person, i) => [person.id, i]));
	const forest = {
		...draft,
		people: draft.people.map(({ url, ...person }) => ({ ...person, ...(url.trim() ? { url: url.trim() } : {}) })),
		groves: draft.groves.map((grove) => ({
			...grove,
			trees: grove.trees.map(({ id, title, originalTitle, ...tree }) => ({
				id,
				title,
				...(originalTitle.trim() ? { originalTitle } : {}),
				...tree,
				items: tree.items.map(({ id, kind, size, title, blurb, with: people, date, ...rest }) => ({
					id,
					kind,
					...(size !== 'md' ? { size } : {}),
					title,
					blurb,
					...(people.length > 0
						? { with: [...people].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)) }
						: {}),
					...(date.trim() ? { date: date.trim() } : {}),
					...rest
				}))
			}))
		}))
	};
	return JSON.stringify(forest, null, '\t') + '\n';
}

export function trees(draft: Draft): DraftTree[] {
	return draft.groves.flatMap((grove) => grove.trees);
}

/**
 * Move a row. `to` is where it goes among the destination tree's rows as they are now (before the
 * row is taken out), from 0 to that tree's length.
 */
export function moveItem(draft: Draft, fromTree: string, from: number, toTree: string, to: number): void {
	const all = trees(draft);
	const source = all.find((tree) => tree.id === fromTree);
	const target = all.find((tree) => tree.id === toTree);
	if (!source || !target || !source.items[from]) return;
	if (source === target && from < to) to--;
	const [item] = source.items.splice(from, 1);
	target.items.splice(Math.max(0, Math.min(target.items.length, to)), 0, item);
}

/** One step up or down the page: within its tree, then on to the end or start of the next one. */
export function nudgeItem(draft: Draft, treeId: string, index: number, step: -1 | 1): void {
	const all = trees(draft);
	const t = all.findIndex((tree) => tree.id === treeId);
	if (t < 0) return;
	const next = index + step;
	if (next >= 0 && next < all[t].items.length) moveItem(draft, treeId, index, treeId, step > 0 ? next + 1 : next);
	else if (all[t + step]) moveItem(draft, treeId, index, all[t + step].id, step > 0 ? 0 : all[t + step].items.length);
}

export function countWith(draft: Draft, personId: string): number {
	return trees(draft).reduce((n, tree) => n + tree.items.filter((item) => item.with.includes(personId)).length, 0);
}

/** Add someone to tag pieces with. Their id is made from the name once, and then stays. */
export function addPerson(draft: Draft, name: string): boolean {
	const base = name
		.trim()
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
	if (!base) return false;
	let id = base;
	for (let n = 2; draft.people.some((person) => person.id === id); n++) id = `${base}-${n}`;
	draft.people.push({ id, name: name.trim(), url: '' });
	return true;
}

/** The picture that stands for an item on its card, if it has one. */
export function thumb(item: Item): string | null {
	return item.media.find((m) => m.type === 'image' || m.type === 'gif')?.src ?? null;
}

/** Write the file through the dev server, and tell any open page of the site to load it again. */
export async function save(text: string): Promise<void> {
	const res = await fetch('/__save/content/forest.json', { method: 'PUT', body: text });
	if (!res.ok) throw new Error(`could not save (${res.status})`);
	new BroadcastChannel('redwoods-content').postMessage('saved');
}
