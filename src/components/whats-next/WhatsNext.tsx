import type { ReactNode } from "react";
import "./WhatsNext.css";

interface Props {
  /** Progress percentage, 0 to 100. */
  readonly progress: number;
  /** Text under the progress bar. */
  readonly customText?: string;
  /** MDX or other React elements to render. */
  readonly children?: ReactNode;
}

/** Closing "what's next" box for a tutorial step, with a progress bar. */
function WhatsNext({
  progress,
  customText = "Keep going! You’re doing great!",
  children,
}: Props): ReactNode {
  return (
    <div className="container-whats-next">
      <div className="mdxContent">{children}</div>
      <div
        className="progressBar"
        role="progressbar"
        aria-valuenow={progress}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className="progressBarFill" style={{ width: `${progress}%` }} />
      </div>
      <p className="progressText">{customText}</p>
    </div>
  );
}

export default WhatsNext;
