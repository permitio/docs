// Permit customisation of the DocCard presentation layer.
// Upstream DocCard (index.tsx) still resolves href, title and description; this
// replaces only the card markup: no emoji icon, and the heading and description
// carry the ThemeClassNames docCard classes that src/css/components/_cards.scss
// styles.
import type { ReactNode } from "react";
import { clsx } from "clsx";
import Link from "@docusaurus/Link";
import { ThemeClassNames } from "@docusaurus/theme-common";
import type { Props } from "@theme/DocCard/Layout";

export default function DocCardLayout({ className, href, title, description }: Props): ReactNode {
  return (
    <Link href={href} className={clsx("card", ThemeClassNames.docs.docCard.container, className)}>
      <h2 className={clsx("text--truncate", ThemeClassNames.docs.docCard.title)} title={title}>
        {title}
      </h2>
      {description && (
        <p
          className={clsx("text--truncate", ThemeClassNames.docs.docCard.description)}
          title={description}
        >
          {description}
        </p>
      )}
    </Link>
  );
}
