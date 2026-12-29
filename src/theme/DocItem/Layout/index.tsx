/**
 * Copyright (c) Facebook, Inc. and its affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */
import type { ReactNode } from "react";
import { clsx } from "clsx";
import { useWindowSize } from "@docusaurus/theme-common";
import { useDoc } from "@docusaurus/plugin-content-docs/client";
import DocItemPaginator from "@theme/DocItem/Paginator";
import DocVersionBanner from "@theme/DocVersionBanner";
import DocVersionBadge from "@theme/DocVersionBadge";
import DocItemFooter from "@theme/DocItem/Footer";
import DocItemTOCMobile from "@theme/DocItem/TOC/Mobile";
import DocItemTOCDesktop from "@theme/DocItem/TOC/Desktop";
import DocItemContent from "@theme/DocItem/Content";
import DocBreadcrumbs from "@theme/DocBreadcrumbs";
import ContentVisibility from "@theme/ContentVisibility";
import type { Props } from "@theme/DocItem/Layout";
import PageArt from "@site/src/components/art/PageArt";
import { PAGE_ART } from "@site/src/data/art";

// Permit customisation: layout classes are global `pm-doc-item__*` names
// styled in src/css/components/_doc-item.scss (no CSS module).

/**
 * Decide if the toc should be rendered, on mobile or desktop viewports
 */
function useDocTOC(): { hidden: boolean | undefined; mobile: ReactNode; desktop: ReactNode } {
  const { frontMatter, toc } = useDoc();
  const windowSize = useWindowSize();
  const hidden = frontMatter.hide_table_of_contents;
  const canRender = !hidden && toc.length > 0;
  const mobile = canRender ? <DocItemTOCMobile /> : undefined;
  const desktop =
    canRender && (windowSize === "desktop" || windowSize === "ssr") ? (
      <DocItemTOCDesktop />
    ) : undefined;
  return {
    hidden,
    mobile,
    desktop,
  };
}

export default function DocItemLayout({ children }: Props): ReactNode {
  const docTOC = useDocTOC();
  const { metadata, frontMatter } = useDoc();
  const windowSize = useWindowSize();
  // Permit customisation: a rendered object beside the title of a section's first page.
  const art = PAGE_ART[metadata.permalink.replace(/\/$/, "")];
  // Permit customisation: page-level layout front matter.
  // - full_width: widen the content container on desktop (and SSR)
  // - full_width_container: remove column padding and max-width entirely
  // - hide_breadcrumbs: skip the breadcrumbs bar
  const isDesktopOrSSR = windowSize === "desktop" || windowSize === "ssr";
  const isFullWidthDesktop =
    isDesktopOrSSR && "full_width" in frontMatter && Boolean(frontMatter.full_width);
  const isFullWidthContainer =
    "full_width_container" in frontMatter && Boolean(frontMatter.full_width_container);
  const hideBreadcrumbs =
    "hide_breadcrumbs" in frontMatter && Boolean(frontMatter.hide_breadcrumbs);
  return (
    <div className="row">
      <div className={clsx("col", "pm-doc-item__col", isFullWidthContainer && "p-0!")}>
        <ContentVisibility metadata={metadata} />
        <DocVersionBanner />
        <div
          className={clsx({
            "pm-doc-item__container--bleed": isFullWidthContainer,
            "pm-doc-item__container--wide": isFullWidthDesktop,
            "pm-doc-item__container": !isFullWidthDesktop,
          })}
        >
          <article>
            {!hideBreadcrumbs && <DocBreadcrumbs />}
            <DocVersionBadge />
            {docTOC.mobile}
            <div className={clsx("pm-doc-item__body", art && "pm-doc-item__body--art")}>
              {art && <PageArt id={art} className="pm-doc-item__art" eager />}
              <DocItemContent>{children}</DocItemContent>
            </div>
            <DocItemFooter />
          </article>
          <DocItemPaginator />
        </div>
      </div>
      {docTOC.desktop && <div className="col col--3 pm-doc-item__toc-col">{docTOC.desktop}</div>}
    </div>
  );
}
