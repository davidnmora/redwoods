// The home page: a grove of redwoods, one per body of work, and you as a squirrel in it.
//
// It opens at the very top of a tree, close in, with mist thick across the upper part of the
// view and the welcome fading in over it. Arrow keys scurry and climb, space jumps; dragging
// moves the view and the squirrel makes its own way after it; a tap sends it to that spot.
//
// Still to come (see PLAN.md): things hanging in the branches, and real pathfinding.

import * as THREE from 'three';
import { forest } from './content/forest';
import { createSquirrelRig, squirrelParams } from './fauna/squirrel';
import { createRedwood, redwoodParams, type ExtraLimb } from './flora/redwood';
import { Floor } from './paint/floor';
import { paintParams } from './paint/look';
import { Painter, Stage } from './paint/painter';
import { getPreset } from './params/presets';
import { resolve } from './params/schema';
import { createRandom } from './util/random';
import { arrived, autopilot, type Goal } from './world/autopilot';
import { createBends } from './world/bends';
import { buildClimbable, type PlacedTree } from './world/climb';
import { createFriends } from './world/friends';
import { createHangings } from './world/hangings';
import { createWayfinding, type WayGrove } from './world/wayfinding';
import { createSquirrelState, motionParams, step, type Input } from './world/motion';
import { createFigure, poseFigure } from './world/rig';

const host = document.getElementById('stage') as HTMLElement;
const painter = new Painter();
painter.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none';
host.appendChild(painter.canvas);

const look = resolve(paintParams, { ...getPreset('paint', 'canopy')?.values });
const motion = resolve(motionParams, { ...getPreset('squirrel-motion', 'default')?.values });
const stage = new Stage();
const random = createRandom(11);

