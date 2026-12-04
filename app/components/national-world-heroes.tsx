import type { ReactNode } from "react";
import { BreadcrumbTrail, type BreadcrumbTrailItem } from "./breadcrumb-trail";
import { WorldTopicImage } from "./world-topic-image";
import type { EventHeroPresentation } from "../lib/event-hero-defaults";

type HeroImage = { src: string; alt: string };

export function EventsLandingHero({ breadcrumbs, presentation, count, proofLabel, children }: {
  breadcrumbs: BreadcrumbTrailItem[];
  presentation: EventHeroPresentation;
  count?: number;
  proofLabel: string;
  children: ReactNode;
}) {
  return <section className="events-hero">
    <div className="shell events-hero__layout">
      <div className="events-hero__content">
        <BreadcrumbTrail className="events-hero__breadcrumbs" items={breadcrumbs} />
        <span className="sr-only">{presentation.eyebrow}</span>
        <h1>{presentation.title}</h1>
        <p>{presentation.description}</p>
        <div className="events-hero__proof" aria-label={proofLabel} tabIndex={0}>
          {presentation.proof.map((item, index) => <span key={item}>{index === 0 ? <b>{count}</b> : null}{item}</span>)}
        </div>
      </div>
      <div className="events-hero__visual">
        <WorldTopicImage image={presentation.heroImages[0]} />
      </div>
      <div className="events-hero__search">{children}</div>
    </div>
  </section>;
}

export function SpaLandingHero({ breadcrumbs, heading, count, image, translate = text => text, children }: {
  breadcrumbs: BreadcrumbTrailItem[];
  heading: ReactNode;
  count?: ReactNode;
  image?: HeroImage;
  translate?: (text: string) => string;
  children: ReactNode;
}) {
  return <section className="spa-discovery-hero">
    <div className="shell spa-discovery-hero__layout">
      <div className="spa-discovery-hero__content">
        <BreadcrumbTrail className="spa-discovery-hero__breadcrumbs" items={breadcrumbs} />
        {heading}
        <div className="spa-discovery-hero__proof" aria-label={translate("יתרונות החיפוש")} tabIndex={0}>
          <span><b>{count}</b> {translate("בתי ספא")}</span>
          <span>{translate("מחירים וחבילות במקום אחד")}</span>
          <span>{translate("חיפוש לפי אזור וחוויה")}</span>
        </div>
      </div>
      <div className="spa-discovery-hero__visual">{image ? <WorldTopicImage image={image} /> : null}</div>
      <div className="spa-discovery-hero__search">{children}</div>
    </div>
  </section>;
}
