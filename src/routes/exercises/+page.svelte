<script lang="ts">
	import { resolve } from '$app/paths';
	import Badge from '#lib/components/Badge.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Level from '#lib/components/Level.svelte';
	import { CATEGORIES, EXERCISES } from '#lib/core/exercises.ts';
	import { t } from '#lib/i18n.ts';
	import { CATEGORY_ICONS } from '#lib/options.ts';

	const groups = CATEGORIES.map((c) => ({ category: c, items: EXERCISES.filter((e) => e.category === c) }));
</script>

<svelte:head><title>{t('exercises.title')} · {t('app.name')}</title></svelte:head>

<main class="mx-auto w-full max-w-3xl px-6 py-8">
	<h1 class="text-4xl">{t('exercises.title')}</h1>
	<p class="mt-1 text-muted">{t('exercises.hint')}</p>

	{#each groups as g (g.category)}
		<p class="mt-8 mb-2 label">{t(`exercises.categories.${g.category}`)}</p>
		<ul class="grid gap-2 sm:grid-cols-2">
			{#each g.items as e (e.id)}
				<li>
					<a
						href={resolve('/practice/[id]', { id: e.id })}
						class="flex items-center gap-3 card p-3 transition-colors hover:bg-surface-2"
					>
						<Badge title={e.category} icon={CATEGORY_ICONS[e.category]} size={36} vt="badge-{e.id}" />
						<span class="min-w-0 flex-1">
							<span class="block truncate font-semibold">{e.title}</span>
							<span class="mt-1 flex items-center gap-2 text-sm text-muted">
								<Level level={e.level} max={3} label={t('exercises.level', { n: e.level })} />
								{t(`parts.${e.hands}`)}
							</span>
						</span>
						<span class="flex size-9 items-center justify-center rounded-full bg-accent text-accent-ink">
							<Icon name="play" size={16} />
						</span>
					</a>
				</li>
			{/each}
		</ul>
	{/each}
</main>