// --- the grove: every tree of every grove in one shallow band, families standing close --------
// A plain address gets the opening; an `#item` address goes straight to that item.
const landing = location.hash.length <= 1;
const placed: PlacedTree[] = [];
const trunkOfTree = new Map<string, number>();
const wayGroves: WayGrove[] = [];
let cursor = 0;
let tallest = 0;
// First where each tree stands and how it is built...
interface Standing {
	grove: number;
	x: number;
	z: number;
	away: number;
	values: ReturnType<typeof resolve<typeof redwoodParams.schema>>;
	extras: ExtraLimb[];
}
const standing: Standing[] = [];
forest.groves.forEach((grove, g) => {
	// A family stands as redwoods do: trunks a few steps apart, sprung from one old root, each
	// leaning a little away from the others.
	const n = grove.trees.length;
	const spread = 4.6;
	const centre = cursor + ((n - 1) * spread) / 2;
	const wayGrove: WayGrove = { id: grove.id, title: grove.title, trees: [] };
	wayGroves.push(wayGrove);
	grove.trees.forEach((content, t) => {
		trunkOfTree.set(content.id, standing.length);
		const height = random.range(57, 66);
		const x = cursor + t * spread + random.range(-0.8, 0.8);
		const z = n > 1 ? random.range(-3.5, 3.5) : 0;
		const away = Math.atan2(-z * 0.6, n > 1 ? x - centre || 0.01 : 1);
		const values = resolve(redwoodParams, {
			seed: 1 + g * 17 + t * 5,
			height,
			girth: random.range(1.2, 2),
			flare: random.range(0.6, 1.2),
			lean: n > 1 ? random.range(0.03, 0.07) : 0.01,
			crownStart: random.range(0.42, 0.52),
			fibres: 800,
			plates: 110,
			needles: 1300
		});
		standing.push({ grove: g, x, z, away, values, extras: [] });
		wayGrove.trees.push({ id: content.id, title: content.title, x, z, height });
		tallest = Math.max(tallest, height);
	});
	cursor += (n - 1) * spread + 17; // open ground between families
});
// ...then the few limbs that reach right across to a neighbour, as some do in a real grove. Most
// neighbours have to be jumped between; these can be walked. There is always one across the open
// ground between two families, so the whole forest can be crossed without touching the ground.
for (let i = 0; i + 1 < standing.length; i++) {
	const a = standing[i];
	const b = standing[i + 1];
	if (a.grove === b.grove && random() < 0.5) continue;
	const y = 0.6 * Math.min(a.values.height, b.values.height) + random.range(-5, 5);
	// where each trunk's middle is at that height (they lean), and how thick it is there
	const axis = (tree: Standing) => {
		const t = y / tree.values.height;
		const drift = t * t * tree.values.height * tree.values.lean;
		return {
			x: tree.x + drift * Math.cos(tree.away),
			z: tree.z - drift * Math.sin(tree.away),
			r: tree.values.girth * (0.035 + 0.965 * Math.pow(1 - t, tree.values.taper))
		};
	};
	const pa = axis(a);
	const pb = axis(b);
	const towards = Math.atan2(pb.z - pa.z, pb.x - pa.x);
	const gap = Math.hypot(pb.x - pa.x, pb.z - pa.z);
	a.extras.push({ angle: a.away + towards, height: y, length: gap / 2 - pa.r + 1.1 });
	b.extras.push({ angle: b.away + towards + Math.PI, height: y, length: gap / 2 - pb.r + 1.1 });
}
for (const tree of standing) {
	const data = createRedwood(tree.values, tree.extras);
	const painted = painter.createPainted(data);
	painted.setPosition(tree.x, 0, tree.z);
	painted.setRotationY(tree.away);
	stage.add(painted);
	placed.push({ skeleton: data.skeleton, x: tree.x, z: tree.z, rotation: tree.away });
}
const middle = (placed[0].x + placed[placed.length - 1].x) / 2;
// More forest behind, out of reach, fading into the haze. (Hidden in the zoomed-out view, where
// only the trees that stand for something should be read.)
const backdrop: ReturnType<Painter['createPainted']>[] = [];
for (let i = 0; i < 14; i++) {
	const data = createRedwood(
		resolve(redwoodParams, { seed: 300 + i, height: random.range(52, 72), fibres: 160, plates: 30, needles: 500, stubs: 2 })
	);
	const tree = painter.createPainted(data);
	tree.setPosition(placed[0].x - 40 + (i / 13) * (cursor + 70) + random.range(-6, 6), 0, random.range(-110, -26));
	tree.setRotationY(random() * 6.28);
	stage.add(tree);
	backdrop.push(tree);
}
const world = buildClimbable(placed);
const bends = createBends(world, painter);

// --- the squirrel --------------------------------------------------------------------------
const figure = createFigure(
	painter,
	stage,
	createSquirrelRig(resolve(squirrelParams, { ...getPreset('squirrel', 'default')?.values, size: 1.9 }))
);

// It starts at the top of the tree nearest the middle.
let home = 0;
placed.forEach((tree, i) => {
	if (Math.abs(tree.x - middle) < Math.abs(placed[home].x - middle)) home = i;
});
// ...out on the highest limb that is long enough to sit on, looking out over the grove.
const start = world.trunks[home];
let seat = -1;
world.perches.forEach((perch, i) => {
	if (perch.tree !== home || perch.rootY > start.height * 0.9 || perch.maxX - perch.minX < 3) return;
	if (seat < 0 || perch.rootY > world.perches[seat].rootY) seat = i;
});
const startY = start.height * 0.9;
const seatSpot =
	seat >= 0
		? {
				x: world.perches[seat].rootX + (world.perches[seat].tipX - world.perches[seat].rootX) * 0.55,
				y: world.perches[seat].rootY
			}
		: { x: start.xAt(startY), y: startY };
