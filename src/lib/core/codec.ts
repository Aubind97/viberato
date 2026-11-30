import type { Control, Note } from './score';

const VERSION = 1;

type Column<T> = [keyof T & string, 1 | 4];
const NOTE_COLUMNS: Column<Note>[] = [
	['tick', 4],
	['durationTicks', 4],
	['pitch', 1],
	['velocity', 1],
	['part', 1],
	['track', 1]
];
const CONTROL_COLUMNS: Column<Control>[] = [
	['tick', 4],
	['controller', 1],
	['value', 1],
	['track', 1]
];

/** Column-major, first column (tick) delta-encoded on rows sorted by tick: repeats compress well. */
function pack<T>(rows: T[], cols: Column<T>[]): Uint8Array {
	const rowBytes = cols.reduce((s, [, b]) => s + b, 0);
	const buf = new Uint8Array(5 + rows.length * rowBytes);
	const view = new DataView(buf.buffer);
	view.setUint8(0, VERSION);
	view.setUint32(1, rows.length, true);
	let o = 5;
	cols.forEach(([key, bytes], c) => {
		let prev = 0;
		for (const row of rows) {
			let v = Math.round(row[key] as number);
			if (c === 0) [v, prev] = [v - prev, v];
			if (bytes === 4) view.setUint32(o, v, true);
			else view.setUint8(o, v);
			o += bytes;
		}
	});
	return buf;
}

function unpack<T>(buf: Uint8Array, cols: Column<T>[]): T[] {
	const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
	if (view.getUint8(0) !== VERSION) throw new Error(`Unsupported blob version ${view.getUint8(0)}`);
	const count = view.getUint32(1, true);
	const rows = Array.from({ length: count }, () => ({}) as Record<string, number>);
	let o = 5;
	cols.forEach(([key, bytes], c) => {
		let acc = 0;
		for (const row of rows) {
			let v = bytes === 4 ? view.getUint32(o, true) : view.getUint8(o);
			if (c === 0) v = acc += v;
			row[key] = v;
			o += bytes;
		}
	});
	return rows as T[];
}

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream) {
	return new Uint8Array(
		await new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream)).arrayBuffer()
	);
}

const byTickPitch = (a: Note, b: Note) => a.tick - b.tick || a.pitch - b.pitch;
const byTick = (a: Control, b: Control) => a.tick - b.tick;

export const encodeNotes = (notes: Note[]) =>
	pipe(pack([...notes].sort(byTickPitch), NOTE_COLUMNS), new CompressionStream('gzip'));
export const decodeNotes = async (blob: Uint8Array) =>
	unpack<Note>(await pipe(blob, new DecompressionStream('gzip')), NOTE_COLUMNS);
export const encodeControls = (controls: Control[]) =>
	pipe(pack([...controls].sort(byTick), CONTROL_COLUMNS), new CompressionStream('gzip'));
export const decodeControls = async (blob: Uint8Array) =>
	unpack<Control>(await pipe(blob, new DecompressionStream('gzip')), CONTROL_COLUMNS);

export function toBase64(bytes: Uint8Array): string {
	let s = '';
	for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(s);
}

export function fromBase64(b64: string): Uint8Array {
	const s = atob(b64);
	const out = new Uint8Array(s.length);
	for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
	return out;
}
