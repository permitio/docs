import { Children, cloneElement, isValidElement, type ReactNode } from "react";

interface Props {
  readonly children?: ReactNode;
}

// Vertical step rail for long how-to guides. Styles: src/css/components/_timeline.scss.
function TimelineWrapper({ children }: Props): ReactNode {
  // Pass each <TimelineStep> its position, starting at 1.
  const steps = Children.toArray(children).map((child, index) =>
    isValidElement<{ stepNumber?: number }>(child)
      ? cloneElement(child, { stepNumber: index + 1 })
      : child,
  );

  return <div className="pm-timeline">{steps}</div>;
}

export default TimelineWrapper;