// On a plain landing the squirrel is not there yet: it waits down the trunk, out of sight, and
// runs up into view when the words call for it.
const squirrel =
	landing && seat >= 0
		? createSquirrelState(
				{ kind: 'trunk', tree: home, side: world.perches[seat].dir },
				start.xAt(seatSpot.y - 26),
				seatSpot.y - 26,
				start.zAt(seatSpot.y - 26)
			)
		: seat >= 0
			? createSquirrelState({ kind: 'perch', perch: seat }, seatSpot.x, seatSpot.y, start.zAt(startY))
			: createSquirrelState({ kind: 'trunk', tree: home, side: 1 }, seatSpot.x, seatSpot.y, start.zAt(startY));
if (seat >= 0) squirrel.facing = world.perches[seat].dir;

// --- input: keys, or a goal from a drag or a tap -----------------------------------------------
const keys = new Set<string>();
const KEYS: Record<string, string> = {
	ArrowLeft: 'left',
	ArrowRight: 'right',
	ArrowUp: 'up',
	ArrowDown: 'down',
	a: 'left',
	d: 'right',
	w: 'up',
	s: 'down',
	' ': 'jump'
};
let goal: Goal | null = null;
/** Inputs played by the page itself (the opening), until the visitor takes over. */
let scripted: (() => Input) | null = null;
let goalBest = Infinity;
let goalStalled = 0;
let touched = false;
const wake = () => {
	if (touched) return;
	touched = true;
	scripted = null;
	document.body.classList.add('awake');
};
addEventListener('keydown', (e) => {
	const key = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
	if (!key || e.metaKey || e.ctrlKey || e.altKey) return;
	e.preventDefault();
	keys.add(key);
	goal = null;
	following = true;
	wake();
});
addEventListener('keyup', (e) => {
	const key = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
	if (key) keys.delete(key);
});
addEventListener('blur', () => keys.clear());
addEventListener('keydown', (e) => {
	if (e.key === 'Escape' && overviewOn) setOverview(false);
});

const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 900);
// On a plain landing the view begins well above: the tips of the trees only reach the middle.
const focus = landing ? new THREE.Vector2(seatSpot.x, start.height + 1) : new THREE.Vector2(squirrel.x, squirrel.y + 3);
let following = true; // the view follows the squirrel, unless it has been dragged away
let viewHeight = 18;
const unitsPerPixel = () => viewHeight / innerHeight;

// Zoomed right out, the whole forest is in frame, with its names. A pinch or a scroll (or the
// button) goes out; the other way, or a tap on a tree or on a hanging thing, comes back. The keys
// still move the squirrel while zoomed out.
let overviewOn = false;
let overview = 0; // eased 0..1
const setOverview = (on: boolean) => {
	if (on) wake();
	overviewOn = on;
	document.body.classList.toggle('overview', on);
};
let wheel = 0;
let wheelAt = 0;
addEventListener(
	'wheel',
	(e) => {
		e.preventDefault();
		if (e.timeStamp - wheelAt > 400) wheel = 0;
		wheelAt = e.timeStamp;
		wheel += e.deltaY * (e.ctrlKey ? 4 : 1); // ctrl+wheel is a trackpad pinch: small numbers
		if (wheel > 90 && !overviewOn) setOverview(true);
		if (wheel < -90 && overviewOn) setOverview(false);
		if (Math.abs(wheel) > 90) wheel = 0;
	},
	{ passive: false }
);
const fingers = new Map<number, { x: number; y: number }>();
let pinch = 0;

