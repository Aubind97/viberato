<script lang="ts">
	import { resolve } from '$app/paths';
	import Icon from '#lib/components/Icon.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import Range from '#lib/components/Range.svelte';
	import Segmented from '#lib/components/Segmented.svelte';
	import Toggle from '#lib/components/Toggle.svelte';
	import type { MergePlan } from '#lib/core/library.ts';
	import { t } from '#lib/i18n.ts';
	import { applyMerge, exportLibrary, previewImport, replaceLibrary } from '#lib/library-io.svelte.ts';
	import {
		modeOptions,
		viewOptions,
		sensitivityOptions,
		themeOptions,
		timelineOptions,
		wrongNotesOptions
	} from '#lib/options.ts';
	import { wipeLocalData } from '#lib/db.ts';
	import { log, reportError, watch } from '#lib/log.ts';
	import { prefs } from '#lib/prefs.svelte.ts';
	import { sync } from '#lib/sync.svelte.ts';
	import { account, signIn, signOut } from '#lib/account.svelte.ts';
	import { toast } from '#lib/toasts.svelte.ts';

	let importInput: HTMLInputElement;
	let replaceInput: HTMLInputElement;
	let preview = $state<{ plan: MergePlan; settings?: Record<string, unknown> } | null>(null);
	let replaceText = $state<string | null>(null);
	let wiping = $state(false);
	let name = $state('');
	let password = $state('');
	let authError = $state<string | null>(null);

	async function submitAuth(kind: 'login' | 'signup') {
		authError = await signIn(kind, name, password);
		if (!authError) password = '';
	}
	let confirmWipe = $state(false);

	async function wipe() {
		wiping = true;
		log('warn', 'Deleting local data');
		try {
			await watch('Deleting local data', wipeLocalData());
		} catch (e) {
			reportError('Deleting local data', e);
			wiping = false;
		}
	}

	async function readFile(input: HTMLInputElement) {
		const file = input.files?.[0];
		input.value = '';
		return file ? file.text() : null;
	}

	async function onImport() {
		const text = await readFile(importInput);
		if (!text) return;
		try {
			preview = await previewImport(text);
		} catch (e) {
			toast(t('settings.importFailed', { error: (e as Error).message }), 'danger', 6000);
		}
	}

	async function confirmImport() {
		if (!preview) return;
		await applyMerge(preview.plan, preview.settings);
		preview = null;
		toast(t('settings.importDone'), 'success');
	}

	async function confirmReplace() {
		if (!replaceText) return;
		try {
			await replaceLibrary(replaceText);
			toast(t('settings.importDone'), 'success');
		} catch (e) {
			toast(t('settings.importFailed', { error: (e as Error).message }), 'danger', 6000);
		}
		replaceText = null;
	}
</script>

<svelte:head><title>{t('settings.title')} · {t('app.name')}</title></svelte:head>

