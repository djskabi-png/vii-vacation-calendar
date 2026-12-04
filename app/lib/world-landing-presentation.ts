import { readPublishedContent, type ContentType, type EditorialContent } from "./content-studio.ts";
import type { D1Database } from "../../types/cloudflare-runtime";
import { resolveWorldTopicImage, validWorldTopicImage } from "./world-topic-media.ts";
import { runtimeDatabase } from "./runtime-database.ts";
import { publicWorldLandingFaq } from "./world-landing-faq.ts";

import { defaultWorldLandingPresentations, managedWorldLandingTypes, type ManagedWorldLandingType, type WorldLandingPresentation } from "./world-landing-defaults.ts";
export { defaultWorldLandingPresentations, managedWorldLandingTypes };
export type { ManagedWorldLandingType, WorldLandingPresentation };

export function isManagedWorldLandingType(value: string): value is ManagedWorldLandingType {
  return managedWorldLandingTypes.includes(value as ManagedWorldLandingType);
}

export function parseWorldLandingPresentation(type: ManagedWorldLandingType, content?: EditorialContent | null): WorldLandingPresentation {
  const fallback = defaultWorldLandingPresentations[type];
  const attributes = content?.attributes || {};
  return {
    title: content?.title?.trim() || fallback.title,
    description: content?.summary?.trim() || fallback.description,
    eyebrow: attributes.worldHeroEyebrow?.trim().slice(0, 100) || fallback.eyebrow,
    proof: fallback.proof.map((value, index) => attributes[`worldProof${index + 1}`]?.trim().slice(0, 100) || value) as WorldLandingPresentation["proof"],
    heroImages: [resolveWorldTopicImage(type, attributes.worldTopicImage, attributes.worldTopicImageAlt)],
    faqs: publicWorldLandingFaq(attributes.worldFaq),
  };
}

export function worldLandingSourceAttributes(type: ManagedWorldLandingType) {
  const value = defaultWorldLandingPresentations[type];
  return {
    worldHeroEyebrow: value.eyebrow,
    worldProof1: value.proof[0], worldProof2: value.proof[1], worldProof3: value.proof[2],
    worldTopicImage: value.heroImages[0].src, worldTopicImageAlt: value.heroImages[0].alt
  };
}

export function validWorldLandingAttributes(attributes: Record<string, string>) {
  if (!attributes.worldHeroEyebrow?.trim()) return false;
  if (!validWorldTopicImage(attributes.worldTopicImage || "", attributes.worldTopicImageAlt || "")) return false;
  for (let index = 1; index <= 3; index += 1) {
    if (!attributes[`worldProof${index}`]?.trim()) return false;
  }
  return true;
}

export async function readWorldLandingPresentation(type: ManagedWorldLandingType, locale: "he" | "en" | "fr" | "ru" = "he") {
  const db = await worldLandingDatabase();
  if (!db) return defaultWorldLandingPresentations[type];
  const published = await readPublishedContent(db, type as ContentType, "landing", locale).catch(() => null);
  return parseWorldLandingPresentation(type, published?.content);
}

async function worldLandingDatabase(): Promise<D1Database | null> {
  try {
    return await runtimeDatabase() || null;
  } catch { return null; }
}
