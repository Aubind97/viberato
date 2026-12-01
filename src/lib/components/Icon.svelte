<script lang="ts" module>
	// Stroke icons (24px grid, lucide-style), inlined to avoid an icon dependency.
	const PATHS = {
		library: 'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm12-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
		devices: 'M2 6h20v12H2zM6 6v7M10 6v7M14 6v7M18 6v7M8 13v5M12 13v5M16 13v5',
		settings: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
		plus: 'M5 12h14M12 5v14',
		play: 'M7 4.5v15l12-7.5z',
		pause: 'M7 4h3.5v16H7zM13.5 4H17v16h-3.5z',
		back: 'm15 18-6-6 6-6',
		next: 'm9 18 6-6-6-6',
		restart: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
		sidebar: 'M3 4h18v16H3zM9 4v16',
		eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
		eyeOff:
			'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
		loop: 'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3',
		x: 'M18 6 6 18M6 6l12 12',
		upload: 'M12 15V3M7 8l5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
		download: 'M12 3v12M7 10l5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
		pencil: 'M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4ZM13.5 6.5l4 4',
		trash: 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6',
		undo: 'M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
		redo: 'm15 14 5-5-5-5M20 9H9a5 5 0 0 0 0 10h3',
		select: 'M4 4h4M12 4h4M20 4v4M20 12v4M20 20h-4M12 20H8M4 20v-4M4 12V8',
		hand: 'M18 11V6a2 2 0 0 0-4 0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.4l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15',
		brush:
			'm9.06 11.9 8.07-8.06a2.85 2.85 0 1 1 4.03 4.03l-8.06 8.08M7.07 14.94c-1.66 0-3 1.35-3 3.02 0 1.33-2.5 1.52-2 2.02 1.08 1.1 2.49 2.02 4 2.02 2.2 0 4-1.8 4-4.04a3.01 3.01 0 0 0-3-3.02Z',
		split: 'M12 3v18M8 8l-4 4 4 4M16 8l4 4-4 4',
		eraser: 'M7 21h10M5.5 13.5 13 6l5 5-7.5 7.5a2 2 0 0 1-2.8 0l-2.2-2.2a2 2 0 0 1 0-2.8Z',
		usb: 'M12 2v14M9 5l3-3 3 3M8 10v2l4 3 4-3V9M8 10a1 1 0 1 0 0-2 1 1 0 0 0 0 2ZM16 9h0M12 16a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
		check: 'M20 6 9 17l-5-5',
		scale: 'M3 20h5v-5h5v-5h5V5h3',
		arpeggio: 'M3 17l4-7 4 5 4-9 4 7 2-3',
		sort: 'M3 6h12M3 12h8M3 18h4M18 5v14M15 16l3 3 3-3',
		falling: 'M5 3v8M10 6v8M15 3v5M20 8v6M2 20h20',
		sheet: 'M2 7h20M2 12h20M2 17h20M16 5v10M16 15a2.5 2 0 1 1-5 0 2.5 2 0 0 1 5 0',
		mixed: 'M2 7h20M2 12h20M2 17h20M6 3v18M9 12h8',
		exercise: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
		user: 'M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z',
		stats: 'M3 3v18h18M8 17v-5M13 17V8M18 17v-9',
		search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM21 21l-4.3-4.3',
		volume: 'M11 5 6 9H2v6h4l5 4V5ZM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14',
		metronome: 'M12 11 17 3M6 21 9 3h6l3 18H6ZM7.5 15h9',
		touch:
			'M9 11V5a2 2 0 0 1 4 0v6M13 10a2 2 0 0 1 4 0v1M17 11a2 2 0 0 1 4 0v3a7 7 0 0 1-7 7h-1a7 7 0 0 1-5.6-2.8L4 15.5a2 2 0 0 1 3.2-2.4L9 15'
	} as const;
	export type IconName = keyof typeof PATHS;
</script>

<script lang="ts">
	let { name, size = 20, class: klass = '' }: { name: IconName; size?: number; class?: string } = $props();
</script>

<svg
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill={name === 'play' || name === 'pause' ? 'currentColor' : 'none'}
	stroke="currentColor"
	stroke-width="1.8"
	stroke-linecap="round"
	stroke-linejoin="round"
	class={klass}
	aria-hidden="true"><path d={PATHS[name]} /></svg
>
