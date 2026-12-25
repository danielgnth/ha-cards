/** Something to say. */
export interface Announcement {
  readonly url: string;
  /** In percent of what the display is set to. */
  readonly volume: number;
}

/** A moment of nothing, as a WAV file. */
const SILENCE =
  "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==";

/**
 * Plays announcements one after the other, on the speaker of the display.
 *
 * Browsers only allow sound after somebody touched the page, and some WebViews only for
 * an element that was started by a touch. So there is a single one, started by the first.
 */
export class Speaker {
  private readonly audio = new Audio();
  private readonly waiting: Announcement[] = [];
  private isPlaying = false;

  constructor() {
    const next = (): void => {
      this.isPlaying = false;
      this.playNext();
    };
    this.audio.addEventListener("ended", next);
    this.audio.addEventListener("error", next);
    window.addEventListener("click", () => this.unlock(), { once: true, capture: true });
  }

  play(announcement: Announcement): void {
    this.waiting.push(announcement);
    if (!this.isPlaying) this.playNext();
  }

  private unlock(): void {
    if (!this.isPlaying) this.play({ url: SILENCE, volume: 0 });
  }

  private playNext(): void {
    const next = this.waiting.shift();
    if (!next) return;
    this.isPlaying = true;
    this.audio.src = next.url;
    this.audio.volume = next.volume / 100;
    this.audio.play().catch(() => {
      // Nobody touched the page yet. It is shown anyway.
      if (this.audio.error) return;
      this.isPlaying = false;
      this.playNext();
    });
  }
}
