import type { ReactNode } from "react";
import Link from "@docusaurus/Link";

interface Props {
  /** The element's preview image. */
  readonly src: string;
  readonly title: string;
  readonly description: string;
  /** The element's docs page. */
  readonly redirect: string;
  /** Shows a RECOMMENDED badge next to the title. */
  readonly recommended?: boolean;
}

// A preview image, title and one-line description for one Permit Element,
// rendered as a single link (it navigated from a click handler on a div, which
// keyboard and screen reader users could not reach). Same props as before.
export default function ElementTile(props: Props): ReactNode {
  return (
    <Link to={props.redirect} className="pm-element-tile flex flex-col w-96 max-w-full my-4 mx-1">
      <img src={props.src} alt={`${props.title} element preview`} className="w-full rounded-sm" />
      <span className="flex mt-6 text-base">
        <span className="pm-element-tile__title mr-4 font-semibold text-pm-link">
          {props.title}
        </span>
        {props.recommended ? (
          <span className="flex items-center justify-center bg-pm-primary px-2 text-xs text-pm-on-primary font-bold rounded-sm">
            RECOMMENDED
          </span>
        ) : null}
      </span>
      <span className="my-2 text-sm text-pm-text">{props.description}</span>
    </Link>
  );
}
