// Harness for the lab shell: two fake modules, each cell painted as a flat 2D rectangle.
// Open /lab/_selftest/ in dev. Not listed on the lab index.
import { bool, color, defineParams, folder, int, num, select } from '../params/schema';
import { createLabShell } from './shell';

const tree = defineParams('selftest-tree', 'Tree', {
	height: num(0.6, 0.1, 1),
	count: int(5, 1, 20),
	tint: color('#6a8f6a'),
	round: bool(false),
	...folder('Bark', { kind: select('furrowed', ['furrowed', 'smooth', 'burnt']), depth: num(0.3, 0, 1, { hint: 'How deep' }) })
});
const look = defineParams('selftest-look', 'Look', {
	paper: color('#f3f0ea'),
	...folder('Wash', { wetness: num(0.5, 0, 1) })
});

const app = document.getElementById('app')!;
const shell = createLabShell(app, { title: 'Shell self-test', blurb: 'Two fake modules, 2D canvas.', perVariant: [tree], shared: [look] });
const canvas = document.createElement('canvas');
shell.canvasHost.append(canvas);
const ctx = canvas.getContext('2d')!;

function draw() {
	const dpr = devicePixelRatio;
	canvas.width = innerWidth * dpr;
	canvas.height = innerHeight * dpr;
	ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
	const sh = shell.shared()[look.id];
	ctx.fillStyle = String(sh.paper);
	ctx.fillRect(0, 0, innerWidth, innerHeight);
	const vs = shell.variants();
	shell.cells().forEach((cell, i) => {
		const r = cell.getBoundingClientRect();
		const v = vs[i].values[tree.id];
		ctx.fillStyle = String(v.tint);
		ctx.globalAlpha = 0.4 + 0.6 * Number(sh.wetness);
		const h = r.height * Number(v.height);
		ctx.fillRect(r.left + r.width * 0.3, r.bottom - h, r.width * 0.4, h);
		ctx.globalAlpha = 1;
		ctx.fillStyle = '#333';
		ctx.font = '12px system-ui';
		ctx.fillText(`${v.count} ${v.kind} ${v.round ? 'round' : 'flat'}`, r.left + 8, r.bottom - 8);
	});
}
shell.onChange(draw);
draw();