let drag: { id: number; x: number; y: number; moved: number } | null = null;
painter.canvas.addEventListener('pointerdown', (e) => {
	floor.lift();
	fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
	if (fingers.size === 2) {
		const [a, b] = [...fingers.values()];
		pinch = Math.hypot(a.x - b.x, a.y - b.y);
		drag = null;
		return;
	}
	drag = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: 0 };
	painter.canvas.setPointerCapture(e.pointerId);
});
painter.canvas.addEventListener('pointermove', (e) => {
	if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
	// A mark on the ground wherever the pointer passes over it: a mouse with no button held, or
	// one finger dragging (which also moves the view, as below).
	if (e.pointerType === 'mouse' ? e.buttons === 0 : fingers.size === 1) markGround(e);
	else floor.lift();
	if (fingers.size === 2 && pinch > 0) {
		const [a, b] = [...fingers.values()];
		const spread = Math.hypot(a.x - b.x, a.y - b.y);
		if (spread < pinch * 0.75 && !overviewOn) setOverview(true);
		if (spread > pinch * 1.3 && overviewOn) setOverview(false);
		return;
	}
	if (!drag || drag.id !== e.pointerId) return;
	const dx = e.clientX - drag.x;
	const dy = e.clientY - drag.y;
	drag.x = e.clientX;
	drag.y = e.clientY;
	drag.moved += Math.abs(dx) + Math.abs(dy);
	if (drag.moved < 6 || overviewOn) return;
	wake();
	following = false;
	focus.x -= dx * unitsPerPixel();
	focus.y += dy * unitsPerPixel();
	focus.x = Math.min(placed[placed.length - 1].x + 20, Math.max(placed[0].x - 20, focus.x));
	focus.y = Math.min(tallest + 6, Math.max(3, focus.y));
	setGoal(focus.x, focus.y);
});
const release = (e: PointerEvent) => {
	if (e.pointerType !== 'mouse') floor.lift();
	fingers.delete(e.pointerId);
	if (fingers.size < 2) pinch = 0;
	if (!drag || drag.id !== e.pointerId) return;
	if (drag.moved < 6) {
		if (overviewOn) setOverview(false);
		// a tap: go there
		wake();
		const u = unitsPerPixel();
		setGoal(focus.x + (e.clientX - innerWidth / 2) * u, focus.y - (e.clientY - innerHeight / 2) * u);
		following = true;
	}
	drag = null;
};
painter.canvas.addEventListener('pointerup', release);
painter.canvas.addEventListener('pointercancel', release);
// (over a card or a button the canvas has no events: the mark breaks there, not drawn across)
painter.canvas.addEventListener('pointerleave', () => floor.lift());
function setGoal(x: number, y: number) {
	goal = { x, y: Math.max(0, y) };
	goalBest = Infinity;
	goalStalled = 0;
}

// --- the things hanging in the trees ---------------------------------------------------------
const overlay = document.getElementById('hangings') as HTMLElement;
const hangings = createHangings({
	host: overlay,
	forest,
	world,
	trunkOf: (id) => trunkOfTree.get(id) ?? 0,
	camera,
	sagAt: bends.sagAt,
	goTo: (x, y) => {
		wake();
		setGoal(x, y);
		following = true;
		if (overviewOn) setOverview(false); // asked for from the zoomed-out view: go in to it
	}
});
let quiet = 0;
let framing: { x: number; y: number } | null = null;
let focusId: string | null = null;

// --- collaborators, as squirrels -----------------------------------------------------------------
const friends = createFriends({
	host: overlay,
	forest,
	world,
	painter,
	stage,
	hangings,
	camera,
	motion,
	bends,
	start: seatSpot
});

// --- finding your way: where you are, the neighbouring groves, the zoomed-out names -----------
const wayfinding = createWayfinding({
	host: document.getElementById('wayfinding') as HTMLElement,
	groves: wayGroves,
	camera,
	goTo: (x, y) => {
		wake();
		setGoal(x, y);
		following = true;
	},
	setOverview
});
const forestLeft = placed[0].x - 18;
const forestRight = placed[placed.length - 1].x + 18;

// --- the ground: shadows, and the marks the pointer leaves -------------------------------------
// Wide enough for the whole row and its margins, deep enough for the band the trees stand in and
// a little of the forest behind; it reaches forward to under the camera.
const floor = new Floor({ minX: forestLeft - 25, maxX: forestRight + 25, minZ: -45, maxZ: 40 });
stage.floor = floor;
function markGround(e: PointerEvent) {
	const r = painter.canvas.getBoundingClientRect();
	const x = ((e.clientX - r.left) / r.width) * 2 - 1;
	const y = 1 - ((e.clientY - r.top) / r.height) * 2;
	floor.drawTo(camera, x, y, look.trailRadius);
}
const hazeClose = look.haze;
const ceilingClose = look.mist;
const sheetsClose = look.sheets;

