import forestJson from '../../content/forest.json';

export type ItemKind = 'video' | 'short' | 'project' | 'article' | 'talk' | 'tool';
export type MediaType = 'image' | 'gif' | 'video' | 'youtube';
export type Size = 'sm' | 'md' | 'lg' | 'xl';

/** How big a card hangs for each size; md is the size cards were before there were sizes. */
export const SIZE_SCALE: Record<Size, number> = { sm: 0.72, md: 1, lg: 1.3, xl: 1.65 };
export const KINDS: readonly ItemKind[] = ['video', 'short', 'project', 'article', 'talk', 'tool'];

export interface Link {
	label: string;
	url: string;
}

export interface Media {
	type: MediaType;
	/** `/media/...` path, an absolute URL, or a YouTube id when type is `youtube` */
	src: string;
	alt: string;
}

export interface Item {
	id: string;
	kind: ItemKind;
	/** How big its card hangs. Left out means md. */
	size?: Size;
	title: string;
	blurb: string;
	/** YYYY or YYYY-MM */
	date?: string;
	links: Link[];
	media: Media[];
	related?: string[];
	/** Ids of the people (see `Forest.people`) this was made with. */
	with?: string[];
	meta?: { views?: string; duration?: string };
}

export interface Tree {
	id: string;
	title: string;
	/** Where the title was shortened: the name as it is at the source (e.g. the YouTube channel section). */
	originalTitle?: string;
	blurb: string;
	items: Item[];
}

export interface Grove {
	id: string;
	title: string;
	blurb: string;
	/** 0..1 relatedness to other groves (1 = neighbours). Symmetric: list each pair once. */
	near: Record<string, number>;
	trees: Tree[];
}

export interface Intro {
	welcome: string;
	/** Plain text; each link label is a substring of it, to be linkified */
	about: string;
	links: Link[];
}

/** Someone David made things with. Each becomes a squirrel that keeps to their work. */
export interface Person {
	id: string;
	name: string;
	url?: string;
}

export interface Forest {
	version: 1;
	intro: Intro;
	people?: Person[];
	groves: Grove[];
}

export type ValidationResult = { ok: true; forest: Forest } | { ok: false; errors: string[] };

