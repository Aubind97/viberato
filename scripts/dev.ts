import { mkdirSync } from 'node:fs';

const API_PORT = process.env.API_PORT ?? '3000';
mkdirSync('data', { recursive: true });

const io = { stdin: 'inherit', stdout: 'inherit', stderr: 'inherit' } as const;
const procs = [
	Bun.spawn(['bun', '--watch', 'server/index.ts'], {
		...io,
		env: { ...process.env, DATA_DIR: 'data', PORT: API_PORT }
	}),
	Bun.spawn(['bun', 'run', 'dev:standalone'], {
		...io,
		env: { ...process.env, API_PROXY: `http://127.0.0.1:${API_PORT}` }
	})
];

const stop = () => {
	for (const p of procs) p.kill();
	process.exit();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
// Either one dying leaves a half-working setup: stop both.
await Promise.race(procs.map((p) => p.exited));
stop();
