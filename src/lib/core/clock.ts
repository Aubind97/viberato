/**
 * The single song clock. Driven by performance.now() rather than AudioContext.currentTime,
 * which advances in coarse buffer-sized steps on Android; audio is scheduled against it.
 */
export class Clock {
	playing = false;
	speed = 1;
	private anchorSong = 0;
	private anchorNow = 0;

	constructor(private now: () => number = () => performance.now() / 1000) {}

	time(): number {
		return this.playing ? this.anchorSong + (this.now() - this.anchorNow) * this.speed : this.anchorSong;
	}

	play() {
		if (this.playing) return;
		this.anchorNow = this.now();
		this.playing = true;
	}

	pause() {
		this.anchorSong = this.time();
		this.playing = false;
	}

	seek(t: number) {
		this.anchorSong = t;
		this.anchorNow = this.now();
	}

	setSpeed(speed: number) {
		this.seek(this.time());
		this.speed = speed;
	}
}
