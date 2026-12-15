import type { AudioCue } from "../engine/types";

/**
 * Sound cues, anchored to sentences rather than timestamps.
 *
 * Browsers refuse audio until the reader has interacted with the page, so the
 * first tap, click or keypress unlocks it. Until then cues are silently skipped
 * rather than queued, so a sound never fires late and out of place.
 */

let ctx: AudioContext | null = null;
let unlocked = false;
let muted = false;
let master: GainNode | null = null;
const buffers = new Map<string, Promise<AudioBuffer | null>>();
const played = new Set<string>();
const active = new Set<string>();

try {
  muted = localStorage.getItem("lantern.muted") === "1";
} catch {
  /* private mode */
}

function context(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.9;
  master.connect(ctx.destination);
  return ctx;
}

function unlock() {
  const c = context();
  if (!c) return;
  if (c.state === "suspended") void c.resume();
  unlocked = true;
}

/** Call once on mount. Listens for the first real gesture, then removes itself. */
export function installAudioUnlock(): () => void {
  const events: (keyof DocumentEventMap)[] = ["pointerdown", "keydown", "touchstart"];
  const handler = () => {
    unlock();
    for (const e of events) document.removeEventListener(e, handler, true);
  };
  for (const e of events) document.addEventListener(e, handler, true);
  return () => {
    for (const e of events) document.removeEventListener(e, handler, true);
  };
}

export const audio = {
  isMuted: () => muted,
  isUnlocked: () => unlocked,

  unlock,

  setMuted(value: boolean) {
    muted = value;
    try {
      localStorage.setItem("lantern.muted", value ? "1" : "0");
    } catch {
      /* private mode */
    }
    if (master && ctx) master.gain.setTargetAtTime(value ? 0 : 0.9, ctx.currentTime, 0.01);
  },

  /** Preloads a cue file. Safe to call many times; the file is fetched once. */
  preload(src: string) {
    const c = context();
    if (!c || buffers.has(src)) return buffers.get(src) ?? null;
    const p = fetch(src)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((buf) => (buf ? c.decodeAudioData(buf) : null))
      .catch(() => null);
    buffers.set(src, p);
    return p;
  },

  /** Plays a cue now. Returns false when it could not (muted, locked, missing file). */
  async play(cue: AudioCue, key?: string): Promise<boolean> {
    if (muted || !unlocked) return false;
    const c = context();
    if (!c || !master) return false;
    // A cue already in progress must continue uninterrupted if its sentence
    // re-enters view. Once it ends, a later re-entry may start it again.
    if (key && active.has(key)) return false;
    if (key && cue.once === true && played.has(key)) return false;
    if (key) active.add(key);

    const clips = [
      { src: cue.src, volume: cue.volume },
      ...(cue.then ?? [])
    ];
    try {
      const decoded = await Promise.all(clips.map(async (clip) => ({
        clip,
        buffer: await this.preload(clip.src)
      })));
      if (decoded.some((item) => !item.buffer)) {
        if (key) active.delete(key);
        return false;
      }

      for (let i = 0; i < decoded.length; i++) {
        const { clip, buffer } = decoded[i];
        if (!buffer) continue;
        const source = c.createBufferSource();
        source.buffer = buffer;
        const gain = c.createGain();
        gain.gain.value = Math.max(0, Math.min(1.5, clip.volume ?? 1));
        source.connect(gain).connect(master);
        const ended = new Promise<void>((resolve) => {
          source.onended = () => resolve();
        });
        source.start(c.currentTime + (i === 0 ? (cue.delay ?? 0) : 0));
        await ended;
      }

      if (key) {
        active.delete(key);
        if (cue.once === true) played.add(key);
      }
      return true;
    } catch {
      if (key) active.delete(key);
      return false;
    }
  },

  /** Forget completed one-shot cues, so a rewind or restart can replay them. */
  resetPlayed(prefix?: string) {
    if (!prefix) {
      played.clear();
      return;
    }
    for (const key of [...played]) if (key.startsWith(prefix)) played.delete(key);
  },

  /** Stops everything queued or playing. Used when leaving a page. */
  stopAll() {
    if (ctx && master) {
      // A fresh gain node silences the old graph without waiting for sources to end.
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
      setTimeout(() => {
        if (master && ctx && !muted) master.gain.setTargetAtTime(0.9, ctx.currentTime, 0.05);
      }, 120);
    }
  }
};

/** Splits a paragraph into sentences for precise cue anchoring. */
export function splitSentences(paragraph: string): string[] {
  const parts = paragraph.match(/[^.!?…]+[.!?…]+["'”’)]*\s*|[^.!?…]+$/g);
  return parts ? parts.map((s) => s.trim()).filter(Boolean) : [paragraph];
}
