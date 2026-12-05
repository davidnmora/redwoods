// The home page. For now: the opening view only. One redwood per body of work, seen from just
// above the canopy with mist moving through the tips, and the welcome fading in. The squirrel,
// the hanging things and the way down into the forest come next (see PLAN.md).

import * as THREE from 'three';
import { forest } from './content/forest';
import { createRedwood, redwoodParams } from './flora/redwood';
import { paintParams } from './paint/look';
import { Painter, Stage } from './paint/painter';
import { getPreset } from './params/presets';
import { resolve } from './params/schema';
import { createRandom } from './util/random';

const host = document.getElementById('stage') as HTMLElement;
const painter = new Painter();
painter.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
host.appendChild(painter.canvas);

const look = resolve(paintParams, { ...getPreset('paint', 'canopy')?.values });
const stage = new Stage();
const random = createRandom(11);

// Groves side by side, each a loose family circle of its trees.
const spacing = 34;
let tallest = 0;
forest.groves.forEach((grove, g) => {
	const centreX = (g - (forest.groves.length - 1) / 2) * spacing;
	const centreZ = -70 - random.range(0, 50);
	grove.trees.forEach((_, t) => {
		const angle = (t / grove.trees.length) * Math.PI * 2 + g;
		const ring = grove.trees.length > 1 ? 9 + random.range(0, 4) : 0;
		const height = random.range(54, 70);
		const values = resolve(redwoodParams, {
			seed: 1 + g * 17 + t * 5,
			height,
			crownStart: 0.45,
			fibres: 500,
			needles: 1300
		});
		const tree = painter.createPainted(createRedwood(values));
		tree.setPosition(centreX + Math.cos(angle) * ring, 0, centreZ + Math.sin(angle) * ring * 0.8);
		tree.setRotationY(random() * Math.PI * 2);
		stage.add(tree);
		tallest = Math.max(tallest, height);
	});
});

const camera = new THREE.PerspectiveCamera(34, 1, 0.5, 900);
const eye = new THREE.Vector3(0, tallest * 0.86, 62);
const aim = new THREE.Vector3(0, tallest * 0.74, -80);

// "Gently 3D": the pointer (or a drag) eases the view a few degrees, never more.
const want = { x: 0, y: 0 };
const now = { x: 0, y: 0 };
addEventListener('pointermove', (e) => {
	want.x = (e.clientX / innerWidth) * 2 - 1;
	want.y = (e.clientY / innerHeight) * 2 - 1;
});

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
let time = 0;
let last = performance.now();
let frames = 0;
function frame(t: number) {
	requestAnimationFrame(frame);
	const dt = Math.min(0.1, (t - last) / 1000);
	last = t;
	if (!reduced) time += dt;
	now.x += (want.x - now.x) * Math.min(1, dt * 2.5);
	now.y += (want.y - now.y) * Math.min(1, dt * 2.5);
	// Narrow screens stand a little further back, but not so far that the grove is lost in haze:
	// on a phone you see part of it, and will drag to see the rest.
	const back = Math.min(1.35, Math.max(1, 1.25 / (innerWidth / innerHeight)));
	camera.position.set(eye.x + now.x * 9, eye.y - now.y * 3, aim.z + (eye.z - aim.z) * back);
	camera.lookAt(aim.x + now.x * 2, aim.y, aim.z);
	painter.fit(look);
	painter.render(stage, camera, look, time);
	if (++frames === 2) window.__ready = true;
}
requestAnimationFrame(frame);

// The welcome, a line at a time.
const welcome = document.getElementById('welcome');
if (welcome) {
	const lines = forest.intro.welcome.split(/(?<=\.\.\.)\s+/);
	lines.forEach((line, i) => {
		const p = document.createElement('p');
		p.textContent = line;
		p.style.animationDelay = `${1.2 + i * 2.6}s`;
		welcome.appendChild(p);
	});
}
