import type { ReactNode } from "react";
import cx from "classnames";

interface Props {
  readonly title: string;
  readonly description: string;
  /** The image beside the text. */
  readonly src: string;
  /** The link text under the description; no link without it. */
  readonly callToAction?: string;
  /** Where the call to action goes. */
  readonly redirect: string;
  /** Puts the image on the left. */
  readonly reverse?: boolean;
}

export default function ActionContainer(props: Props): ReactNode {
  const redirectUser = (): void => {
    window.location.href = props.redirect;
  };

  return (
    <div className={cx("w-full", "flex", "my-8", props.reverse ? "flex-row-reverse" : null)}>
      <div className="flex w-1/2 flex-col justify-center">
        <span className={cx("mb-3", "text-lg", "font-semibold", props.reverse ? "ml-6" : "mr-6")}>
          {props.title}
        </span>
        <span className={cx("mb-3", props.reverse ? "ml-6" : "mr-6")}>{props.description}</span>
        {props.callToAction ? (
          <span
            onClick={() => redirectUser()}
            className={cx(
              "font-semibold",
              "text-pm-link",
              "hover:cursor-pointer",
              props.reverse ? "ml-6" : "mr-6",
            )}
          >
            {props.callToAction} →
          </span>
        ) : null}
      </div>
      <div className="w-1/2">
        <img className="w-full" src={props.src} alt="placeholder-image" />
      </div>
    </div>
  );
}