// --- the frame -------------------------------------------------------------------------------
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const STEP = 1 / 120;
let time = 0;
let last = performance.now();
let owed = 0;
let frames = 0;
let yaw = 0;

function frame(t: number) {
	requestAnimationFrame(frame);
	const dt = Math.min(0.1, (t - last) / 1000);
	last = t;
	if (!reduced) time += dt;

	owed += dt;
	while (owed >= STEP) {
		owed -= STEP;
		let input: Input;
		if (scripted) {
			input = scripted();
		} else if (goal) {
			input = autopilot(squirrel, goal, world);
			const distance = Math.hypot(goal.x - squirrel.x, goal.y - squirrel.y);
			if (distance < goalBest - 0.5) {
				goalBest = distance;
				goalStalled = 0;
			} else goalStalled += STEP;
			if ((arrived(squirrel, goal) && squirrel.hold.kind !== 'air') || goalStalled > 3) {
				goal = null;
				if (!drag) following = true;
			}
		} else {
			input = {
				x: (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0),
				y: (keys.has('up') ? 1 : 0) - (keys.has('down') ? 1 : 0),
				jump: keys.has('jump')
			};
		}
		step(squirrel, input, world, motion, STEP);
		let slope = 0;
		if (squirrel.hold.kind === 'perch') {
			const perch = world.perches[squirrel.hold.perch];
			slope = Math.atan2(perch.yAt(squirrel.x + 0.4) - perch.yAt(squirrel.x - 0.4), 0.8);
		}
		friends.step(squirrel, focusId, STEP, touched || !landing);
		bends.step([squirrel, ...friends.squirrels()], STEP);
		const sag = squirrel.hold.kind === 'perch' ? bends.sagAt(squirrel.hold.perch, squirrel.x) : 0;
		poseFigure(figure, squirrel, motion, slope, STEP, sag);
	}

	// The view: close on the squirrel, a little ahead of where it is going, easing out when it
	// travels fast. Before the first touch it sits higher, leaving the mist room for the words.
	const speed = Math.hypot(squirrel.vx, squirrel.vy);
	const aspect = innerWidth / innerHeight;
	const close = Math.max(18 + Math.min(8, speed * 0.4), 13 / aspect);
	// zoomed out: every tree in frame, with room above for the names
	const whole = Math.max(tallest + 46, (forestRight - forestLeft) / aspect);
	overview += ((overviewOn ? 1 : 0) - overview) * Math.min(1, dt * 3);
	const wanted = close * Math.pow(whole / close, overview); // even steps of zoom, not of height
	viewHeight += (wanted - viewHeight) * Math.min(1, dt * (overviewOn || overview > 0.02 ? 5 : 1.6));
	if (overviewOn) {
		focus.x += ((forestLeft + forestRight) / 2 - focus.x) * Math.min(1, dt * 3);
		focus.y += (whole / 2 - 4 - focus.y) * Math.min(1, dt * 3); // the ground near the bottom edge, names above
	} else if (opening && !touched) {
		// The opening: a slow drift down from above the tips to where the squirrel will sit.
		const rest = seatSpot.y + viewHeight * 0.16;
		const k = Math.min(1, opening.t / 13);
		const eased = k * k * (3 - 2 * k);
		focus.x += (seatSpot.x - focus.x) * Math.min(1, dt * 2);
		focus.y = start.height + 1 + (rest - (start.height + 1)) * eased;
	} else if (following && !drag) {
		const lift = touched ? 1.5 : viewHeight * 0.16;
		// At a hanging thing, the view settles between it and the squirrel.
		const fx = framing ? (squirrel.x + framing.x) / 2 : squirrel.x + squirrel.vx * 0.28;
		const fy = framing ? (squirrel.y + framing.y) / 2 : squirrel.y + lift + squirrel.vy * 0.1;
		const ease = Math.min(1, dt * (framing ? 2.2 : 4.5));
		focus.x += (fx - focus.x) * ease;
		focus.y += (fy - focus.y) * ease;
	}
	const distance = viewHeight / 2 / Math.tan((camera.fov * Math.PI) / 360);
	// "Gently 3D": the view swings a few degrees with the travel, never more.
	yaw += (Math.max(-1, Math.min(1, squirrel.vx / motion.run)) * 0.05 - yaw) * Math.min(1, dt * 1.2);
	camera.position.set(focus.x + Math.sin(yaw) * distance, focus.y + 1.5, Math.cos(yaw) * distance);
	camera.lookAt(focus.x, focus.y, 0);

	camera.updateMatrixWorld();

	// Fog: the ceiling sits just above the tallest tip. The veil in front of everything is thin,
	// and begins where that ceiling is on screen.
	look.mistHeight = tallest;
	look.veilFrom = Math.min(1.1, Math.max(0.05, 0.5 + (tallest - 6 - focus.y) / viewHeight));
	// From far off the fog would swallow everything: it lifts as the view pulls back, and the
	// haze is kept to what it was close in.
	look.haze = hazeClose * Math.min(1, 34 / distance);
	look.mist = ceilingClose * (1 - 0.8 * overview);
	look.sheets = sheetsClose * (1 - 0.7 * overview);
	look.veil = 0.2 * (1 - overview);
	const showBackdrop = overview < 0.35;
	if (backdrop[0].wash.visible !== showBackdrop) {
		for (const tree of backdrop) for (const part of tree.parts) part.visible = showBackdrop;
	}

	const hung = hangings.update({ squirrel, time, dt, width: innerWidth, height: innerHeight, overview });
	framing = hung.focus;
	focusId = hung.focus?.id ?? null;
	friends.draw(innerWidth, innerHeight);
	placeGuide();
	playOpening(dt);
	// Zoomed out the squirrel is a few pixels of grey among a lot of green: a soft white halo
	// behind it, only then, so the eye finds it.
	if (halo) {
		const show = overview > 0.25;
		if (show !== haloShown) {
			haloShown = show;
			halo.classList.toggle('live', show);
		}
		if (show) {
			guidePoint.set(squirrel.x, squirrel.y + 0.9, squirrel.z).project(camera);
			const hx = (guidePoint.x * 0.5 + 0.5) * innerWidth;
			const hy = (-guidePoint.y * 0.5 + 0.5) * innerHeight;
			halo.style.transform = `translate3d(${hx.toFixed(1)}px,${hy.toFixed(1)}px,0)`;
			halo.style.opacity = Math.min(1, (overview - 0.25) * 2.5).toFixed(2);
		}
	}
	wayfinding.update({
		squirrelX: squirrel.x,
		squirrelY: squirrel.y,
		overview,
		overviewOn,
		awake: touched,
		width: innerWidth,
		height: innerHeight
	});
	quiet += (hung.quiet - quiet) * Math.min(1, dt * 3);
	look.wash = 1 - 0.45 * quiet;
	look.outline = 0.9 - 0.5 * quiet;

	bends.show();
	painter.fit(look);
	painter.render(stage, camera, look, time);
	if (++frames === 2) window.__ready = true;
}
requestAnimationFrame(frame);

