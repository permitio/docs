import type { ReactNode } from "react";

interface Props {
  /** Set by <TimelineWrapper> from the step's position. */
  readonly stepNumber?: number;
  readonly children?: ReactNode;
}

// One step on a <TimelineWrapper> rail. Styles: src/css/components/_timeline.scss.
function TimelineStep({ stepNumber, children }: Props): ReactNode {
  return (
    <div className="pm-timeline__step">
      <div className="pm-timeline__marker">{stepNumber}</div>
      <div className="pm-timeline__body">{children}</div>
    </div>
  );
}

export default TimelineStep;
