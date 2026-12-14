<script lang="ts">
	// Who a piece was made with: the chosen names as chips, and a dropdown of checkboxes to change them.
	import type { DraftPerson } from './model';

	let { people, value = $bindable() }: { people: DraftPerson[]; value: string[] } = $props();

	function toggle(id: string, on: boolean) {
		value = on ? [...value, id] : value.filter((v) => v !== id);
	}
	const nameOf = (id: string) => people.find((person) => person.id === id)?.name ?? id;
</script>

<details class="with">
	<summary>
		{#each value as id (id)}<span class="chip">{nameOf(id)}</span>{:else}<span class="none">—</span>{/each}
	</summary>
	<div class="menu">
		{#each people as person (person.id)}
			<label>
				<input
					type="checkbox"
					checked={value.includes(person.id)}
					onchange={(event) => toggle(person.id, event.currentTarget.checked)}
				/>
				{person.name}
			</label>
		{:else}
			<span class="none">add collaborators below first</span>
		{/each}
	</div>
</details>
