import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from "react";
import ErrorBoundary from "@docusaurus/ErrorBoundary";
import { ErrorBoundaryErrorMessageFallback } from "@docusaurus/theme-common";
import {
  MermaidContainerClassName,
  useMermaidRenderResult,
} from "@docusaurus/theme-mermaid/client";

// Replaces the upstream component, which shrinks a diagram to the column until a wide one cannot be
// read. Here a diagram keeps a readable size and scrolls sideways inside its own box, and a button
// opens it at full size. Colours and layout: src/css/components/_mermaid.scss.

type ErrorBoundaryParams = ComponentProps<typeof ErrorBoundaryErrorMessageFallback>;
type RenderResult = NonNullable<ReturnType<typeof useMermaidRenderResult>>;

// Where the reader last scrolled, typed or clicked. Diagrams are drawn after the browser has jumped to
// the address's #heading, and push it down the page; until the reader acts, the jump is repeated.
let lastActedOn: string | undefined;
if (typeof window !== "undefined") {
  const noteAction = () => {
    lastActedOn = window.location.href;
  };
  for (const type of ["wheel", "touchmove", "keydown", "pointerdown"]) {
    window.addEventListener(type, noteAction, { passive: true, capture: true });
  }
}

function returnToHeading(): void {
  const { hash, href } = window.location;
  if (hash && lastActedOn !== href) {
    document.querySelector(`#${CSS.escape(decodeURIComponent(hash.slice(1)))}`)?.scrollIntoView();
  }
}

// The width Mermaid drew the diagram at: the third number of its viewBox.
const naturalWidth = (svg: string): number =>
  Math.ceil(Number(/viewBox="\S+ \S+ (\S+) /.exec(svg)?.[1] ?? 0));

function Diagram({ result }: { readonly result: RenderResult }): ReactNode {
  const drawing = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [enlarged, setEnlarged] = useState(false);
  const width = naturalWidth(result.svg);
  const style = { "--pm-diagram-width": `${width}px` } as CSSProperties;

  // Written by hand, not with dangerouslySetInnerHTML: to redraw (a change of colour mode, which also
  // happens once on every dark page load) Mermaid removes the drawing with this id from the page, and
  // React would not put an identical one back.
  useLayoutEffect(() => {
    if (drawing.current) {
      drawing.current.innerHTML = result.svg;
      result.bindFunctions?.(drawing.current);
    }
  }, [result]);

  useEffect(returnToHeading, []);

  useEffect(() => {
    if (enlarged) {
      dialog.current?.showModal();
    }
  }, [enlarged]);

  return (
    <div className="pm-diagram" style={style}>
      <div
        className="pm-diagram__scroll"
        role="region"
        aria-label="Diagram"
        // Scrolls sideways when the diagram is wide, so the keyboard must reach it.
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
      >
        <div ref={drawing} className={MermaidContainerClassName} />
      </div>
      <button type="button" className="pm-diagram__enlarge" onClick={() => setEnlarged(true)}>
        <i className="ri-fullscreen-line" aria-hidden="true" /> Enlarge
      </button>
      {enlarged && (
        <dialog
          ref={dialog}
          className="pm-diagram__dialog"
          aria-label="Diagram, enlarged"
          onClose={() => setEnlarged(false)}
        >
          <button
            type="button"
            className="pm-diagram__close"
            onClick={() => dialog.current?.close()}
          >
            <i className="ri-close-line" aria-hidden="true" /> Close
          </button>
          <div className="pm-diagram__full">
            <div
              className={MermaidContainerClassName}
              dangerouslySetInnerHTML={{ __html: result.svg }}
            />
          </div>
        </dialog>
      )}
    </div>
  );
}

function Renderer({ value }: { readonly value: string }): ReactNode {
  const result = useMermaidRenderResult({ text: value });
  return result && <Diagram result={result} />;
}

const renderError = (params: ErrorBoundaryParams): ReactNode => (
  <ErrorBoundaryErrorMessageFallback {...params} />
);

export default function Mermaid({ value }: { readonly value: string }): ReactNode {
  return (
    <ErrorBoundary fallback={renderError}>
      <Renderer value={value} />
    </ErrorBoundary>
  );
}
