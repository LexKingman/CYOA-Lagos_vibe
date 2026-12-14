import { useEffect, useRef, useState } from "react";
import type { AudioCue, MediaImage, MediaVideo } from "../engine/types";
import { audio, splitSentences } from "../lib/audio";
import { StoryImage } from "./StoryImage";
import { renderInlineText } from "../lib/inlineText";

export function PageImage({ image }: { image: MediaImage }) {
  const ratio = image.aspect ?? "3 / 2";
  return (
    <figure className="media media-image" style={{ "--ratio": ratio } as React.CSSProperties}>
      <StoryImage src={image.src} alt={image.alt} />
      {image.caption && <figcaption>{renderInlineText(image.caption)}</figcaption>}
    </figure>
  );
}

export function PageVideo({ video }: { video: MediaVideo }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const ratio = video.aspect ?? "16 / 9";

  return (
    <figure className="media media-video" style={{ "--ratio": ratio } as React.CSSProperties}>
      <div className="video-frame">
        <video
          ref={ref}
          src={video.src}
          poster={video.poster}
          muted
          loop={video.loop !== false}
          playsInline
          preload="none"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
        {!playing && (
          <button
            type="button"
            className="video-play"
            onClick={() => {
              void ref.current?.play();
            }}
          >
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
              <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
            </svg>
            Play clip
          </button>
        )}
      </div>
      {video.caption && <figcaption>{renderInlineText(video.caption)}</figcaption>}
    </figure>
  );
}

/** Renders paragraph sentences while preserving the manuscript's inline emphasis. */
export function CueParagraph({
  text,
  paragraphIndex,
  cues,
  dropCap,
  nodeId
}: {
  text: string;
  paragraphIndex: number;
  cues: AudioCue[];
  dropCap: boolean;
  nodeId: string;
}) {
  const mine = cues.filter((c) => c.paragraph === paragraphIndex);
  const sentences = mine.length ? splitSentences(text) : null;

  if (!sentences) {
    return <p className={dropCap ? "para drop-cap" : "para"}>{renderInlineText(text)}</p>;
  }

  for (const cue of mine) {
    audio.preload(cue.src);
    for (const clip of cue.then ?? []) audio.preload(clip.src);
  }

  return (
    <p className={dropCap ? "para drop-cap" : "para"}>
      {sentences.map((sentence, i) => {
        const sentenceCues = mine.filter((c) => (c.sentence ?? 0) === i);
        return sentenceCues.length ? (
          <CueSentence key={i} text={sentence} cues={sentenceCues} nodeId={nodeId} sentenceIndex={i} />
        ) : (
          <span key={i}>{renderInlineText(sentence)} </span>
        );
      })}
    </p>
  );
}

function CueSentence({
  text,
  cues,
  nodeId,
  sentenceIndex
}: {
  text: string;
  cues: AudioCue[];
  nodeId: string;
  sentenceIndex: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const fired = useRef(false);

  useEffect(() => {
    fired.current = false;
    const el = ref.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) {
            fired.current = false;
            continue;
          }
          if (fired.current) continue;
          fired.current = true;
          // Re-entry asks audio to play; the audio layer ignores it if the
          // previous playback is still running, and replays after it has ended.
          for (const cue of cues) {
            void audio.play(cue, `${nodeId}:${cue.paragraph}:${sentenceIndex}:${cue.src}`);
          }
        }
      },
      { threshold: 0.85, rootMargin: "0px 0px -10% 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [cues, nodeId, sentenceIndex]);

  return (
    <span ref={ref} className="cue-line" title="Sound cue">
      {renderInlineText(text)}{" "}
    </span>
  );
}
