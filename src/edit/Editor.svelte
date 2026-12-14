<script lang="ts">
	import { KINDS, SIZE_SCALE, validateForest, type Size } from '../content/forest';
	import { site } from '../util/url';
	import { addPerson, countWith, load, moveItem, nudgeItem, save, serialise, thumb, trees } from './model';
	import WithPicker from './WithPicker.svelte';
	import './editor.css';

	const SIZES = Object.keys(SIZE_SCALE) as Size[];

	let draft = $state(load());
	let saved = $state(serialise(load()));
	const text = $derived(serialise(draft));
	const dirty = $derived(text !== saved);
	const errors = $derived.by(() => {
		const result = validateForest(JSON.parse(text));
		return result.ok ? [] : result.errors;
	});
	let status = $state('');
	let newPerson = $state('');

	// -- dragging rows: armed by the handle, so the inputs in a row still select text as usual
	let armed = $state<string | null>(null);
	let dragging = $state<{ tree: string; index: number } | null>(null);
	let over = $state<{ tree: string; index: number } | null>(null);

	function dragOverRow(event: DragEvent, tree: string, index: number) {
		if (!dragging) return;
		event.preventDefault();
		const row = event.currentTarget as HTMLElement;
		const below = event.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2;
		over = { tree, index: index + (below ? 1 : 0) };
	}
	function dragOverEmpty(event: DragEvent, tree: string) {
		if (!dragging) return;
		event.preventDefault();
		over = { tree, index: 0 };
	}
	function drop(event: DragEvent) {
		event.preventDefault();
		if (dragging && over) moveItem(draft, dragging.tree, dragging.index, over.tree, over.index);
		endDrag();
	}
	function endDrag() {
		dragging = null;
		over = null;
		armed = null;
	}

	async function onSave() {
		if (errors.length > 0) return;
		status = 'saving…';
		try {
			const at = text;
			await save(at);
			saved = at;
			status = 'saved to content/forest.json';
		} catch (err) {
			status = String(err);
		}
	}
	function onRevert() {
		if (!confirm('Throw away the changes since the last save?')) return;
		draft = load(saved);
		status = '';
	}
	function onAddPerson(event: SubmitEvent) {
		event.preventDefault();
		if (addPerson(draft, newPerson)) newPerson = '';
	}
	function removePerson(id: string) {
		draft.people = draft.people.filter((person) => person.id !== id);
	}

	function onKey(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key === 's') {
			event.preventDefault();
			onSave();
		}
	}
</script>

<svelte:window onkeydown={onKey} onbeforeunload={(event) => dirty && event.preventDefault()} />

<header class="bar">
	<a class="back" href={site('/')}>← forest</a>
	<h1>What hangs where</h1>
	<p class="hint">
		Each table is a tree; its rows hang from the ground up, first row lowest. Drag rows by ⠿ (or use ↑ ↓), across
		trees too. Ids are page addresses and stay as they are.
	</p>
	<div class="actions">
		<span class="status" class:warn={errors.length > 0}>
			{errors.length > 0 ? `${errors.length} problem${errors.length > 1 ? 's' : ''}` : dirty ? 'unsaved changes' : status}
		</span>
		<button onclick={onRevert} disabled={!dirty}>Revert</button>
		<button class="primary" onclick={onSave} disabled={!dirty || errors.length > 0}>Save</button>
	</div>
</header>

