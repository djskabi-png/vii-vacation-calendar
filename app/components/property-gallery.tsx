"use client";

import { useEffect, useRef, useState, type TouchEvent } from "react";
import { boundedSliderIndex } from "./slider-rail-controls";
import { useSiteLanguage } from "../i18n/locale-provider";
import { ResponsiveCardImage } from "./responsive-card-image";
import { cardImageWidths, galleryHeroQuality, galleryHeroSizes, heroImageWidths, responsiveCardMedia } from "../lib/responsive-media";
import { GalleryActionContent } from "./gallery-action-content";
import { PreviewGalleryStatus } from "./use-preview-gallery";
import { canWarmGalleryImages, previewImageLoader } from "../lib/preview-image-loader";
import { ChevronLeft, ChevronRight, Play } from "lucide-react";

const galleryThumbnailWidths = [...cardImageWidths, ...heroImageWidths.slice(1)];
const galleryImageSizes = "(max-width: 760px) calc(100vw - 32px)";

function galleryImageOptions(index: number, count: number) {
  return {
    quality: index === 0 ? galleryHeroQuality : 82,
    imageWidths: index === 0 ? heroImageWidths : galleryThumbnailWidths,
    sizes: index === 0 ? galleryHeroSizes(count) : `${galleryImageSizes}, 300px`,
  };
}

type PropertyGalleryProps = {
  images: string[];
  name: string;
  onOpen: (index: number) => void;
  onOpenVideos?: () => void;
  carousel?: boolean;
  className?: string;
};

