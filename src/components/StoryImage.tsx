import { useState } from "react";

/**
 * An image with a clean loading state and a plain failure note, so a missing
 * file shows as missing instead of an empty coloured box.
 */
export function StoryImage({
  src,
  alt,
  className
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  if (state === "failed") {
    return (
      <div className="image-failed" role="img" aria-label={alt}>
        <span>Image unavailable</span>
        <small>{src}</small>
      </div>
    );
  }
  return (
    <>
      {state === "loading" && <div className="image-loading" aria-hidden="true" />}
      <img
        src={src}
        alt={alt}
        className={className}
        loading="lazy"
        decoding="async"
        onLoad={() => setState("ready")}
        onError={() => setState("failed")}
      />
    </>
  );
}
