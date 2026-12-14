import type { ComponentProps, ReactNode } from "react";

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"]);
const VIDEO_ID = /^[\w-]{11}$/;

// The embed URL for a YouTube watch, short or embed link; null for anything else.
const youTubeEmbedUrl = (url: string): string | null => {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (!YOUTUBE_HOSTS.has(parsed.hostname)) {
    return null;
  }
  let id: string | null = null;
  if (parsed.hostname === "youtu.be") {
    id = parsed.pathname.slice(1);
  } else if (parsed.pathname === "/watch") {
    id = parsed.searchParams.get("v");
  } else if (parsed.pathname.startsWith("/embed/")) {
    id = parsed.pathname.slice("/embed/".length);
  }
  return id && VIDEO_ID.test(id) ? `https://www.youtube.com/embed/${id}` : null;
};

/**
 * An MP4 gets the <video> element's own props too (muted, playsInline, poster and the rest);
 * a YouTube link ignores them.
 */
type Props = Readonly<
  Omit<ComponentProps<"video">, "src" | "children"> & {
    /** A YouTube watch, short or embed URL, or the path of an MP4 file. */
    src: string;
  }
>;

function VideoPlayer({
  src,
  autoPlay = true,
  loop = true,
  controls = true,
  className = "w-full h-full block",
  ...videoProps
}: Props): ReactNode {
  const embedUrl = youTubeEmbedUrl(src);

  if (embedUrl) {
    return (
      <div className={`relative ${className}`} style={{ paddingTop: "56.25%" }}>
        {/* oxlint-disable-next-line react/iframe-missing-sandbox -- YouTube's player needs
            scripts, its own origin, popups and fullscreen, which would lift the sandbox. */}
        <iframe
          src={embedUrl}
          title="YouTube video"
          className="absolute top-0 left-0 w-full h-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      </div>
    );
  }

  return (
    <video
      {...videoProps}
      controls={controls}
      autoPlay={autoPlay}
      loop={loop}
      className={className}
    >
      <source src={src} type="video/mp4" />
      Your browser does not support the video tag.
    </video>
  );
}

export default VideoPlayer;