export function PropertyGallery({ images, name, onOpen, onOpenVideos, carousel = false, className = "" }: PropertyGalleryProps) {
  const { language, translate } = useSiteLanguage();
  const copy = language === "en"
    ? { gallery: "Photo gallery of", open: "Open gallery", image: "property photo", full: "View full gallery", previous: "Previous image", next: "Next image", position: "Image" }
    : language === "ru"
      ? { gallery: "Фотогалерея", open: "Открыть галерею", image: "фото объекта", full: "Открыть всю галерею", previous: "Предыдущее фото", next: "Следующее фото", position: "Фото" }
      : language === "fr"
        ? { gallery: "Galerie photo de", open: "Ouvrir la galerie", image: "photo de l’établissement", full: "Voir toute la galerie", previous: "Photo précédente", next: "Photo suivante", position: "Photo" }
        : { gallery: "גלריית תמונות של", open: "פתיחת גלריית", image: "תמונת המקום", full: "לגלריה המלאה", previous: "התמונה הקודמת", next: "התמונה הבאה", position: "תמונה" };
  const galleryImages = images.filter(Boolean);
  const [selectedIndex, setSelected] = useState(0);
  const [interactive, setInteractive] = useState(false);
  const [frame, setFrame] = useState<{ source: string; state: "ready" | "error" }>();
  const galleryRef = useRef<HTMLElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const lastSwipe = useRef(0);
  const selected = Math.max(0, Math.min(selectedIndex, galleryImages.length - 1));
  const selectedSource = galleryImages[selected];
  const previousSource = galleryImages[selected - 1];
  const nextSource = galleryImages[selected + 1];
  const total = galleryImages.length;

  useEffect(() => { setInteractive(true); }, []);

  useEffect(() => {
    const visiblePhoto = galleryRef.current?.querySelector<HTMLImageElement>(".property-gallery__image.is-active img");
    if (!visiblePhoto) return;
    const warm = () => {
      if (!canWarmGalleryImages()) return;
      for (const [index, source] of [[selected + 1, nextSource], [selected - 1, previousSource]] as const) {
        if (!source) continue;
        const { quality, imageWidths, sizes } = galleryImageOptions(carousel || index >= 5 ? 0 : index, total);
        const media = responsiveCardMedia(source, quality, imageWidths);
        void previewImageLoader.load(media.src, false, { srcSet: media.srcSet, sizes });
      }
    };
    if (visiblePhoto.complete && visiblePhoto.naturalWidth > 0) {
      setFrame({ source: selectedSource, state: "ready" });
      warm();
    }
    else visiblePhoto.addEventListener("load", warm, { once: true });
    return () => visiblePhoto.removeEventListener("load", warm);
  }, [carousel, nextSource, previousSource, selected, selectedSource, total]);

  if (!galleryImages.length) return null;

  const dotCount = Math.min(galleryImages.length, 5);
  const activeDot = galleryImages.length <= dotCount
    ? selected
    : Math.round((selected / (galleryImages.length - 1)) * (dotCount - 1));
  const imageIndex = (index: number) => carousel || (index === 0 && selected >= 5) ? selected : index;

  const move = (direction: -1 | 1) => {
    setSelected((current) => boundedSliderIndex(current, direction, galleryImages.length));
  };

  const endSwipe = (event: TouchEvent<HTMLElement>) => {
    const start = touchStart.current;
    const end = event.changedTouches[0];
    touchStart.current = null;
    if (!start || !end || galleryImages.length < 2) return;
    const dx = end.clientX - start.x;
    const dy = end.clientY - start.y;
    if (Math.abs(dx) < 42 || Math.abs(dx) <= Math.abs(dy) * 1.2) return;
    lastSwipe.current = Date.now();
    move(language === "he" ? (dx > 0 ? -1 : 1) : (dx > 0 ? 1 : -1));
  };

  const showStatus = selected > 0 && frame?.source !== selectedSource;
  return <section
    ref={galleryRef}
    className={`property-gallery${carousel ? " property-gallery--carousel" : ""}${galleryImages.length === 1 ? " single" : ""}${className ? ` ${className}` : ""}`}
    aria-label={`${copy.gallery} ${name}`}
    onTouchStart={(event) => {
      const touch = event.changedTouches[0];
      touchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
    }}
    onTouchEnd={endSwipe}
    onTouchCancel={() => { touchStart.current = null; }}
  >
    {(carousel ? galleryImages.slice(0, 1) : galleryImages.slice(0, 5)).map((image, index) => <button
      key={`${image}-${index}`}
      type="button"
      className={`property-gallery__image${carousel || selected === index || (index === 0 && selected >= 5) ? " is-active" : ""}`}
      data-gallery-trigger
      aria-label={`${copy.open} ${name}, ${copy.position} ${imageIndex(index) + 1}`}
      onClick={(event) => { if (event.detail === 0 || Date.now() - lastSwipe.current > 400) onOpen(imageIndex(index)); }}
    >
      <ResponsiveCardImage alt={`${name}, ${copy.image} ${imageIndex(index) + 1}`} src={galleryImages[imageIndex(index)]} title={`${name}, ${copy.image} ${imageIndex(index) + 1}`} loading={index === 0 || selected === index ? "eager" : "lazy"} fetchPriority={index === 0 ? "high" : "auto"} decoding="async"
        {...galleryImageOptions(index, galleryImages.length)}
        onLoad={() => { if (imageIndex(index) === selected) setFrame({ source: selectedSource, state: "ready" }); }}
        onOriginalFailure={() => { if (imageIndex(index) === selected) setFrame({ source: selectedSource, state: "error" }); }} />
      {imageIndex(index) === selected && <PreviewGalleryStatus pending={showStatus} error={frame?.source === selectedSource && frame.state === "error"} />}
      {index === 4 && <GalleryActionContent label={copy.full} />}
    </button>)}

    {galleryImages.length > 1 ? <>
      <button className="property-gallery__mobile-arrow property-gallery__mobile-arrow--previous" type="button" disabled={!interactive || selected === 0} data-slider-boundary onClick={() => move(-1)} aria-label={copy.previous}><ChevronRight aria-hidden="true" /></button>
      <button className="property-gallery__mobile-arrow property-gallery__mobile-arrow--next" type="button" disabled={!interactive || selected >= galleryImages.length - 1} data-slider-boundary onClick={() => move(1)} aria-label={copy.next}><ChevronLeft aria-hidden="true" /></button>
      <div className="property-gallery__mobile-position" aria-label={`${copy.position} ${selected + 1}/${galleryImages.length}`}>
        <div className="property-gallery__mobile-dots" aria-hidden="true">
          {Array.from({ length: dotCount }, (_, index) => <i key={index} className={activeDot === index ? "is-active" : ""} />)}
        </div>
        <small aria-live="polite">{selected + 1} / {galleryImages.length}</small>
      </div>
    </> : null}
    {carousel || galleryImages.length > 1 ? <button className="property-gallery__open-full gallery-action-button" type="button" data-gallery-trigger onClick={() => onOpen(selected)} aria-label={copy.full} title={copy.full}><GalleryActionContent label={copy.full} /></button> : null}
    {onOpenVideos ? <button className="property-gallery__open-video" type="button" data-gallery-trigger onClick={onOpenVideos} aria-label={translate("סרטונים")} title={translate("סרטונים")}><Play size={18} aria-hidden="true" /></button> : null}
  </section>;
}
