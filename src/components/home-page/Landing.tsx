import type { ReactNode } from "react";
import { clsx } from "clsx";
import Link from "@docusaurus/Link";
import PageArt from "@site/src/components/art/PageArt";
import type { ArtId } from "@site/src/data/art";
import { trackLandingClick } from "./track";
import styles from "./landing.module.scss";

// Shared building blocks for the docs home (docs/home.mdx) and the
// walkthroughs landing (docs/overview/walkthroughs-intro.mdx). Both pages use
// `full_width_container`, so LandingPage supplies its own gutter and measure.
//
// Headings are plain JSX (not markdown `##`), so they stay out of the TOC.
// Avoid <header> elements here: the bleed layout hides `header` to drop the
// generated doc title.

/** A hero button. External hrefs open in a new tab and get an external mark. */
export interface HeroAction {
  readonly label: string;
  readonly href: string;
  readonly primary?: boolean;
}

/** A link card: a rendered object (or its position, when numbered), a title, a line. */
export interface CardItem {
  readonly title: string;
  /** The SDK call, as each page names it. */
  readonly method?: string;
  readonly description: string;
  readonly href: string;
  /** The object that also stands at the head of the page the card opens. */
  readonly art?: ArtId;
}

/** An SDK or tool tile. */
export interface SdkItem {
  readonly name: string;
  readonly registry: string;
  readonly pkg: string;
  readonly href: string;
}

/** A plain task link. */
export interface TaskItem {
  readonly label: string;
  readonly href: string;
}

/** A help channel: a Remixicon class, a linked title, one line on when to use it. */
export interface HelpItem {
  readonly icon: string;
  readonly label: string;
  readonly description: string;
  readonly href: string;
}

/** The analytics category of a landing page's clicks (trackLandingClick). */
interface Tracked {
  readonly category: string;
}

const isExternal = (href: string): boolean => /^https?:\/\//.test(href);

function ExternalMark({ href }: { readonly href: string }): ReactNode {
  return isExternal(href) ? (
    <>
      <i className={clsx("ri-arrow-right-up-line", styles.externalMark)} aria-hidden="true" />
      <span className={styles.srOnly}> (opens in a new tab)</span>
    </>
  ) : null;
}

export function LandingPage({ children }: { readonly children?: ReactNode }): ReactNode {
  return <div className={styles.page}>{children}</div>;
}

/**
 * The night band at the top of a landing page: title, lead, primary/secondary actions, and an
 * optional aside. The page rises out of it on a curved edge.
 */
interface LandingHeroProps extends Tracked {
  readonly title: string;
  readonly lead: string;
  readonly actions?: readonly HeroAction[];
  readonly aside?: ReactNode;
}

export function LandingHero({
  title,
  lead,
  actions = [],
  aside,
  category,
}: LandingHeroProps): ReactNode {
  return (
    <div className={clsx("pm-tone-night", styles.hero)}>
      <div className={clsx(styles.heroInner, aside && styles.heroWithAside)}>
        <div className={styles.heroText}>
          <h1 className={styles.heroTitle}>{title}</h1>
          <p className={styles.heroLead}>{lead}</p>
          {actions.length > 0 && (
            <div className={styles.heroActions}>
              {actions.map(({ label, href, primary }) => (
                <Link
                  key={label}
                  to={href}
                  className={primary ? styles.buttonPrimary : styles.buttonSecondary}
                  onClick={() => trackLandingClick(category, label)}
                >
                  {label}
                  {isExternal(href) ? (
                    <ExternalMark href={href} />
                  ) : (
                    <i className="ri-arrow-right-line" aria-hidden="true" />
                  )}
                </Link>
              ))}
            </div>
          )}
        </div>
        {aside && <div className={styles.heroAside}>{aside}</div>}
      </div>
      <svg
        className={styles.heroCut}
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
      >
        <path className={styles.heroCutFill} d="M0 99 C38 99 62 1 100 1 V101 H0 Z" />
        <path className={styles.heroCutEdge} d="M0 99 C38 99 62 1 100 1" />
      </svg>
    </div>
  );
}

/** A titled section with an optional one-line intro and a trailing link. */
interface LandingSectionProps extends Tracked {
  /** The section's anchor; the heading's id is `<id>-title`. */
  readonly id: string;
  readonly title: string;
  readonly intro?: string;
  readonly link?: TaskItem;
  readonly children?: ReactNode;
}

