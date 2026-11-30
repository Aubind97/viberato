<script lang="ts">
	import { t } from '#lib/i18n.ts';

	let { stats }: { stats: { fps: number; frameMs: number; notes: number; pool: number; heap: number } } =
		$props();
</script>

<div
	class="pointer-events-none fixed top-2 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-black/75 px-3 py-1.5 font-mono text-[11px] text-white"
>
	{stats.fps}
	{t('perf.fps')} · {stats.frameMs}ms {t('perf.frame')} · {stats.notes}
	{t('perf.notes')} · {stats.pool}
	{t('perf.pool')}{#if stats.heap}
		· {stats.heap}MB {t('perf.heap')}{/if}
</div>
