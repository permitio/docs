import type { ReactNode } from "react";
import useBaseUrl from "@docusaurus/useBaseUrl";
import ART, { type ArtId } from "@site/src/data/art";

interface Props {
  readonly id: ArtId;
  readonly className?: string | undefined;
  /** For an object in the first screen. */
  readonly eager?: boolean;
}

/** One rendered object, sized so that nothing moves while it loads. */
export default function PageArt({ id, className, eager = false }: Props): ReactNode {
  const { file, width, height } = ART[id];
  return (
    <img
      src={useBaseUrl(`/images/art/${file}.webp`)}
      alt=""
      width={width}
      height={height}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className={className}
    />
  );
}
