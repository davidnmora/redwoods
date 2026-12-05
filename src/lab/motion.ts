// Movement lab: one bare redwood, a squirrel, nothing in the way. Play with the keys, or let one of
// the loops run (scurry, climb, leap) while you move the sliders. `?play=climb&slow=0.25&shot=1`
// starts a loop in slow motion with the chrome hidden, for screenshots.

import * as THREE from 'three';
import { createSquirrelRig, squirrelParams } from '../fauna/squirrel';
import { createRedwood, redwoodParams } from '../flora/redwood';
import { paintParams } from '../paint/look';
import { Painter, Stage } from '../paint/painter';
import { createPane, createPanel } from '../params/panel';
import { getPreset } from '../params/presets';
import { resolve } from '../params/schema';
import { site } from '../util/url';
import { createBends } from '../world/bends';
import { buildClimbable } from '../world/climb';
import { createSquirrelState, motionParams, step, type Input } from '../world/motion';
import { createFigure, poseFigure } from '../world/rig';

const query = new URLSearchParams(location.search);
if (query.has('shot')) document.body.classList.add('shot');

const painter = new Painter();
painter.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
(document.getElementById('stage') as HTMLElement).appendChild(painter.canvas);
const look = resolve(paintParams, { haze: 0, mist: 0, sheets: 0, wind: 0 });
const motion = resolve(motionParams, { ...getPreset('squirrel-motion', 'default')?.values });
const stage = new Stage();

// A tree with its limbs but no needles, so nothing hides the squirrel.
const tree = createRedwood(
	resolve(redwoodParams, { seed: 5, height: 40, girth: 1.3, flare: 0.7, lean: 0, meander: 0, crownStart: 0.3, branches: 26, branchLength: 9, crownTaper: 0.2, droop: 0.15, sprays: 0, needles: 0, stubs: 0, char: 0 })
);
stage.add(painter.createPainted(tree));
const world = buildClimbable([{ skeleton: tree.skeleton, x: 0, z: 0, rotation: 0.4 }], 4);
for (const mesh of stage.wash.children) mesh.rotation.y = 0.4;
for (const mesh of stage.strokes.children) mesh.rotation.y = 0.4;

const bends = createBends(world, painter);
const figure = createFigure(painter, stage, createSquirrelRig(resolve(squirrelParams, { size: 1.9 })));
// the longest limb reaching right, somewhere in the middle
let seat = 0;
world.perches.forEach((perch, i) => {
	const good = (p: typeof perch) => (p.dir > 0 ? p.maxX - p.minX : 0) - Math.abs(p.rootY - 20) * 0.3;
	if (good(perch) > good(world.perches[seat])) seat = i;
});
const limb = world.perches[seat];
const home = { x: limb.rootX + (limb.tipX - limb.rootX) * 0.3, y: limb.rootY };
const squirrel = createSquirrelState({ kind: 'perch', perch: seat }, home.x, home.y, 0);

// --- loops: scripted key presses, so a gait can be watched while it is tuned ---------------------
type Loop = (t: number) => Input;
let heading = 1;
const none: Input = { x: 0, y: 0, jump: false };
const loops: Record<string, Loop> = {
	scurry: () => {
		// out towards the tip and back, turning short of either end
		const along = (squirrel.x - limb.rootX) / (limb.tipX - limb.rootX);
		if (along > 0.82) heading = -limb.dir;
		if (along < 0.22) heading = limb.dir;
		return { x: heading, y: 0, jump: false };
	},
	climb: (t) => {
		if (squirrel.hold.kind === 'perch') return { x: -limb.dir, y: 0, jump: false };
		const phase = (t % 4) / 4;
		return { x: 0, y: phase < 0.42 ? 1 : phase < 0.5 ? 0 : phase < 0.92 ? -1 : 0, jump: false };
	},
	leap: (t) => {
		if (squirrel.hold.kind === 'trunk') return { x: 0, y: Math.sign(limb.rootY - squirrel.y) || 1, jump: false };
		const phase = t % 2.4;
		if (squirrel.hold.kind === 'ground' || squirrel.y < home.y - 6) reset();
		return { x: phase < 1.2 ? 1 : -1, y: 0, jump: (phase > 0.25 && phase < 0.7) || (phase > 1.45 && phase < 1.9) };
	},
	rest: () => none
};
function reset() {
	Object.assign(squirrel, createSquirrelState({ kind: 'perch', perch: seat }, home.x, home.y, 0));
}
let playing = query.get('play') ?? '';
let slow = Number(query.get('slow')) || 1;
let loopTime = 0;

