import React from "react";
import "./WhatsNext.css";

/**
 * Closing "what's next" box for a tutorial step, with a progress bar.
 *
 * @param {object} props
 * @param {number} props.progress Progress percentage, 0 to 100.
 * @param {string} [props.customText] Text under the progress bar.
 * @param {import("react").ReactNode} [props.children] MDX or other React elements to render.
 */
function WhatsNext({ progress, customText = "Keep going! You’re doing great!", children }) {
  return (
    <div className={"container-whats-next"}>
      <div className={"mdxContent"}>{children}</div>
      <div
        className={"progressBar"}
        role="progressbar"
        aria-valuenow={progress}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={"progressBarFill"} style={{ width: `${progress}%` }} />
      </div>
      <p className={"progressText"}>{customText}</p>
    </div>
  );
}

export default WhatsNext;