export function LandingSection({
  id,
  title,
  intro,
  link,
  category,
  children,
}: LandingSectionProps): ReactNode {
  const headingId = `${id}-title`;
  return (
    <section id={id} className={styles.section} aria-labelledby={headingId}>
      <div className={styles.sectionHead}>
        <div>
          <h2 id={headingId} className={styles.sectionTitle}>
            {title}
          </h2>
          {intro && <p className={styles.sectionIntro}>{intro}</p>}
        </div>
        {link && (
          <Link
            to={link.href}
            className={styles.sectionLink}
            onClick={() => trackLandingClick(category, link.label)}
          >
            {link.label}
            <i className="ri-arrow-right-line" aria-hidden="true" />
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

/**
 * Link cards. `numbered` renders an ordered list and shows the position: use it
 * only when the order is a real sequence. Otherwise a card carries its own
 * rendered object, or nothing.
 */
interface CardGridProps extends Tracked {
  readonly items: readonly CardItem[];
  readonly numbered?: boolean;
  readonly columns?: number;
}

export function CardGrid({
  items,
  numbered = false,
  columns = 4,
  category,
}: CardGridProps): ReactNode {
  const List = numbered ? "ol" : "ul";
  return (
    <List className={styles.cards} data-columns={columns}>
      {items.map(({ title, description, href, art }, index) => (
        <li key={href} className={styles.cardItem}>
          <Link
            to={href}
            className={styles.card}
            onClick={() => trackLandingClick(category, title)}
          >
            {art && <PageArt id={art} className={styles.cardArt} />}
            <span className={styles.cardHead}>
              {numbered && (
                <span className={styles.cardMarker} aria-hidden="true">
                  {String(index + 1).padStart(2, "0")}
                </span>
              )}
              <span className={styles.cardTitle}>{title}</span>
            </span>
            <span className={styles.cardDescription}>{description}</span>
            <i className={clsx("ri-arrow-right-line", styles.cardArrow)} aria-hidden="true" />
          </Link>
        </li>
      ))}
    </List>
  );
}

/** Rows with hairlines: the call on the left, what it answers on the right. */
export function CallLedger({
  items,
  category,
}: Tracked & { readonly items: readonly CardItem[] }): ReactNode {
  return (
    <ul className={styles.ledger}>
      {items.map(({ title, method, description, href }) => (
        <li key={href} className={styles.ledgerItem}>
          <Link
            to={href}
            className={styles.ledgerRow}
            onClick={() => trackLandingClick(category, title)}
          >
            <span className={styles.ledgerTerm}>
              <span className={styles.cardTitle}>{title}</span>
              {method && <code className={styles.ledgerMethod}>{method}</code>}
            </span>
            <span className={styles.ledgerBody}>{description}</span>
            <i className={clsx("ri-arrow-right-line", styles.ledgerArrow)} aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** SDK and tooling tiles: name, registry, and package identifier. */
export function SdkTiles({
  items,
  category,
}: Tracked & { readonly items: readonly SdkItem[] }): ReactNode {
  return (
    <ul className={styles.sdks}>
      {items.map(({ name, registry, pkg, href }) => (
        <li key={name} className={styles.sdkItem}>
          <Link to={href} className={styles.sdk} onClick={() => trackLandingClick(category, name)}>
            <span className={styles.sdkName}>{name}</span>
            <span className={styles.sdkRegistry}>{registry}</span>
            <code className={styles.sdkPackage}>{pkg}</code>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Plain task links in a ruled list. */
export function TaskLinks({
  items,
  category,
}: Tracked & { readonly items: readonly TaskItem[] }): ReactNode {
  return (
    <ul className={styles.tasks}>
      {items.map(({ label, href }) => (
        <li key={href} className={styles.taskItem}>
          <Link
            to={href}
            className={styles.task}
            onClick={() => trackLandingClick(category, label)}
          >
            <span>{label}</span>
            <i className="ri-arrow-right-line" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Help channels: icon, linked title, one line on when to use it. */
export function HelpLinks({
  items,
  category,
}: Tracked & { readonly items: readonly HelpItem[] }): ReactNode {
  return (
    <ul className={styles.help}>
      {items.map(({ icon, label, description, href }) => (
        <li key={label} className={styles.helpItem}>
          <i className={clsx(icon, styles.helpIcon)} aria-hidden="true" />
          <span>
            <Link
              to={href}
              className={styles.helpLink}
              onClick={() => trackLandingClick(category, label)}
            >
              {label}
              <ExternalMark href={href} />
            </Link>
            <span className={styles.helpDescription}>{description}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The call the home page lead promises: one permission check with the Node.js
 * SDK, as written in docs/sdk/nodejs/quickstart-nodejs.mdx. Static markup (no
 * Prism) so it costs nothing at load.
 */
export function CheckSnippet({ category }: Tracked): ReactNode {
  return (
    <div className={styles.snippet}>
      {/* The PDP next to your service, on the edge of the call that asks it. Check watches. */}
      <div className={styles.snippetScene} aria-hidden="true">
        <PageArt id="checkWatching" className={styles.sceneCheck} eager />
        <span className={styles.scenePdp}>
          <PageArt id="pdp" eager />
          <PageArt id="pdpLight" className={styles.sceneLamp} eager />
        </span>
      </div>
      <div className={styles.snippetPanel}>
        <div className={styles.snippetHead}>
          <span className={styles.snippetLabel}>Node.js</span>
          <span className={styles.snippetFile}>permit.check()</span>
        </div>
        <pre
          className={styles.snippetCode}
          tabIndex={0}
          aria-label="Permission check with the Node.js SDK"
        >
          {/* oxlint-disable react/jsx-curly-brace-presence -- The braces keep the quotes and
            the // of the snippet as text: bare, JSX would read // as a comment. */}
          <code>
            <span className={styles.tkComment}>{"// Ask the PDP next to your service"}</span>
            {"\n"}
            <span className={styles.tkKeyword}>const</span> permitted ={" "}
            <span className={styles.tkKeyword}>await</span> permit.
            <span className={styles.tkFunction}>check</span>({"\n"}
            {"  "}
            <span className={styles.tkString}>{'"john@permit.io"'}</span>,{" "}
            <span className={styles.tkComment}>{"// user"}</span>
            {"\n"}
            {"  "}
            <span className={styles.tkString}>{'"read"'}</span>,{"           "}
            <span className={styles.tkComment}>{"// action"}</span>
            {"\n"}
            {"  "}
            <span className={styles.tkString}>{'"document"'}</span>
            {"        "}
            <span className={styles.tkComment}>{"// resource"}</span>
            {"\n"});
          </code>
          {/* oxlint-enable react/jsx-curly-brace-presence */}
        </pre>
        <p className={styles.snippetFoot}>
          Every SDK exposes the same check.{" "}
          <Link
            to="/how-to/enforce-permissions/check"
            onClick={() => trackLandingClick(category, "snippet_check_docs")}
          >
            How checks work
          </Link>
        </p>
      </div>
    </div>
  );
}