<main class="mx-auto w-full max-w-3xl px-6 py-8">
	<h1 class="text-4xl">{t('settings.title')}</h1>

	<p class="mt-8 mb-2 label">{t('settings.appearance')}</p>
	<div class="card p-4">
		<Segmented title label={t('settings.theme')} options={themeOptions} bind:value={prefs.theme} />
	</div>

	<p class="mt-8 mb-2 label">{t('settings.renderer')}</p>
	<div class="flex flex-col gap-4 card p-4">
		<Segmented title label={t('settings.view')} options={viewOptions} bind:value={prefs.view} />
		<Toggle label={t('settings.autoHide')} bind:checked={prefs.autoHide} />
		<Segmented
			title
			label={t('settings.timelineStyle')}
			options={timelineOptions}
			bind:value={prefs.timeline}
		/>
		<Range
			label={t('practice.zoom')}
			bind:value={prefs.secondsPerScreen}
			min={1.5}
			max={8}
			step={0.5}
			format={(v) => `${v}s`}
		/>
		<Toggle label={t('settings.beatLines')} bind:checked={prefs.showBeats} />
		<Toggle label={t('settings.pedalLane')} bind:checked={prefs.showPedal} />
		<Toggle label={t('settings.noteNames')} bind:checked={prefs.showNoteNames} />
		<Toggle label={t('settings.timeSpacing')} bind:checked={prefs.timeSpacing} />
	</div>

	<p class="mt-8 mb-2 label">{t('settings.practice')}</p>
	<div class="flex flex-col gap-4 card p-4">
		<Segmented title label={t('practice.mode')} options={modeOptions} bind:value={prefs.mode} />
		<Segmented
			title
			label={t('sensitivity.title')}
			options={sensitivityOptions}
			bind:value={prefs.sensitivity}
		/>
		<Segmented
			title
			label={t('wrongNotes.title')}
			options={wrongNotesOptions}
			bind:value={prefs.wrongNotes}
		/>
		<Range label={t('practice.speed')} bind:value={prefs.speed} min={0.1} max={1.5} step={0.05} />
		<Range label={t('practice.autoVolume')} bind:value={prefs.autoVolume} />
		<Toggle label={t('practice.metronome')} bind:checked={prefs.metronome} />
		<Toggle label={t('practice.countIn')} bind:checked={prefs.countIn} />
		<Range label={t('practice.metronomeVolume')} bind:value={prefs.metronomeVolume} />
		<Toggle label={t('practice.repeat')} bind:checked={prefs.repeatRange} />
	</div>

	{#if sync.enabled}
		<p id="account" class="mt-8 mb-2 label">{t('account.title')}</p>
		<div class="card p-4">
			{#if account.name}
				<div class="flex flex-wrap items-center gap-3">
					<span class="flex-1 font-semibold">{t('account.signedIn', { name: account.name })}</span>
					<a class="pill-accent" href={resolve('/stats')}
						><Icon name="stats" size={16} />{t('account.stats')}</a
					>
					<button class="pill-ghost" onclick={signOut}>{t('account.logout')}</button>
				</div>
			{:else}
				<form
					class="flex flex-col gap-3"
					onsubmit={(e) => {
						e.preventDefault();
						void submitAuth('login');
					}}
				>
					<p class="text-sm text-muted">{t('account.hint')}</p>
					<input
						class="h-11 rounded-xl border border-border bg-surface px-3"
						placeholder={t('account.name')}
						aria-label={t('account.name')}
						autocomplete="username"
						bind:value={name}
					/>
					<input
						class="h-11 rounded-xl border border-border bg-surface px-3"
						type="password"
						placeholder={t('account.password')}
						aria-label={t('account.password')}
						autocomplete="current-password"
						minlength="8"
						bind:value={password}
					/>
					{#if authError}<p class="text-sm text-danger" role="alert">{authError}</p>{/if}
					<div class="flex gap-2">
						<button class="pill-accent" type="submit">{t('account.login')}</button>
						<button class="pill-outline" type="button" onclick={() => submitAuth('signup')}
							>{t('account.signup')}</button
						>
					</div>
				</form>
			{/if}
		</div>
	{/if}

	<p class="mt-8 mb-2 label">{t('settings.data')}</p>
	{#if sync.enabled}
		<div class="mb-2 flex items-center gap-3 card p-4">
			<span class="size-2.5 rounded-full {sync.failing ? 'bg-danger' : 'bg-success'}"></span>
			<span class="font-semibold">{t('sync.title')}</span>
			<span class="text-sm text-muted">
				{sync.failing
					? t('sync.offline')
					: sync.lastSync
						? t('sync.synced', { time: new Date(sync.lastSync).toLocaleTimeString() })
						: t('sync.waiting')}
			</span>
		</div>
	{/if}
	<div class="flex flex-wrap gap-2 card p-4">
		<button
			class="pill-accent"
			onclick={async () => (await exportLibrary(), toast(t('settings.exported'), 'success'))}
		>
			<Icon name="download" size={16} />{t('settings.exportLibrary')}
		</button>
		<button class="pill-outline" onclick={() => importInput.click()}>
			<Icon name="upload" size={16} />{t('settings.importLibrary')}
		</button>
		<button class="pill text-danger hover:bg-danger/10" onclick={() => replaceInput.click()}
			>{t('settings.replaceLibrary')}</button
		>
		<a class="pill-ghost" href={resolve('/logs')}>{t('settings.viewLogs')}</a>
		<button class="pill text-danger hover:bg-danger/10" onclick={() => (confirmWipe = true)}
			><Icon name="trash" size={16} />{t('settings.wipe')}</button
		>
		<input bind:this={importInput} type="file" accept=".json,application/json" hidden onchange={onImport} />
		<input
			bind:this={replaceInput}
			type="file"
			accept=".json,application/json"
			hidden
			onchange={async () => (replaceText = await readFile(replaceInput))}
		/>
	</div>
</main>

<Modal bind:open={() => preview !== null, (v) => !v && (preview = null)} title={t('settings.importLibrary')}>
	{#if preview}
		<p class="text-muted">
			{t('settings.importPreview', {
				added: preview.plan.added.length,
				updated: preview.plan.updated.length,
				skipped: preview.plan.skipped.length
			})}
		</p>
	{/if}
	{#snippet actions()}
		<button class="pill-ghost" onclick={() => (preview = null)}>{t('common.cancel')}</button>
		<button class="pill-accent" onclick={confirmImport}>{t('settings.importApply')}</button>
	{/snippet}
</Modal>

<Modal
	bind:open={() => replaceText !== null, (v) => !v && (replaceText = null)}
	title={t('settings.replaceLibrary')}
>
	<p class="text-muted">{t('settings.replaceConfirm')}</p>
	{#snippet actions()}
		<button class="pill-ghost" onclick={() => (replaceText = null)}>{t('common.cancel')}</button>
		<button class="pill bg-danger text-white" onclick={confirmReplace}>{t('common.confirm')}</button>
	{/snippet}
</Modal>

<Modal bind:open={confirmWipe} title={t('settings.wipe')}>
	<p class="text-muted">{t('settings.wipeConfirm')}</p>
	{#snippet actions()}
		<button class="pill-ghost" onclick={() => (confirmWipe = false)}>{t('common.cancel')}</button>
		<button class="pill bg-danger text-white" onclick={wipe} disabled={wiping}
			>{t('settings.wipeApply')}</button
		>
	{/snippet}
</Modal>
