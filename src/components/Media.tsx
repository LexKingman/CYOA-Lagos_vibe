import { useEffect, useRef, useState } from "react";
import type { AudioCue, MediaImage, MediaVideo } from "../engine/types";
import { audio, splitSentences } from "../lib/audio";
import { StoryImage } from "./StoryImage";

export function PageImage({ image }: { image: MediaImage }) {
  const ratio = image.aspect ?? "3 / 2";
  return (
    <figure className="media media-image" style={{ "--ratio": ratio } as React.CSSProperties}>
      <StoryImage src={image.src} alt={image.alt} />
      {image.caption && <figcaption>{image.caption}</figcaption>}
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
      {video.caption && <figcaption>{video.caption}</figcaption>}
    </figure>
  );
}

/**
 * Renders a paragraph split into sentences so a sound can be cued to a line.
 * `paragraphIndex` and the cue list are the contract with the story JSON.
 */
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
    return (
      <p className={dropCap ? "para drop-cap" : "para"}>{text}</p>
    );
  }

  // Preload this paragraph's cue files as soon as the page renders.
  for (const cue of mine) audio.preload(cue.src);

  return (
    <p className={dropCap ? "para drop-cap" : "para"}>
      {sentences.map((sentence, i) => {
        const cue = mine.find((c) => (c.sentence ?? 0) === i);
        return cue ? (
          <CueSentence key={i} text={sentence} cue={cue} nodeId={nodeId} sentenceIndex={i} />
        ) : (
          <span key={i}>{sentence} </span>
        );
      })}
    </p>
  );
}

function CueSentence({
  text,
  cue,
  nodeId,
  sentenceIndex
}: {
  text: string;
  cue: AudioCue;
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
          if (!entry.isIntersecting || fired.current) continue;
          fired.current = true;
          void audio.play(cue, `${nodeId}:${cue.paragraph}:${sentenceIndex}:${cue.src}`);
        }
      },
      // Fire when the line is properly on screen, not at the first pixel.
      { threshold: 0.85, rootMargin: "0px 0px -10% 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [cue, nodeId, sentenceIndex]);

  return (
    <span ref={ref} className="cue-line" title="Sound cue">
      {text}{" "}
    </span>
  );
}
