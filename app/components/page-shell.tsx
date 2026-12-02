import type { ReactNode } from "react";
import { CookieConsent } from "./cookie-consent";
import { SiteFooter } from "./site-footer";
import { SiteHeader, type HeaderSearchPlace } from "../site-header";
import type { WorldId } from "../data/world-data";
import { GlobalActionFeedback } from "./global-action-feedback";
import type { FooterTopicId } from "../data/footer-context";
import { NewTabNavigation } from "./new-tab-navigation";
import { ResponsiveViewportGuard } from "./responsive-viewport-guard";
import { BackToTop } from "./back-to-top";
import { SmartNavigationWarmup } from "./smart-navigation-warmup";
import { WorldEditorialLinks } from "./world-editorial-links";
import { PwaExperience } from "./pwa-experience";
import { LocalizedSkipLink } from "./localized-skip-link";
import { worldSurfaceAttributes } from "../lib/world-surface-contract";

export function PageShell({ children, variant = "vacation", footerTopic, searchPlace, searchDestination }: { children: ReactNode; variant?: WorldId; footerTopic?: FooterTopicId; searchPlace?: HeaderSearchPlace; searchDestination?: string }) {
  const surface = worldSurfaceAttributes(variant);
  return <div {...surface}><NewTabNavigation /><ResponsiveViewportGuard /><SmartNavigationWarmup /><PwaExperience /><LocalizedSkipLink /><GlobalActionFeedback /><SiteHeader variant={variant} searchPlace={searchPlace} searchDestination={searchDestination} /><CookieConsent />{children}<WorldEditorialLinks variant={variant} /><SiteFooter variant={variant} topic={footerTopic} /><BackToTop /></div>;
}