const MEDIA_TYPES: readonly string[] = ['image', 'gif', 'video', 'youtube'];
const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const DATE_RE = /^\d{4}(-(0[1-9]|1[0-2]))?$/;
const LOCAL_MEDIA_RE = /^\/media\/[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)+$/;

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
	return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function validateForest(data: unknown): ValidationResult {
	const errors: string[] = [];
	const err = (path: string, msg: string): void => {
		errors.push(`${path}: ${msg}`);
	};
	const str = (o: Obj, key: string, path: string, allowEmpty = true): void => {
		const v = o[key];
		if (typeof v !== 'string') err(`${path}.${key}`, 'must be a string');
		else if (!allowEmpty && v.trim() === '') err(`${path}.${key}`, 'must not be empty');
	};
	const links = (v: unknown, path: string): void => {
		if (!Array.isArray(v)) return err(path, 'must be an array');
		v.forEach((l, i) => {
			const p = `${path}[${i}]`;
			if (!isObj(l)) return err(p, 'must be an object');
			str(l, 'label', p, false);
			if (typeof l.url !== 'string' || !/^(https?:\/\/|mailto:)/.test(l.url)) err(`${p}.url`, 'must be an http(s) url');
		});
	};

	if (!isObj(data)) return { ok: false, errors: ['root: must be an object'] };
	if (data.version !== 1) err('version', 'must be 1');

	if (!isObj(data.intro)) err('intro', 'must be an object');
	else {
		str(data.intro, 'welcome', 'intro', false);
		str(data.intro, 'about', 'intro');
		links(data.intro.links, 'intro.links');
	}

	const ids = new Map<string, string>();
	const claim = (id: unknown, path: string): void => {
		if (typeof id !== 'string' || !ID_RE.test(id))
			return err(`${path}.id`, `must be lowercase-dashed, got ${JSON.stringify(id)}`);
		const prev = ids.get(id);
		if (prev) err(`${path}.id`, `duplicate id "${id}" (also at ${prev})`);
		else ids.set(id, path);
	};
	const related: [string, string][] = [];
	const withs: [string, string][] = [];
	const personIds = new Set<string>();
	const groveIds = new Set<string>();
	const nears: [string, string, unknown, string][] = [];

	if (!Array.isArray(data.groves)) err('groves', 'must be an array');
	else {
		data.groves.forEach((g, gi) => {
			const gp = `groves[${gi}]`;
			if (!isObj(g)) return err(gp, 'must be an object');
			claim(g.id, gp);
			if (typeof g.id === 'string') groveIds.add(g.id);
			str(g, 'title', gp, false);
			str(g, 'blurb', gp);
			if (!isObj(g.near)) err(`${gp}.near`, 'must be an object');
			else
				for (const [k, v] of Object.entries(g.near))
					nears.push([typeof g.id === 'string' ? g.id : '', k, v, `${gp}.near.${k}`]);
			if (!Array.isArray(g.trees)) return err(`${gp}.trees`, 'must be an array');
			g.trees.forEach((t, ti) => {
				const tp = `${gp}.trees[${ti}]`;
				if (!isObj(t)) return err(tp, 'must be an object');
				claim(t.id, tp);
				str(t, 'title', tp, false);
				str(t, 'blurb', tp);
				if (!Array.isArray(t.items)) return err(`${tp}.items`, 'must be an array');
				t.items.forEach((it, ii) => {
					const ip = `${tp}.items[${ii}]`;
					if (!isObj(it)) return err(ip, 'must be an object');
					claim(it.id, ip);
					if (typeof it.kind !== 'string' || !(KINDS as readonly string[]).includes(it.kind))
						err(`${ip}.kind`, `must be one of ${KINDS.join('|')}`);
					if (it.size !== undefined && !(typeof it.size === 'string' && it.size in SIZE_SCALE))
						err(`${ip}.size`, `must be one of ${Object.keys(SIZE_SCALE).join('|')}`);
					str(it, 'title', ip, false);
					str(it, 'blurb', ip);
					if (it.date !== undefined && (typeof it.date !== 'string' || !DATE_RE.test(it.date)))
						err(`${ip}.date`, 'must be YYYY or YYYY-MM');
					links(it.links, `${ip}.links`);
					if (!Array.isArray(it.media)) err(`${ip}.media`, 'must be an array');
					else {
						it.media.forEach((m, mi) => {
							const mp = `${ip}.media[${mi}]`;
							if (!isObj(m)) return err(mp, 'must be an object');
							if (typeof m.type !== 'string' || !MEDIA_TYPES.includes(m.type))
								err(`${mp}.type`, `must be one of ${MEDIA_TYPES.join('|')}`);
							str(m, 'alt', mp);
							if (typeof m.src !== 'string' || m.src === '') return err(`${mp}.src`, 'must be a non-empty string');
							if (m.type === 'youtube') {
								if (!/^[A-Za-z0-9_-]{11}$/.test(m.src)) err(`${mp}.src`, 'must be an 11 character youtube id');
							} else if (m.src.startsWith('/')) {
								if (!LOCAL_MEDIA_RE.test(m.src)) err(`${mp}.src`, 'local paths must look like /media/<itemId>/<file>');
							} else if (!/^https:\/\//.test(m.src)) err(`${mp}.src`, 'must be /media/... or an https url');
						});
					}
					if (it.with !== undefined) {
						if (!Array.isArray(it.with) || it.with.some((r) => typeof r !== 'string'))
							err(`${ip}.with`, 'must be an array of person ids');
						else for (const r of it.with as string[]) withs.push([r, `${ip}.with`]);
					}
					if (it.related !== undefined) {
						if (!Array.isArray(it.related) || it.related.some((r) => typeof r !== 'string'))
							err(`${ip}.related`, 'must be an array of item ids');
						else for (const r of it.related as string[]) related.push([r, `${ip}.related`]);
					}
					if (it.meta !== undefined && !isObj(it.meta)) err(`${ip}.meta`, 'must be an object');
				});
			});
		});
	}

	const pairs = new Set<string>();
	for (const [from, to, value, path] of nears) {
		if (!groveIds.has(to)) err(path, `unknown grove "${to}"`);
		else if (from === to) err(path, 'a grove cannot list itself');
		if (typeof value !== 'number' || !(value >= 0 && value <= 1)) err(path, 'must be a number from 0 to 1');
		const key = [from, to].sort().join('|');
		if (pairs.has(key)) err(path, `pair ${from}/${to} is listed twice (list each pair once)`);
		pairs.add(key);
	}
	for (const [ref, path] of related) if (!ids.has(ref)) err(path, `unknown item id "${ref}"`);
	if (data.people !== undefined) {
		if (!Array.isArray(data.people)) err('people', 'must be an array');
		else
			data.people.forEach((person: unknown, i: number) => {
				if (!isObj(person) || typeof person.id !== 'string' || !ID_RE.test(person.id) || typeof person.name !== 'string')
					return err(`people[${i}]`, 'needs a lowercase-dashed id and a name');
				if (personIds.has(person.id)) err(`people[${i}].id`, `duplicate person "${person.id}"`);
				personIds.add(person.id);
			});
	}
	for (const [ref, path] of withs) if (!personIds.has(ref)) err(path, `unknown person id "${ref}"`);

	return errors.length > 0 ? { ok: false, errors } : { ok: true, forest: data as unknown as Forest };
}

const result = validateForest(forestJson);
if (!result.ok) throw new Error(`content/forest.json is invalid:\n${result.errors.join('\n')}`);

export const forest: Forest = result.forest;

export interface FoundItem {
	item: Item;
	tree: Tree;
	grove: Grove;
}

export function allItems(): FoundItem[] {
	return forest.groves.flatMap((grove) =>
		grove.trees.flatMap((tree) => tree.items.map((item) => ({ item, tree, grove })))
	);
}

const itemIndex = new Map(allItems().map((f) => [f.item.id, f]));

export function findItem(id: string): FoundItem | undefined {
	return itemIndex.get(id);
}

/** 1 for the same grove, the listed value (symmetric) otherwise, 0 if unlisted. */
export function relatedness(groveA: string, groveB: string): number {
	if (groveA === groveB) return 1;
	const a = forest.groves.find((g) => g.id === groveA);
	const b = forest.groves.find((g) => g.id === groveB);
	return a?.near[groveB] ?? b?.near[groveA] ?? 0;
}

/** The items a person worked on, in file order. */
export function itemsWith(personId: string): FoundItem[] {
	return allItems().filter((found) => found.item.with?.includes(personId));
}
