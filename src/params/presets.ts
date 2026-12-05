// Named slider settings per module, stored as presets/<module>/<name>.json. Loaded at build time;
// in dev they can also be saved and deleted through the save endpoint (see src/dev/vite-plugin-save.ts).
import type { Preset } from './schema';

const files = import.meta.glob<Preset>('/presets/*/*.json', { eager: true, import: 'default' });

const byModule = new Map<string, Map<string, Preset>>();
const listeners = new Set<() => void>();

function put(preset: Preset) {
	let m = byModule.get(preset.module);
	if (!m) byModule.set(preset.module, (m = new Map()));
	m.set(preset.name, preset);
}

for (const preset of Object.values(files)) if (preset && preset.module && preset.name) put(preset);

export const canSave: boolean = import.meta.env.DEV;

/** 'Tall & Thin!' becomes 'tall-thin': safe as a file name. */
export function slug(text: string): string {
	return text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');
}

export function listPresets(moduleId: string): Preset[] {
	return [...(byModule.get(moduleId)?.values() ?? [])].sort((a, b) => a.name.localeCompare(b.name));
}

export function getPreset(moduleId: string, name: string): Preset | undefined {
	return byModule.get(moduleId)?.get(name);
}

/** Called after the list changes (save, delete), so open panels can refresh their dropdowns. */
export function onPresetsChange(fn: () => void): () => void {
	listeners.add(fn);
	return () => listeners.delete(fn);
}

function url(moduleId: string, name: string): string {
	const s = slug(name);
	if (!s || !slug(moduleId)) throw new Error(`bad preset name "${name}"`);
	return `/__save/presets/${slug(moduleId)}/${s}.json`;
}

async function check(res: Response) {
	if (!res.ok) throw new Error(`save failed: ${res.status} ${await res.text()}`);
}

export async function savePreset(preset: Preset): Promise<void> {
	if (!canSave) throw new Error('presets can only be saved in dev');
	await check(
		await fetch(url(preset.module, preset.name), {
			method: 'PUT',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(preset)
		})
	);
	put(preset);
	listeners.forEach((fn) => fn());
}

export async function deletePreset(moduleId: string, name: string): Promise<void> {
	if (!canSave) throw new Error('presets can only be deleted in dev');
	await check(await fetch(url(moduleId, name), { method: 'DELETE' }));
	byModule.get(moduleId)?.delete(name);
	listeners.forEach((fn) => fn());
}
