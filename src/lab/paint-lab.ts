// A lab page for anything painted: the shell supplies variants and panels, this draws each
// variant into its cell with the watercolor renderer and one shared orbit camera.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { PaintData } from '../paint/data';
import { Floor } from '../paint/floor';
import { paintParams, type PaintLook } from '../paint/look';
import { Painter, Stage, type Painted } from '../paint/painter';
import type { LooseValues, ParamDef, Schema } from '../params/schema';
import { createLabShell } from './shell';

export interface PaintLabOptions<V> {
	title: string;
	blurb?: string;
	/** The module being studied: its values differ per variant. */
	module: ParamDef<Schema>;
	/** Paint data for one variant. Called again whenever its values change. */
	build(values: V): PaintData[];
	/** How big the thing is, so the camera can start framed on it. */
	frame(values: V): { height: number; radius: number };
	/** Half the width of a square of ground round the origin, for shadows to fall on. None if left out. */
	floor?: number;
}

export function createPaintLab<V>(opts: PaintLabOptions<V>) {
	const root = document.getElementById('app') as HTMLElement;
	const shell = createLabShell(root, {
		title: opts.title,
		blurb: opts.blurb,
		perVariant: [opts.module],
		shared: [paintParams]
	});

	const painter = new Painter();
	const canvas = painter.canvas;
	canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none';
	shell.canvasHost.appendChild(canvas);

	const valuesOf = (i: number) => shell.variants()[i].values[opts.module.id] as V;
	const look = () => shell.shared()[paintParams.id] as LooseValues as PaintLook;

	// one camera for every cell, so variants are always seen from the same place
	// framed on the tallest variant, so none starts cropped
	const first = shell
		.variants()
		.map((_, i) => opts.frame(valuesOf(i)))
		.reduce((a, b) => (b.height > a.height ? b : a));
	const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 900);
	const controls = new OrbitControls(camera, canvas);
	controls.target.set(0, first.height * 0.5, 0);
	const distance = (first.height * 0.62) / Math.tan((camera.fov * Math.PI) / 360);
	camera.position.set(distance * 0.5, first.height * 0.42, distance * 0.87);
	controls.enableDamping = true;
	controls.maxPolarAngle = Math.PI * 0.56;
	controls.minDistance = 3;
	controls.maxDistance = 600;
	controls.zoomToCursor = true;
	// `?cam=x,y,z,tx,ty,tz` puts the camera somewhere exact (for screenshots of a detail).
	const cam = new URLSearchParams(location.search).get('cam')?.split(',').map(Number);
	if (cam && cam.length === 6 && cam.every(Number.isFinite)) {
		camera.position.set(cam[0], cam[1], cam[2]);
		controls.target.set(cam[3], cam[4], cam[5]);
	}
	controls.update();

	// one stage per variant, rebuilt only when that variant's values change
	interface Slot {
		stage: Stage;
		painted: Painted[];
		key: string;
	}
	let slots: Slot[] = [];
	function sync() {
		const variants = shell.variants();
		const next: Slot[] = [];
		for (let i = 0; i < variants.length; i++) {
			const key = JSON.stringify(variants[i].values[opts.module.id]);
			let slot = slots.find((s) => s.key === key && !next.includes(s));
			if (!slot) {
				slot = { stage: new Stage(), painted: [], key };
				const half = opts.floor;
				if (half) slot.stage.floor = new Floor({ minX: -half, maxX: half, minZ: -half, maxZ: half });
				for (const data of opts.build(valuesOf(i))) {
					const painted = painter.createPainted(data);
					slot.painted.push(painted);
					slot.stage.add(painted);
				}
			}
			next.push(slot);
		}
		for (const old of slots) if (!next.includes(old)) old.painted.forEach((p) => p.dispose());
		slots = next;
	}
	shell.onChange((what) => {
		if (what === 'values' || what === 'structure') sync();
	});
	sync();

	let time = 0;
	let last = performance.now();
	let frames = 0;
	function frame(now: number) {
		requestAnimationFrame(frame);
		const settings = look();
		if (settings.animate) time += Math.min(0.1, (now - last) / 1000);
		last = now;
		controls.update();
		painter.fit(settings);
		painter.clear(settings);
		const host = canvas.getBoundingClientRect();
		const cells = shell.cells();
		for (let i = 0; i < slots.length && i < cells.length; i++) {
			const r = cells[i].getBoundingClientRect();
			if (r.width < 2 || r.height < 2) continue;
			painter.render(slots[i].stage, camera, settings, time, {
				x: r.left - host.left,
				y: r.top - host.top,
				width: r.width,
				height: r.height
			});
		}
		if (++frames === 2) window.__ready = true;
	}
	requestAnimationFrame(frame);
}
