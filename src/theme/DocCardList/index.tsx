// Permit customisation of DocCardList: Tailwind grid with a `cols` prop (2 or 3)
// and an `articleClassName` override for each card wrapper.
// docs/sdk/nodejs/quickstart-nodejs.mdx imports this file by relative path, so
// keep it at this location.
import type { ReactNode } from "react";
import { clsx } from "clsx";
import {
  useCurrentSidebarSiblings,
  filterDocCardListItems,
} from "@docusaurus/plugin-content-docs/client";
import type { PropSidebarItem } from "@docusaurus/plugin-content-docs";
import DocCard from "@theme/DocCard";
import type { Props as ThemeProps } from "@theme/DocCardList";

interface Props extends ThemeProps {
  /** Replaces the default `col col--6 margin-bottom--lg` of each card's wrapper. */
  readonly articleClassName?: string;
  /** Grid columns from the md breakpoint up: 2 or 3. */
  readonly cols?: 2 | 3;
}

function DocCardListForCurrentSidebarCategory(props: Props): ReactNode {
  const items = useCurrentSidebarSiblings();
  return <DocCardList {...props} items={items} />;
}

function DocCardListItem({
  item,
  articleClassName,
}: {
  readonly item: PropSidebarItem;
  readonly articleClassName: string | undefined;
}): ReactNode {
  return (
    <article
      className={clsx(articleClassName || "col col--6 margin-bottom--lg", "w-full max-w-full")}
    >
      <DocCard item={item} />
    </article>
  );
}

export default function DocCardList(props: Props): ReactNode {
  const { items, className, articleClassName, cols = 2 } = props;
  if (!items) {
    return <DocCardListForCurrentSidebarCategory {...props} />;
  }
  const filteredItems = filterDocCardListItems(items);
  return (
    <section
      className={clsx(
        "row",
        className,
        "flex flex-col md:grid gap-6",
        cols === 2 && "md:grid-cols-2",
        cols === 3 && "md:grid-cols-3",
      )}
    >
      {filteredItems.map((item, index) => (
        <DocCardListItem key={index} item={item} articleClassName={articleClassName} />
      ))}
    </section>
  );
}
