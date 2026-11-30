<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import KeyboardStrip from '#lib/components/KeyboardStrip.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import Toggle from '#lib/components/Toggle.svelte';
	import { inputs } from '#lib/core/input.ts';
	import { t } from '#lib/i18n.ts';
	import { enableMidi, midi, profile, saveProfile } from '#lib/inputs/midi.svelte.ts';
	import { noteName } from '#lib/instruments/piano.ts';
	import { localPrefs } from '#lib/prefs.svelte.ts';

	const known = $derived([
		...new Set([...midi.inputs, ...Object.keys(midi.profiles).filter((n) => n !== 'touch')])
	]);

	let calibrating = $state<string | null>(null);
	let picks = $state<number[]>([]);
	let lastPressed = $state<number | null>(null);

	$effect(() => {
		if (!calibrating) return;
		picks = [];
		return inputs.on((e) => {
			if (e.type !== 'on' || e.source !== calibrating) return;
			lastPressed = e.pitch;
			if (picks.length < 2) picks.push(e.pitch);
		});
	});

	const range = $derived<[number, number] | null>(
		picks.length === 2 ? [Math.min(...picks), Math.max(...picks)] : null
	);
	const label = (r: [number, number]) => ({ n: r[1] - r[0] + 1, lo: noteName(r[0]), hi: noteName(r[1]) });

	async function saveCalibration() {
		if (!calibrating || !range) return;
		await saveProfile({ ...profile(calibrating), range });
		calibrating = null;
	}
</script>

<svelte:head><title>{t('devices.title')} · {t('app.name')}</title></svelte:head>

<main class="mx-auto w-full max-w-3xl px-6 py-8">
	<h1 class="text-4xl">{t('devices.title')}</h1>

	{#if midi.status !== 'ready'}
		<div class="mt-6 flex items-center gap-4 card p-4">
			<Icon name="usb" class="text-muted" />
			<p class="flex-1 text-sm">
				{midi.status === 'unsupported'
					? t('devices.unsupported')
					: midi.status === 'denied'
						? t('devices.denied')
						: ''}
			</p>
			{#if midi.status !== 'unsupported'}
				<button class="pill-accent" onclick={enableMidi}>{t('devices.enable')}</button>
			{/if}
		</div>
	{/if}

	<p class="mt-8 mb-2 label">{t('devices.inputs')}</p>
	<ul class="flex flex-col gap-2">
		{#each known as name (name)}
			{@const connected = midi.inputs.includes(name)}
			{@const p = profile(name)}
			<li class="flex flex-col gap-4 card p-4 {connected ? '' : 'opacity-60'}">
				<div class="flex items-center gap-3">
					<span class="size-2.5 rounded-full {connected ? 'bg-success' : 'bg-muted/50'}"></span>
					<span class="flex-1 font-semibold">{name}</span>
					<span class="text-xs text-muted">{connected ? t('devices.connected') : t('devices.unplugged')}</span
					>
				</div>
				<KeyboardStrip range={p.range} />
				<div class="flex items-center justify-between gap-3">
					<span class="text-sm text-muted">
						{p.range ? t('devices.calibrated', label(p.range)) : t('devices.uncalibrated')}
					</span>
					<button class="pill-outline h-9" disabled={!connected} onclick={() => (calibrating = name)}>
						{p.range ? t('devices.recalibrate') : t('devices.calibrate')}
					</button>
				</div>
				<Toggle
					label={t('devices.playMyNotes')}
					hint={t('devices.playMyNotesHint')}
					bind:checked={() => p.playMyNotes, (v) => saveProfile({ ...p, playMyNotes: v })}
				/>
			</li>
		{:else}
			<li class="flex items-center gap-4 card border-dashed p-4">
				<Icon name="usb" class="text-muted" />
				<span>
					<span class="block font-semibold">{t('devices.none')}</span>
					<span class="block text-sm text-muted">{t('devices.noneHint')}</span>
				</span>
			</li>
		{/each}
		<li class="flex flex-col gap-3 card p-4">
			<div class="flex items-center gap-3">
				<Icon name="touch" />
				<span class="flex-1">
					<span class="block font-semibold">{t('devices.touch')}</span>
					<span class="block text-sm text-muted">{t('devices.touchHint')}</span>
				</span>
			</div>
			<Toggle
				label={t('devices.playMyNotes')}
				bind:checked={
					() => profile('touch').playMyNotes, (v) => saveProfile({ ...profile('touch'), playMyNotes: v })
				}
			/>
		</li>
	</ul>

	<p class="mt-8 mb-2 label">{t('devices.outputs')}</p>
	<div class="flex flex-col gap-1 card p-2" role="radiogroup" aria-label={t('devices.useOutput')}>
		{#each [null, ...midi.outputs] as name (name ?? '')}
			<label class="flex h-11 items-center gap-3 rounded-xl px-3 hover:bg-surface-2">
				<input
					type="radio"
					class="size-4 accent-ink"
					name="out"
					value={name}
					bind:group={localPrefs.midiOut}
				/>
				<span class="flex-1 text-sm">{name ?? t('devices.noOutput')}</span>
			</label>
		{/each}
	</div>
	<p class="mt-2 text-xs text-muted">{t('devices.useOutput')}</p>
</main>

<Modal
	bind:open={() => calibrating !== null, (v) => !v && (calibrating = null)}
	title={calibrating ? `${t('devices.calibrate')} · ${calibrating}` : ''}
>
	<p class="mb-4 text-lg font-semibold">
		{range
			? t('devices.calibrated', label(range))
			: picks.length === 0
				? t('devices.pressLowest')
				: t('devices.pressHighest')}
	</p>
	<KeyboardStrip {range} pressed={lastPressed} />
	{#snippet actions()}
		<button class="pill-ghost" onclick={() => (calibrating = null)}>{t('common.cancel')}</button>
		{#if range}<button class="pill-ghost" onclick={() => (picks = [])}>{t('devices.recalibrate')}</button
			>{/if}
		<button class="pill-accent" disabled={!range} onclick={saveCalibration}>{t('devices.save')}</button>
	{/snippet}
</Modal>
