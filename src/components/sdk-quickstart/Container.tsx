import type { ReactNode } from "react";

interface Props {
  readonly children?: ReactNode;
  /** Stacks the children in a column with a gap between them. */
  readonly isGrid?: boolean;
}

function Container({ children, isGrid = false }: Props): ReactNode {
  return (
    <div className={`w-full max-w-6xl mx-auto p-0 ${isGrid ? "flex flex-col gap-y-9" : ""}`}>
      {children}
    </div>
  );
}

export default Container;
