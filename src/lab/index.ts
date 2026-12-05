// The lab index page: a plain list of labs. Add a lab by adding one line to LABS.
import { site } from '../util/url';
import './lab.css';

interface LabEntry {
	path: string;
	title: string;
	blurb: string;
}

const LABS: LabEntry[] = [
	{ path: '/lab/redwood/', title: 'Redwood', blurb: 'Redwood: trunk, bark, crown' },
	{ path: '/lab/squirrel/', title: 'Squirrel', blurb: 'Squirrel: body, head, tail' },
	{ path: '/lab/motion/', title: 'Movement', blurb: 'Movement: scurry, climb, leap on a bare tree, with loops and slow motion' }
];

const app = document.getElementById('app')!;
const h1 = document.createElement('h1');
h1.textContent = 'Labs';
const intro = document.createElement('p');
intro.textContent = 'Studies for the forest, side by side.';
const list = document.createElement('ul');
for (const lab of LABS) {
	const li = document.createElement('li');
	const a = document.createElement('a');
	a.href = site(lab.path);
	const strong = document.createElement('strong');
	strong.textContent = lab.title;
	a.append(strong, lab.blurb);
	li.append(a);
	list.append(li);
}
app.append(h1, intro, list);

window.__ready = true;
