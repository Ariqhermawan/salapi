/**
 * A cause's photos as an Instagram-like story on one sliding track (web version: Quick donate's popup and Home's hero,
 * owner 16 Dec 2026). `pos` is the track's slot, `far` the furthest photo mounted (each mounts one step before it
 * shows), and `snap` puts the track on a slot without a slide.
 *
 * A looping story (the popup) puts a copy of the last photo before the first and of the first after the last, so it
 * always slides one step forward or back; once on a copy the track snaps to the real photo. A story in a row of causes
 * (the hero) has no copies: a step past its last photo or before its first returns the way out (1 or -1) instead.
 */
export type Story = { pos: number; far: number; snap: boolean };

/** The story at its first photo, its last (coming back from the next cause), or the one it was opened on (`from`). */
export function storyStart(count: number, loop: boolean, last = false, from = 0): Story {
  const at = last ? Math.max(0, count - 1) : Math.min(Math.max(0, Math.trunc(from) || 0), Math.max(0, count - 1));
  return { pos: loop && count > 1 ? at + 1 : at, far: at + 1, snap: false };
}

/** Which photo is in view. */
export function storyAt(story: Story, count: number, loop: boolean): number {
  return loop && count > 1 ? (story.pos + count - 1) % count : story.pos;
}

/** A looping story sitting on a copy, waiting to snap back to the same photo. */
export function storyOnCopy(story: Story, count: number, loop: boolean): boolean {
  return loop && count > 1 && (story.pos === 0 || story.pos > count);
}

/** One step on or back. A looping story does not step while on a copy; a story in a row returns the way out past its ends. */
export function storyMove(story: Story, count: number, loop: boolean, by: 1 | -1): Story | 1 | -1 {
  if (loop) {
    if (count < 2 || storyOnCopy(story, count, loop)) return story;
    const pos = story.pos + by;
    return { pos, far: Math.max(story.far, (pos + count - 1) % count + 1), snap: false };
  }
  const pos = story.pos + by;
  if (pos < 0 || pos >= count) return by;
  return { pos, far: Math.max(story.far, pos + 1), snap: false };
}

/** Off a copy onto the photo it copies, without a slide. */
export function storySnap(story: Story, count: number): Story {
  return { ...story, pos: story.pos === 0 ? count : 1, snap: true };
}

/** The photo in each slot of the track. */
export function storyTrack(count: number, loop: boolean): number[] {
  const photos = Array.from({ length: count }, (_, index) => index);
  return loop && count > 1 ? [count - 1, ...photos, 0] : photos;
}

/** Whether a photo is mounted yet: every one shown and, while the story plays (`ahead`), the next one too and a looping
 *  story's last for a step back from the first. */
export function storyMounted(story: Story, count: number, loop: boolean, index: number, ahead = true): boolean {
  return index <= story.far - (ahead ? 0 : 1) || (ahead && loop && index === count - 1);
}