const bar = document.getElementById('bar') as HTMLElement;
bar.innerHTML = `<a href="${site('/lab/')}">← labs</a><strong>Squirrel movement</strong>`;
const buttons: HTMLButtonElement[] = [];
for (const name of ['keys', ...Object.keys(loops)]) {
	const b = document.createElement('button');
	b.textContent = name;
	b.onclick = () => {
		playing = name === 'keys' ? '' : name;
		loopTime = 0;
		reset();
		mark();
	};
	bar.appendChild(b);
	buttons.push(b);
}
for (const speed of [1, 0.25, 0.1]) {
	const b = document.createElement('button');
	b.textContent = speed === 1 ? 'full speed' : `${speed}x`;
	b.onclick = () => {
		slow = speed;
		mark();
	};
	bar.appendChild(b);
	buttons.push(b);
}
function mark() {
	for (const b of buttons) {
		const t = b.textContent ?? '';
		b.classList.toggle('on', t === (playing || 'keys') || t === (slow === 1 ? 'full speed' : `${slow}x`));
	}
}
mark();

const pane = createPane(document.getElementById('panel') as HTMLElement);
createPanel(document.getElementById('panel') as HTMLElement, motionParams, motion, { pane, onChange: () => {}, expanded: true });

const keys = new Set<string>();
const KEYS: Record<string, string> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ' ': 'jump' };
addEventListener('keydown', (e) => {
	const key = KEYS[e.key];
	if (!key || (e.target as HTMLElement).closest?.('#panel')) return;
	e.preventDefault();
	keys.add(key);
	if (playing) {
		playing = '';
		mark();
	}
});
addEventListener('keyup', (e) => keys.delete(KEYS[e.key]));

const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 400);
const focus = new THREE.Vector2(home.x, home.y + 1);
const view = Number(query.get('view')) || 11; // world units of height in frame
const STEP = 1 / 120;
let last = performance.now();
let owed = 0;
let frames = 0;
let time = 0;
function frame(now: number) {
	requestAnimationFrame(frame);
	const dt = Math.min(0.1, (now - last) / 1000) * slow;
	last = now;
	time += dt;
	owed += dt;
	while (owed >= STEP) {
		owed -= STEP;
		loopTime += STEP;
		const input: Input = playing
			? (loops[playing] ?? loops.rest)(loopTime)
			: {
					x: (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0),
					y: (keys.has('up') ? 1 : 0) - (keys.has('down') ? 1 : 0),
					jump: keys.has('jump')
				};
		step(squirrel, input, world, motion, STEP);
		if (squirrel.hold.kind === 'ground') reset();
		let slope = 0;
		if (squirrel.hold.kind === 'perch') {
			const perch = world.perches[squirrel.hold.perch];
			slope = Math.atan2(perch.yAt(squirrel.x + 0.4) - perch.yAt(squirrel.x - 0.4), 0.8);
		}
		bends.step([squirrel], STEP);
		poseFigure(figure, squirrel, motion, slope, STEP, squirrel.hold.kind === 'perch' ? bends.sagAt(squirrel.hold.perch, squirrel.x) : 0);
	}
	focus.x += (squirrel.x - focus.x) * Math.min(1, (dt / slow) * 5);
	focus.y += (squirrel.y + 0.8 - focus.y) * Math.min(1, (dt / slow) * 5);
	const distance = view / 2 / Math.tan((camera.fov * Math.PI) / 360);
	camera.position.set(focus.x, focus.y + 0.5, distance);
	camera.lookAt(focus.x, focus.y, 0);
	bends.show();
	painter.fit(look);
	painter.render(stage, camera, look, time);
	if (++frames === 2) window.__ready = true;
}
requestAnimationFrame(frame);
Object.assign(window, { __squirrel: squirrel, __bends: bends, __seat: seat, __limb: limb });