{#if errors.length > 0}
	<ul class="errors">
		{#each errors as error (error)}<li>{error}</li>{/each}
	</ul>
{/if}

<main>
	{#each draft.groves as grove (grove.id)}
		<section class="grove">
			<div class="grove-head">
				<input class="grove-title" bind:value={grove.title} aria-label="grove title" />
				<input class="grove-blurb" bind:value={grove.blurb} placeholder="blurb" aria-label="grove blurb" />
				<code class="id">{grove.id}</code>
			</div>

			{#each grove.trees as tree (tree.id)}
				<div class="tree">
					<div class="tree-head">
						<input class="tree-title" bind:value={tree.title} aria-label="tree title" />
						<input
							class="tree-orig"
							bind:value={tree.originalTitle}
							placeholder="original title"
							aria-label="original title"
							title="The name at its source, if the title was shortened. Not shown on the site."
						/>
						<input class="tree-blurb" bind:value={tree.blurb} placeholder="blurb" aria-label="tree blurb" />
						<a class="id" href={site(`/#${tree.items[0]?.id ?? ''}`)} target="forest">{tree.id}</a>
					</div>
					<table>
						<thead>
							<tr>
								<th class="c-move"></th>
								<th class="c-thumb"></th>
								<th class="c-title">title</th>
								<th class="c-kind">kind</th>
								<th class="c-size">size</th>
								<th class="c-date">date</th>
								<th class="c-with">with</th>
								<th class="c-blurb">blurb</th>
								<th class="c-id">id</th>
							</tr>
						</thead>
						<tbody>
							{#each tree.items as item, i (item.id)}
								{@const pic = thumb(item)}
								<tr
									draggable={armed === item.id}
									class:dragging={dragging?.tree === tree.id && dragging.index === i}
									class:drop-before={over?.tree === tree.id && over.index === i}
									class:drop-after={over?.tree === tree.id && over.index === i + 1 && i === tree.items.length - 1}
									ondragstart={(event) => {
										dragging = { tree: tree.id, index: i };
										event.dataTransfer?.setData('text/plain', item.id);
									}}
									ondragover={(event) => dragOverRow(event, tree.id, i)}
									ondrop={drop}
									ondragend={endDrag}
								>
									<td class="c-move">
										<span
											class="grip"
											role="presentation"
											onpointerdown={() => (armed = item.id)}
											onpointerup={() => (armed = null)}>⠿</span
										>
										<span class="nudge">
											<button aria-label="move up" onclick={() => nudgeItem(draft, tree.id, i, -1)}>↑</button>
											<button aria-label="move down" onclick={() => nudgeItem(draft, tree.id, i, 1)}>↓</button>
										</span>
									</td>
									<td class="c-thumb">
										{#if pic}<img src={site(pic)} alt="" loading="lazy" />{/if}
									</td>
									<td class="c-title"><input bind:value={item.title} aria-label="title" /></td>
									<td class="c-kind">
										<select bind:value={item.kind} aria-label="kind">
											{#each KINDS as kind (kind)}<option>{kind}</option>{/each}
										</select>
									</td>
									<td class="c-size">
										<select bind:value={item.size} aria-label="size" class:off={item.size === 'md'}>
											{#each SIZES as size (size)}<option>{size}</option>{/each}
										</select>
									</td>
									<td class="c-date"><input bind:value={item.date} placeholder="YYYY-MM" aria-label="date" /></td>
									<td class="c-with"><WithPicker people={draft.people} bind:value={item.with} /></td>
									<td class="c-blurb"><textarea bind:value={item.blurb} rows="2" aria-label="blurb"></textarea></td>
									<td class="c-id">
										<a href={site(`/#${item.id}`)} target="forest" title="open in the forest">{item.id}</a>
									</td>
								</tr>
							{:else}
								<tr
									class="empty"
									class:drop-before={over?.tree === tree.id}
									ondragover={(event) => dragOverEmpty(event, tree.id)}
									ondrop={drop}
								>
									<td colspan="9">nothing hangs here: drop a row in</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/each}
		</section>
	{/each}

	<section class="grove people">
		<div class="grove-head"><h2>Collaborators</h2></div>
		<p class="hint">Everyone tagged on at least one piece waits in the forest as a squirrel.</p>
		<table>
			<thead>
				<tr><th>name</th><th>link</th><th>pieces</th><th>id</th><th></th></tr>
			</thead>
			<tbody>
				{#each draft.people as person (person.id)}
					{@const n = countWith(draft, person.id)}
					<tr>
						<td><input bind:value={person.name} aria-label="name" /></td>
						<td><input bind:value={person.url} placeholder="https://…" aria-label="link" /></td>
						<td class="num">{n}</td>
						<td class="c-id"><code>{person.id}</code></td>
						<td>
							<button
								disabled={n > 0}
								title={n > 0 ? 'untag them from their pieces first' : 'remove'}
								onclick={() => removePerson(person.id)}>remove</button
							>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<form class="add" onsubmit={onAddPerson}>
			<input bind:value={newPerson} placeholder="name" aria-label="new collaborator's name" />
			<button disabled={!newPerson.trim()}>Add collaborator</button>
		</form>
	</section>
	<p class="foot">{trees(draft).length} trees · {trees(draft).reduce((n, t) => n + t.items.length, 0)} pieces</p>
</main>