// --- first landing: the words a beat at a time, then the squirrel, then how to move -----------------
const BEATS = [0.8, 2.8, 4.8, 7.0]; // seconds; later beats wait for the squirrel to settle
const RUN_IN = 8.2;
const welcome = document.getElementById('welcome');
const guide = document.getElementById('guide');
const beats: HTMLElement[] = [];
const opening = landing ? { t: 0, shown: 0, running: false, settled: false } : null;
if (welcome && landing) {
	for (const line of forest.intro.welcome.split('\n')) {
		const p = document.createElement('p');
		line.split(' | ').forEach((beat, i) => {
			const span = document.createElement('span');
			span.className = 'beat';
			span.textContent = (i > 0 ? ' ' : '') + beat;
			p.appendChild(span);
			beats.push(span);
		});
		welcome.appendChild(p);
	}
}
// Beside the squirrel once it has settled, until the first touch: the keys, and "drag".
const HAND =
	'<svg class="hand" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2"/><path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2"/><path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/></svg>';
if (guide && landing) {
	const coarse = matchMedia('(pointer: coarse)').matches;
	guide.innerHTML = coarse
		? `<span class="how"><span class="say">${HAND} drag, or tap where to go</span></span>`
		: `<span class="how"><span class="keys" role="img" aria-label="arrow keys"><kbd>↑</kbd><kbd>←</kbd><kbd>↓</kbd><kbd>→</kbd></span><span class="say">or ${HAND} drag</span></span>`;
} else guide?.remove();
/** Steps the opening along. Stops mattering at the first touch. */
function playOpening(dt: number) {
	if (!opening || touched) return;
	opening.t += dt;
	const due = opening.settled ? beats.length : BEATS.filter((at) => opening.t >= at).length;
	while (opening.shown < Math.min(due, beats.length)) beats[opening.shown++].classList.add('in');
	if (!opening.running && opening.t >= RUN_IN) {
		// Up the trunk, out along the limb, and stop: played as key presses, like everything else.
		opening.running = true;
		const perch = world.perches[seat];
		scripted = () => {
			if (squirrel.hold.kind === 'trunk') {
				const dy = perch.rootY - squirrel.y;
				return Math.abs(dy) > 0.4 ? { x: 0, y: Math.sign(dy), jump: false } : { x: perch.dir, y: 0, jump: false };
			}
			if (squirrel.hold.kind === 'perch' && perch.dir * (seatSpot.x - squirrel.x) > 0.3) {
				return { x: perch.dir, y: 0, jump: false };
			}
			scripted = null;
			return { x: 0, y: 0, jump: false };
		};
	}
	if (opening.running && !opening.settled && !scripted && Math.abs(squirrel.vx) < 0.1) {
		opening.settled = true;
		guide?.classList.add('live');
	}
}
const guidePoint = new THREE.Vector3();
const halo = document.getElementById('halo');
let haloShown = false;
function placeGuide() {
	if (!guide || !landing || (touched && guide.dataset.gone)) return;
	if (touched) {
		guide.dataset.gone = '1';
		setTimeout(() => guide.remove(), 1200);
	}
	guidePoint.set(squirrel.x - squirrel.facing * 0.3, squirrel.y + 1.1, squirrel.z).project(camera);
	const x = (guidePoint.x * 0.5 + 0.5) * innerWidth;
	const y = (-guidePoint.y * 0.5 + 0.5) * innerHeight;
	guide.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
	// (the squirrel's size on screen, to stand clear of it whatever the zoom)
	guide.style.setProperty('--r', `${((3.4 / viewHeight) * innerHeight).toFixed(1)}px`);
}

// for poking at from the console and from tests
Object.assign(window, { __squirrel: squirrel, __world: world, __friends: friends, __overview: setOverview });

// The content editor (/edit/) says when it has saved, so a forest left open beside it follows.
if (import.meta.env.DEV) new BroadcastChannel('redwoods-content').onmessage = () => location.reload();

// `/?tune` puts the sliders over the real thing: movement and look change as you play.
if (new URLSearchParams(location.search).has('tune')) {
	void import('./params/panel').then(({ createPane, createPanel }) => {
		const box = document.createElement('div');
		box.style.cssText = 'position:fixed;top:8px;right:8px;width:300px;max-height:calc(100vh - 16px);overflow:auto;z-index:5';
		document.body.appendChild(box);
		const pane = createPane(box);
		createPanel(box, motionParams, motion, { pane, onChange: () => {}, expanded: true });
		createPanel(box, paintParams, look, { pane, onChange: () => {}, expanded: false });
		wake();
	});
}
