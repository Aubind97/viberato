<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Badge from '#lib/components/Badge.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Segmented from '#lib/components/Segmented.svelte';
	import PieceForm from '#lib/components/PieceForm.svelte';
	import Timeline from '#lib/components/Timeline.svelte';
	import { History } from '#lib/core/edit.ts';
	import type { Score } from '#lib/core/score.ts';
	import { saveScore } from '#lib/db.ts';
	import { editorGestures, type Tool } from '#lib/editor-gestures.ts';
	import { Engine } from '#lib/engine.svelte.ts';
	import { t } from '#lib/i18n.ts';
	import { importQueue } from '#lib/import.svelte.ts';
	import { inControl } from '#lib/keys.ts';
	import { log, reportError, watch } from '#lib/log.ts';
	import { brushOptions, toolOptions } from '#lib/options.ts';
	import { toast } from '#lib/toasts.svelte.ts';
	import { onMount } from 'svelte';

	const engine = new Engine();
	engine.listenOnly = true;
	let host: HTMLDivElement;
	let total = importQueue.items.length;
	let index = $state(0);
	let score = $state<Score | null>(null);
	let saving = $state(false);
	let tool = $state<Tool>('pan');
	let history: History | null = null;
	const tools = [toolOptions[0], ...brushOptions];

	const preview = () => score && engine.load($state.snapshot(score) as Score);

	function show() {
		const next = importQueue.items[0];
		if (!next) return void goto(resolve('/'));
		engine.pause();
		score = next;
		history = new History(score, (v) => $state.snapshot(v) as typeof v);
		preview();
		engine.seek(0);
	}

	onMount(() => {
		if (!importQueue.items.length) return void goto(resolve('/'));
		let gestures: ReturnType<typeof editorGestures> | null = null;
		void engine.mount(host).then(() => {
			show();
			gestures = editorGestures(host, {
				engine,
				doc: () => score!,
				selection: new Set(),
				tool: () => tool,
				snap: () => 'off',
				checkpoint: () => history?.checkpoint(),
				changed: preview,
				selectionChanged: () => {},
				paintOnly: true
			});
			const g = gestures;
			engine.decorate = (f) => {
				f.split = tool === 'split' ? g.state.split : null;
			};
		});
		return () => {
			gestures?.destroy();
			engine.destroy();
		};
	});

	async function save() {
		if (!score) return;
		saving = true;
		const s = $state.snapshot(score) as Score;
		try {
			await watch('Saving an import', saveScore(s, false));
		} catch (e) {
			return reportError('Saving an import', e);
		} finally {
			saving = false;
		}
		log('info', `Imported "${s.title}" (${s.notes.length} notes)`);
		toast(t('library.imported', { title: s.title }), 'success');
		importQueue.next();
		if (importQueue.items.length) {
			index++;
			show();
		} else void goto(resolve('/') + `?piece=${s.id}`);
	}

	function undo() {
		if (history?.undo()) preview();
	}

	function skip() {
		importQueue.next();
		index++;
		show();
	}

	function cancel() {
		importQueue.clear();
		void goto(resolve('/'));
	}
</script>

<svelte:head><title>{t('import.title')} · {t('app.name')}</title></svelte:head>
<svelte:window
	onkeydown={(e) => {
		if (!inControl(e) && (e.ctrlKey || e.metaKey) && e.key === 'z') undo();
	}}
/>

<div class="fixed inset-0 flex overflow-hidden bg-bg">
	<div class="relative min-w-0 flex-1">
		<div bind:this={host} class="absolute inset-0 touch-none"></div>
		<div
			class="absolute top-4 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-border bg-surface/90 p-1 shadow-sm backdrop-blur"
		>
			<div class="w-80"><Segmented label={t('editor.paint')} options={tools} bind:value={tool} /></div>
			<button class="icon-btn" onclick={undo} aria-label={t('editor.undo')}
				><Icon name="undo" size={18} /></button
			>
		</div>
		<div
			class="absolute top-4 left-4 flex items-center gap-2 rounded-full border border-border bg-surface/90 p-1 pr-4 shadow-sm backdrop-blur"
		>
			<button class="icon-btn" onclick={cancel} aria-label={t('common.cancel')}><Icon name="x" /></button>
			<span class="font-semibold">{t('import.preview')}</span>
		</div>
		<div
			class="absolute inset-x-4 mx-auto flex max-w-3xl items-center gap-3 rounded-2xl border border-border bg-surface/95 p-3 shadow-lg backdrop-blur"
			style:bottom="calc({engine.ui.keyboardHeight}px + 1rem)"
		>
			<button
				class="flex size-10 shrink-0 items-center justify-center rounded-full border border-ink bg-accent text-accent-ink"
				onclick={() => engine.toggle()}
				aria-label={engine.ui.playing ? t('practice.pause') : t('practice.play')}
			>
				<Icon name={engine.ui.playing ? 'pause' : 'play'} size={18} />
			</button>
			<div class="flex-1"><Timeline {engine} /></div>
		</div>
	</div>

	<aside class="flex w-[26rem] shrink-0 flex-col border-l border-border bg-sidebar">
		{#if score}
			<div class="flex items-center gap-3 p-6 pb-4">
				<Badge title={score.title} size={48} />
				<div class="min-w-0 flex-1">
					<p class="label">
						{t('import.title')}{total > 1 ? ` · ${t('import.counter', { i: index + 1, n: total })}` : ''}
					</p>
					<h2 class="truncate text-xl">{score.title}</h2>
				</div>
			</div>
			<div class="flex-1 overflow-y-auto px-6 pb-6">
				<PieceForm {score} onchange={preview} />
			</div>
			<div class="flex gap-2 border-t border-border p-4">
				{#if importQueue.items.length > 1}
					<button class="pill-ghost" onclick={skip}>{t('import.skip')}</button>
				{:else}
					<button class="pill-ghost" onclick={cancel}>{t('common.cancel')}</button>
				{/if}
				<button class="pill-accent flex-1" onclick={save} disabled={saving}>
					<Icon name="check" size={16} />{importQueue.items.length > 1
						? t('import.saveNext')
						: t('import.save')}
				</button>
			</div>
		{/if}
	</aside>
</div>
