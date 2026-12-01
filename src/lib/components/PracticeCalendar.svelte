<script lang="ts">
	import { addDays, weekday } from '#lib/core/stats.ts';
	import { locale, t } from '#lib/i18n.ts';

	let { days, today }: { days: Map<string, number>; today: string } = $props();

	const WEEKS = 53;
	const LEVELS = ['bg-surface-2', 'bg-accent/30', 'bg-accent/55', 'bg-accent/80', 'bg-accent'];
	const level = (seconds: number) => {
		const min = seconds / 60;
		return min <= 0 ? 0 : min < 10 ? 1 : min < 20 ? 2 : min < 40 ? 3 : 4;
	};
	const fmt = (day: string, o: Intl.DateTimeFormatOptions) =>
		new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, { ...o, timeZone: 'UTC' });

	const start = $derived(addDays(today, -((WEEKS - 1) * 7 + weekday(today))));
	const columns = $derived(
		Array.from({ length: WEEKS }, (_, c) =>
			Array.from({ length: 7 }, (_, r) => addDays(start, c * 7 + r)).map((day) => (day > today ? null : day))
		)
	);
	// Label a column only when a month starts in it, so labels never collide.
	const months = $derived(
		columns.map((col) => (Number(col[0]!.slice(8)) <= 7 ? fmt(col[0]!, { month: 'short' }) : ''))
	);
</script>

<div>
	<div
		class="grid grid-flow-col grid-rows-[auto_repeat(7,auto)] gap-[3px] text-xs text-muted"
		style:grid-template-columns="auto repeat({WEEKS}, minmax(0, 1fr))"
	>
		<span></span>
		{#each [0, 1, 2, 3, 4, 5, 6] as r (r)}
			<span class="h-0 self-center pr-1 leading-[0]"
				>{r % 2 ? fmt(addDays(start, r), { weekday: 'short' }) : ''}</span
			>
		{/each}
		{#each columns as col, c (c)}
			<span class="overflow-visible leading-4 whitespace-nowrap">{months[c]}</span>
			{#each col as day, r (r)}
				{#if day}
					{@const s = days.get(day) ?? 0}
					<span
						class="aspect-square rounded-[3px] {LEVELS[level(s)]}"
						title={t('stats.dayTitle', { min: Math.round(s / 60), day: fmt(day, { dateStyle: 'medium' }) })}
					></span>
				{:else}
					<span></span>
				{/if}
			{/each}
		{/each}
	</div>
	<div class="mt-2 flex items-center justify-end gap-1 text-xs text-muted">
		{t('stats.less')}
		{#each LEVELS as l (l)}<span class="size-3 rounded-[3px] {l}"></span>{/each}
		{t('stats.more')}
	</div>
</div>
