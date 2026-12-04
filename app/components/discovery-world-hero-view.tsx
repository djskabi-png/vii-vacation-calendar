import { WorldTopicImage } from "./world-topic-image";
import Link from "next/link";
import type { ReactNode } from "react";
import { BreadcrumbTrail, type BreadcrumbTrailItem } from "./breadcrumb-trail";
import type { ManagedWorldLandingType, WorldLandingPresentation } from "../lib/world-landing-defaults";

export type DiscoveryWorldHeroProps = {
  type: ManagedWorldLandingType;
  presentation: WorldLandingPresentation;
  breadcrumbs: BreadcrumbTrailItem[];
  count?: number;
  countValue?: ReactNode;
  countLabel?: string;
  targetId: string;
  className?: string;
  showBreadcrumbs?: boolean;
  children?: ReactNode;
};

export function DiscoveryWorldHeroView({ type, presentation, breadcrumbs, count, countValue, countLabel, targetId, className = "", showBreadcrumbs = true, actionLabel, children }: DiscoveryWorldHeroProps & { actionLabel?: string }) {
  return <section className={`discovery-world-hero ${className}`.trim()} data-world={type}>
    <div className="shell discovery-world-hero__layout">
      <div className="discovery-world-hero__content">
        {showBreadcrumbs ? <BreadcrumbTrail className="discovery-world-hero__breadcrumbs" items={breadcrumbs} /> : null}
        <span className="sr-only">{presentation.eyebrow}</span>
        <h1>{presentation.title}</h1>
        <p>{presentation.description}</p>
        <div className="discovery-world-hero__proof" aria-label="מידע מרכזי">
          {typeof count === "number" || countValue || type === "hourly" && countLabel ? <span><b>{countValue ?? count}</b> {countLabel}</span> : null}
          {presentation.proof.map((item) => <span key={item}>{item}</span>)}
        </div>
        {!children ? <Link className="button primary discovery-world-hero__action" href={`#${targetId}`}>{actionLabel}</Link> : null}
      </div>
      <div className="discovery-world-hero__visual">
        <WorldTopicImage image={presentation.heroImages[0]} />
      </div>
      {children ? <div className="discovery-world-hero__search">{children}</div> : null}
    </div>
  </section>;
}
