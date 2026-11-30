import type { Score } from './core/score';

export const SAMPLE_FILE = 'samples/maple_leaf_rag.mid';

/** Fixed id so the sample seeded on two devices merges into one piece. */
export const asSample = (score: Score): Score => ({
	...score,
	id: 'sample-maple-leaf-rag',
	// Oldest possible: a freshly seeded device never overwrites the shared (possibly edited) sample.
	updatedAt: 0,
	title: 'Maple Leaf Rag',
	composer: 'Scott Joplin'
});
