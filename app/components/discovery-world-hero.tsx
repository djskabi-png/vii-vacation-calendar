import { DiscoveryWorldHeroView, type DiscoveryWorldHeroProps } from "./discovery-world-hero-view";
import { serverPublicCopy } from "../i18n/server-public-copy";

export async function DiscoveryWorldHero({ presentation, countLabel, ...props }: DiscoveryWorldHeroProps) {
  const { translate } = await serverPublicCopy();
  return <DiscoveryWorldHeroView {...props} countLabel={countLabel ? translate(countLabel) : undefined} actionLabel={translate("מתחילים לבחור")} presentation={{
    ...presentation,
    eyebrow: translate(presentation.eyebrow),
    title: translate(presentation.title),
    description: translate(presentation.description),
    proof: presentation.proof.map(translate) as typeof presentation.proof,
  }} />;
}
