import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig, lazyPlugins } from 'vite-plus';

export default defineConfig(({ command, isPreview }) => ({
	fmt: {
		useTabs: true,
		singleQuote: true,
		trailingComma: 'none',
		printWidth: 110,
		svelte: true,
		sortTailwindcss: { stylesheet: './src/app.css' },
		ignorePatterns: ['build/**', '.svelte-kit/**', 'bun.lock']
	},
	lint: {
		ignorePatterns: ['build/**', '.svelte-kit/**'],
		jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
		rules: { 'vite-plus/prefer-vite-plus-imports': 'error' },
		options: { typeAware: true, typeCheck: true }
	},
	// Set by `bun run dev` (scripts/dev.ts); without it the app runs API-less, like on GitHub Pages.
	server: process.env.API_PROXY ? { proxy: { '/api': process.env.API_PROXY } } : {},
	plugins: lazyPlugins(() => [
		tailwindcss(),
		sveltekit({
			adapter: adapter({ fallback: '404.html' }),
			// GitHub Pages serves under /viberato; the self-hosted image builds with BASE_PATH=''.
			paths: {
				base:
					(process.env.BASE_PATH as '' | `/${string}` | undefined) ??
					(command === 'build' || isPreview ? '/viberato' : '')
			}
		}),
		// WebMIDI and the sample cache need a secure context on the tablet over LAN.
		command === 'serve' && !process.env.VITEST && basicSsl()
	]),
	test: { include: ['src/**/*.test.ts'], environment: 'node' }
}));
