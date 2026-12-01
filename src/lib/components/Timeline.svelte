<script lang="ts">
	import { PART, type Section } from '#lib/core/score.ts';
	import type { Engine } from '#lib/engine.svelte.ts';
	import { duration as fmt } from '#lib/format.ts';
	import { t as tr } from '#lib/i18n.ts';
	import { readRenderColors, onThemeChange } from '#lib/theme.ts';
	import { onMount } from 'svelte';

	let {
		engine,
		sections = [],
		simple = false
	}: { engine: Engine; sections?: Section[]; simple?: boolean } = $props();

	const bands = $derived.by(() => {
		const map = engine.prepared?.map;
		if (!map) return [];
		return sections.map((s) => ({
			id: s.id,
			name: s.name,
			start: map.toSeconds(s.startTick),
			end: map.toSeconds(s.endTick)
		}));
	});
	const snap = (t: number) => engine.snap(t);

	const MOVE_TOLERANCE = 6;

	let bar: HTMLDivElement;
	let canvas = $state<HTMLCanvasElement>();
	let head: HTMLDivElement;
	let fill = $state<HTMLDivElement>();
	let timeLabel: HTMLSpanElement;
	let dragging: 'tap' | 'seek' | 'range' | 'a' | 'b' | null = null;
	let press: { x: number; from: number } | null = null;

	const d = $derived(engine.prepared?.duration || 1);
	const pct = (t: number) => `${(100 * t) / d}%`;

	function drawMinimap() {
		const p = engine.prepared;
		if (!p || !canvas) return;
		const w = (canvas.width = canvas.clientWidth * devicePixelRatio);
		const h = (canvas.height = canvas.clientHeight * devicePixelRatio);
		const g = canvas.getContext('2d')!;
		const c = readRenderColors();
		const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
		const span = Math.max(12, p.maxPitch - p.minPitch + 1);
		g.clearRect(0, 0, w, h);
		for (const n of p.notes) {
			g.fillStyle = hex(
				n.part === PART.left ? c['note-left'] : n.part === PART.right ? c['note-right'] : c['note-ignore']
			);
			const x = (n.start / d) * w;
			const y = h - ((n.pitch - p.minPitch + 1) / span) * h;
			g.fillRect(x, y, Math.max(1, ((n.end - n.start) / d) * w), Math.max(1.5, h / span));
		}
	}

	onMount(() => {
		const update = (t: number) => {
			head.style.left = pct(Math.max(0, t));
			if (fill) fill.style.width = pct(Math.max(0, t));
			timeLabel.textContent = `${fmt(t)} / ${fmt(d)}`;
		};
		engine.onFrame.add(update);
		const ro = new ResizeObserver(drawMinimap);
		ro.observe(bar);
		const off = onThemeChange(() => requestAnimationFrame(drawMinimap));
		return () => {
			engine.onFrame.delete(update);
			ro.disconnect();
			off();
		};
	});

	$effect(() => {
		void [engine.prepared, canvas];
		drawMinimap();
	});

	const timeAt = (e: PointerEvent) => {
		const b = bar.getBoundingClientRect();
		return Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * d;
	};

	function down(e: PointerEvent, what: 'tap' | 'seek' | 'a' | 'b') {
		e.stopPropagation();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		dragging = what;
		if (what === 'a' || what === 'b') return;
		if (engine.clock.playing) engine.pause();
		press = { x: e.clientX, from: timeAt(e) };
	}

	function up() {
		if (dragging === 'tap' && press) engine.seek(press.from);
		if (dragging === 'range' && engine.loop) engine.seek(engine.loop[0]);
		press = null;
		dragging = null;
	}

	function move(e: PointerEvent) {
		if (!dragging) return;
		const t = timeAt(e);
		const loop = engine.loop;
		if (dragging === 'tap' && press && Math.abs(e.clientX - press.x) > MOVE_TOLERANCE) dragging = 'range';
		if (dragging === 'range' && press) engine.setLoop([snap(press.from), snap(t)]);
		else if (dragging === 'seek') engine.seek(t);
		else if (loop && (dragging === 'a' || dragging === 'b'))
			engine.setLoop(dragging === 'a' ? [snap(t), loop[1]] : [loop[0], snap(t)]);
	}
</script>

<div class="flex items-center gap-3">
	<span bind:this={timeLabel} class="w-24 shrink-0 font-mono text-xs text-muted">0:00</span>
	<div class="relative flex-1">
		{#if bands.length}
			<div class="relative mb-1 h-5">
				{#each bands as s (s.id)}
					<button
						class="absolute top-0 h-5 truncate rounded-md bg-surface-2 px-1.5 text-left text-[11px] font-semibold hover:bg-border"
						style:left={pct(s.start)}
						style:width={pct(s.end - s.start)}
						onclick={() => {
							engine.seek(s.start);
							engine.setLoop([s.start, s.end]);
						}}>{s.name}</button
					>
				{/each}
			</div>
		{/if}
		<div
			bind:this={bar}
			class="relative touch-none overflow-hidden rounded-xl {simple ? 'h-8' : 'h-11 bg-surface-2'}"
			role="slider"
			tabindex="0"
			aria-valuemin={0}
			aria-valuemax={Math.round(d)}
			aria-valuenow={Math.round(engine.ui.time)}
			aria-label={tr('practice.timeline')}
			onpointerdown={(e) => down(e, 'tap')}
			onpointermove={move}
			onpointerup={up}
			onpointercancel={up}
			onkeydown={(e) => {
				if (e.key === 'ArrowRight') engine.seek(engine.clock.time() + 5);
				if (e.key === 'ArrowLeft') engine.seek(engine.clock.time() - 5);
			}}
		>
			{#if simple}
				<div
					class="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 overflow-hidden rounded-full bg-surface-2"
				>
					<div bind:this={fill} class="h-full bg-ink/70"></div>
				</div>
			{:else}
				<canvas bind:this={canvas} class="absolute inset-0 size-full opacity-80"></canvas>
			{/if}
			{#if engine.loop}
				{@const [a, b] = engine.loop}
				<div class="absolute inset-y-0 bg-accent/30" style:left={pct(a)} style:width={pct(b - a)}></div>
			{/if}
			<div
				bind:this={head}
				class="absolute inset-y-0 w-6 -translate-x-1/2 cursor-ew-resize touch-none"
				role="presentation"
				onpointerdown={(e) => down(e, 'seek')}
				onpointermove={move}
				onpointerup={up}
				onpointercancel={up}
			>
				<span class="mx-auto block h-full w-0.5 bg-ink"></span>
			</div>
		</div>
		{#if engine.loop}
			{@const [a, b] = engine.loop}
			{#each [['a', a], ['b', b]] as const as [which, t] (which)}
				<button
					class="absolute bottom-0 w-6 -translate-x-1/2 touch-none {simple ? 'h-8' : 'h-11'}"
					style:left={pct(t)}
					aria-label={tr(which === 'a' ? 'practice.rangeStart' : 'practice.rangeEnd')}
					onpointerdown={(e) => down(e, which)}
					onpointermove={move}
					onpointerup={up}
					onpointercancel={up}
				>
					<span class="mx-auto block h-full w-1.5 rounded-full border border-ink bg-accent"></span>
				</button>
			{/each}
		{/if}
	</div>
</div>
