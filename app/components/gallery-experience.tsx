"use client";

/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Property } from "../data/site-data";
import { boundedSliderIndex } from "./slider-rail-controls";
import { gallerySelectionScope, galleryTopicTabs, resolveGalleryTopic, uniqueGalleryItems, unitGalleryTopicKey, visibleGalleryItems, type GallerySelectionTab } from "./gallery-selection";
import { useSiteLanguage } from "../i18n/locale-provider";
import { signalExperienceStage } from '../lib/experience-signals';
import { isSafeYoutubeEmbed } from '../lib/verified-supplier-videos';
import { canWarmGalleryImages, previewImageLoader } from "../lib/preview-image-loader";
import { PreviewGalleryStatus } from "./use-preview-gallery";

type GallerySubject = Pick<Property, "name" | "images"> & Partial<Pick<Property, "galleryGroups" | "roomOptions" | "sleepingArrangements" | "videos" | "guestPhotos">>;

type GalleryItem = {
  src: string;
  label: string;
  category: "place" | "units" | "bedrooms" | "guests";
  topic: string;
  topicKey?: string;
};

export type GalleryTab = GallerySelectionTab;

export type GuestPhoto = {
  src: string;
  alt: string;
  author: string;
};

function reportVisibleGalleryImage(image: HTMLImageElement, phase: 'ready' | 'error', scope: string) {
  const rect = image.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth && (phase === 'error' || image.naturalWidth > 0)) signalExperienceStage('gallery_ready', phase, scope);
}

function galleryItemLabel(topic: string, placeName: string, index: number) {
  return index === 0
    ? `${topic} ב${placeName}`
    : `${topic} ב${placeName}, מבט נוסף ${index + 1}`;
}

function galleryItemKey(item: GalleryItem, index: number) {
  // A supplier may intentionally reuse one photograph for the place and for
  // a specific unit. The URL alone is therefore not an item identity. Keep
  // the editorial scope in the React key so legitimate duplicate sources do
  // not collide, while the supplier order remains unchanged.
  return `${item.category}:${item.topicKey || item.topic}:${index}:${item.src}`;
}

const tabLabels: Record<GalleryTab, string> = {
  all: "גלריית תמונות",
  place: "תמונות ומתקנים",
  units: "יחידות האירוח",
  bedrooms: "חדרי השינה",
  guests: "תמונות אורחים",
  videos: "סרטונים",
};

export function GalleryExperience({ property, open, initialIndex = 0, initialTab = "all", initialTopic, guestPhotos = property.guestPhotos || [], onAddGuestContent, onSelectionChange, onClose }: { property: GallerySubject; open: boolean; initialIndex?: number; initialTab?: GalleryTab; initialTopic?: string | null; guestPhotos?: GuestPhoto[]; onAddGuestContent?: () => void; onSelectionChange?: (tab: GalleryTab, index: number, topic: string | null) => void; onClose: () => void }) {
  const { language, translate } = useSiteLanguage();
  const experienceScope = useId();
  const reportImage = (image: HTMLImageElement, phase: 'ready' | 'error') => reportVisibleGalleryImage(image, phase, experienceScope);
  useEffect(() => {
    if (!open) return;
    signalExperienceStage('gallery_ready', 'start', experienceScope);
    const frame = requestAnimationFrame(() => {
      dialog.current?.querySelectorAll<HTMLImageElement>('.story-gallery__mobile-tour img,.story-gallery__mobile-image,.story-gallery__image').forEach(image => {
        if (image.complete) reportVisibleGalleryImage(image, image.naturalWidth > 0 ? 'ready' : 'error', experienceScope);
      });
    });
    return () => { cancelAnimationFrame(frame); signalExperienceStage('gallery_ready', 'cancelled', experienceScope); };
  }, [open, experienceScope]);
  const closeButton = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const gestureStart = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const allItems = useMemo(() => {
    const rooms = property.roomOptions || [];
    const unitItems = rooms.flatMap((room, roomIndex) => {
      const topicKey = unitGalleryTopicKey(rooms, roomIndex);
      return (room.images?.length ? room.images : room.image ? [room.image] : []).map((src, index) => ({
        src, label: galleryItemLabel(room.name, property.name, index), category: "units" as const, topic: room.name, topicKey,
      }));
    });
    const groupIds = new Map<string, number>();
    for (const group of property.galleryGroups || []) if (group.id) groupIds.set(group.id, (groupIds.get(group.id) || 0) + 1);
    const groupedPlaceItems = property.galleryGroups?.length
      ? property.galleryGroups.flatMap((group, groupIndex) => {
        const title = /^(?:גלריית )?המקום(?: והמתקנים)?$/u.test(group.title.trim()) ? tabLabels.place : group.title;
        const topicKey = group.id && groupIds.get(group.id) === 1 ? `place:${group.id}` : `place:${groupIndex}:${group.title}`;
        return group.images.map((src, index) => ({ src, label: galleryItemLabel(title, property.name, index), category: "place" as const, topic: title, topicKey }));
      })
      : property.images.map((src, index) => ({ src, label: galleryItemLabel(tabLabels.place, property.name, index), category: "place" as const, topic: tabLabels.place, topicKey: "place:default" }));
    const groupedSources = new Set(groupedPlaceItems.map((item) => item.src));
    const ungroupedPlaceItems = property.galleryGroups?.length
      ? property.images.filter((src) => !groupedSources.has(src)).map((src, index) => ({ src, label: galleryItemLabel("תמונות נוספות", property.name, index), category: "place" as const, topic: "תמונות נוספות", topicKey: "place:ungrouped" }))
      : [];
    return uniqueGalleryItems([
      // Supplier galleries are the editorial source of truth. Keep their
      // exact title and membership instead of replacing them with the broad
      // generic "place" or "units" buckets. Unit membership remains a
      // separate identity even when the supplier reuses the same photograph.
      ...groupedPlaceItems,
      ...ungroupedPlaceItems,
      ...unitItems,
      ...(property.sleepingArrangements || []).map((room, index) => ({ src: room.galleryImage, label: `${room.name} ב${property.name}`, category: "bedrooms" as const, topic: "חדרי השינה", topicKey: `bedroom:${room.name}:${index}` })),
      ...guestPhotos.map((photo, index) => ({ src: photo.src, label: `${photo.alt}, ${photo.author}`, category: "guests" as const, topic: "תמונות אורחים", topicKey: `guest:${index}` })),
    ]);
  }, [guestPhotos, property]);
  const requestedTopic = initialTopic === "המקום והמתקנים" && allItems.some(item => item.topicKey === "place:default") ? "place:default" : initialTopic;
  const resolvedTopic = resolveGalleryTopic(allItems, requestedTopic, initialTab);
  const topicScope = gallerySelectionScope(allItems, initialTab === "guests" || initialTab === "videos" ? "all" : initialTab, resolvedTopic);
  const [tab, setTab] = useState<GalleryTab>(initialTab);
  // Opening the full gallery must expose every image in the selected scope.
  // A topic is applied only when the caller explicitly requested one (for
  // example, a specific unit). Defaulting to the first supplier group hid all
  // other groups and could leave mobile with a single tile over a black page.
  const [selectedTopic, setTopic] = useState<string | null>(requestedTopic || null);
  const topic = selectedTopic === requestedTopic ? resolvedTopic || selectedTopic : selectedTopic;
  const [selected, setSelected] = useState(initialIndex);
  const [mobileViewer, setMobileViewer] = useState(false);
  const [activeVideo, setActiveVideo] = useState<string | null>(null);
  useEffect(() => { if (!open) setActiveVideo(null); }, [open]);

  const visibleItems = useMemo(() => {
    return visibleGalleryItems(allItems, tab, topic);
  }, [allItems, tab, topic]);
  useEffect(() => {
    // A refreshed supplier payload can replace a gallery while the dialog is
    // open. Never leave the cursor pointing at a removed image: that made the
    // representative photo, counter and arrows disagree after refresh.
    setSelected((value) => visibleItems.length ? Math.min(value, visibleItems.length - 1) : 0);
  }, [visibleItems.length]);
  const current = visibleItems[Math.min(selected, Math.max(visibleItems.length - 1, 0))];
  const [frame, setFrame] = useState<{ source: string; ready: boolean }>();
  const frameSource = current?.src;
  const previousSource = visibleItems[selected - 1]?.src;
  const nextSource = visibleItems[selected + 1]?.src;
  const prepareAdjacent = useCallback(() => {
    if (!canWarmGalleryImages()) return;
    if (nextSource) void previewImageLoader.load(nextSource, false);
    if (previousSource) void previewImageLoader.load(previousSource, false);
  }, [nextSource, previousSource]);
  useEffect(() => {
    if (!open || !frameSource || tab === "videos") return;
    const image = [...(dialog.current?.querySelectorAll<HTMLImageElement>(".story-gallery__mobile-image,.story-gallery__image") || [])]
      .find(candidate => candidate.getClientRects().length > 0 && candidate.complete && candidate.naturalWidth > 0);
    if (image) {
      setFrame({ source: frameSource, ready: true });
      prepareAdjacent();
    }
  }, [frameSource, mobileViewer, open, prepareAdjacent, tab]);
  const reportFrame = (image: HTMLImageElement, ready: boolean) => {
    if (current) setFrame({ source: current.src, ready });
    reportImage(image, ready ? "ready" : "error");
    if (ready && image.getClientRects().length > 0) prepareAdjacent();
  };
  const framePending = Boolean(frameSource && frame?.source !== frameSource);
  const frameError = Boolean(frame && frame.source === frameSource && !frame.ready);
  const mobileGroups = useMemo(() => {
    const groups = new Map<string, Array<{ item: GalleryItem; index: number }>>();
    visibleItems.forEach((item) => {
      const groupKey = item.topicKey || item.topic; const current = groups.get(groupKey) || [];
      groups.set(groupKey, [...current, { item, index: current.length }]);
    });
    return [...groups.entries()];
  }, [visibleItems]);
  const topicTabs = useMemo(() => {
    const items = topicScope === "units" && resolvedTopic ? visibleGalleryItems(allItems, "units", resolvedTopic) : allItems;
    return galleryTopicTabs(items, topicScope);
  }, [allItems, resolvedTopic, topicScope]);
  const move = useCallback((direction: -1 | 1) => {
    if (!visibleItems.length) return;
    setSelected((value) => boundedSliderIndex(value, direction, visibleItems.length));
  }, [visibleItems.length]);

  const startGesture = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" || (event.target as HTMLElement).closest("button")) return;
    gestureStart.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
    if (event.isPrimary) event.currentTarget.setPointerCapture?.(event.pointerId);
  }, []);

  const finishGesture = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const start = gestureStart.current;
    gestureStart.current = null;
    if (!start || start.pointerId !== event.pointerId) return;
    const distanceX = event.clientX - start.x;
    const distanceY = event.clientY - start.y;
    if (Math.abs(distanceX) < 48 || Math.abs(distanceX) <= Math.abs(distanceY) * 1.2) return;
    move(language === "he" ? (distanceX > 0 ? -1 : 1) : (distanceX > 0 ? 1 : -1));
  }, [language, move]);

  useEffect(() => {
    if (open && (!topic || visibleItems.length)) onSelectionChange?.(tab, selected, topic);
  }, [onSelectionChange, open, selected, tab, topic, visibleItems.length]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.setTimeout(() => closeButton.current?.focus(), 0);
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        move(language === "he" ? -1 : 1);
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        move(language === "he" ? 1 : -1);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = dialog.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", keydown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", keydown);
    };
  }, [language, move, onClose, open]);

  if (!open) return null;

  function selectTab(next: GalleryTab) {
    setTab(next);
    setTopic(null);
    setSelected(0);
    setMobileViewer(false);
  }

  function selectTopic(next: string) {
    setTab(topicScope === "place" ? "all" : topicScope);
    setTopic(next);
    setSelected(0);
    setMobileViewer(false);
  }

  const topicTitle = topic ? current?.topic : undefined;
  return <div ref={dialog} className="story-gallery" role="dialog" aria-modal="true" aria-labelledby="story-gallery-title">
    <header className="story-gallery__header">
      <div><span>{tab === "videos" ? translate(tabLabels.videos) : translate(tabLabels.all)}</span><h2 id="story-gallery-title">{topicTitle && topicTitle !== property.name ? `${topicTitle} · ${property.name}` : property.name}</h2></div>
      <div className="story-gallery__count" aria-live="polite">{tab === "videos" ? `${property.videos?.length || 0} סרטונים` : tab === "guests" && !guestPhotos.length ? "עדיין אין תמונות אורחים" : mobileViewer ? `${selected + 1} מתוך ${visibleItems.length}` : `${visibleItems.length} תמונות`}</div>
      <div className="story-gallery__header-actions">
        {mobileViewer ? <button className="story-gallery__mobile-back" type="button" onClick={() => {
          setMobileViewer(false);
          closeButton.current?.focus();
        }} aria-label={translate("חזרה לגלריה")}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3.5" y="3.5" width="6" height="6" rx="1" /><rect x="14.5" y="3.5" width="6" height="6" rx="1" /><rect x="3.5" y="14.5" width="6" height="6" rx="1" /><rect x="14.5" y="14.5" width="6" height="6" rx="1" /></svg>
        </button> : null}
        <button ref={closeButton} className="story-gallery__close" type="button" onClick={onClose} aria-label="סגירת הגלריה">סגירה</button>
      </div>
    </header>

    <nav className="story-gallery__tabs" aria-label="נושאים בגלריה">
      {topicTabs.map((item, index) => {
        const key = ("key" in item ? item.key : undefined) || item.title;
        const repeatedTitle = topicTabs.slice(0, index).some(candidate => candidate.title === item.title);
        return <button key={key} type="button" aria-pressed={topic === key} onClick={() => selectTopic(key)}>{item.title}{repeatedTitle ? ` ${topicTabs.slice(0, index + 1).filter(candidate => candidate.title === item.title).length}` : null}<small>{item.count}</small></button>;
      })}
      {topicScope === "place" ? <button type="button" aria-pressed={tab === "guests"} onClick={() => selectTab("guests")}>{tabLabels.guests}<small>{guestPhotos.length}</small></button> : null}
      {topicScope === "place" && property.videos?.length ? <button type="button" aria-pressed={tab === "videos"} onClick={() => selectTab("videos")}>{tabLabels.videos}<small>{property.videos.length}</small></button> : null}
    </nav>

    {tab === "guests" && !guestPhotos.length ? <div className="story-gallery__guest-empty">
      {onAddGuestContent ? <button className="story-gallery__guest-add" type="button" onClick={onAddGuestContent} aria-label="הוספת תמונות וחוות דעת">+</button> : <span aria-hidden="true">+</span>}
      <strong>הגלריה מחכה לתמונה הראשונה שלכם</strong>
      <p>תמונות אורחים יופיעו כאן עם שם המעלה רק לאחר הוכחת ביקור ואישור. כך ברור מה צולם על ידי העסק ומה שותף על ידי אורחים.</p>
      {onAddGuestContent ? <button type="button" onClick={onAddGuestContent}>הוספת תמונות וחוות דעת</button> : null}
    </div> : tab === "videos" ? <div className="story-gallery__videos">
      {property.videos?.map((video, index) => <article key={`video:${index}:${video.src}`}>
        {video.embedUrl
          ? isSafeYoutubeEmbed(video.embedUrl) ? activeVideo === video.embedUrl
            ? <iframe style={{display:"block",width:"100%",height:"auto",aspectRatio:"16 / 9",border:0}} src={`${video.embedUrl}?autoplay=1`} title={translate(video.title)} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
            : <button type="button" style={{position:"relative",display:"block",width:"100%",padding:0,border:0,borderRadius:16,overflow:"hidden",cursor:"pointer"}} className="story-gallery__video-poster" onClick={() => setActiveVideo(video.embedUrl!)} aria-label={`${translate("הפעלת")} ${translate(video.title)} ${translate("מיוטיוב")}`}><img style={{display:"block",width:"100%",aspectRatio:"16 / 9",objectFit:"cover"}} src={video.poster} alt={translate(video.title)} title={translate(video.title)} /><span style={{position:"absolute",inset:0,display:"grid",placeItems:"center",fontSize:44,color:"white",background:"#0004"}} aria-hidden="true">▶</span></button> : null
          : <video controls playsInline preload="metadata" poster={video.poster} aria-label={translate(video.title)}><source src={video.src} type="video/mp4" /></video>}
        <div><h3>{translate(video.title)}</h3>{video.note ? <p>{video.note}</p> : null}</div>
      </article>)}
    </div> : <div className={`story-gallery__workspace${mobileViewer ? " is-viewer" : ""}`}>
      <div className={`story-gallery__mobile-tour${mobileViewer ? " is-hidden" : ""}`} aria-label="סיור תמונות לפי נושאים">
        {mobileGroups.map(([topic, items]) => <section key={topic}><h3>{items[0]?.item.topic}</h3><div>{items.map(({ item, index }) => <button key={galleryItemKey(item, index)} type="button" onClick={() => { setTab(topicScope === "place" ? "all" : topicScope); setTopic(item.topicKey || item.topic); setSelected(index); setMobileViewer(true); }} aria-label={`פתיחת ${item.label}`}><img src={item.src} alt={item.label} title={item.label} loading="lazy" onLoad={event => reportImage(event.currentTarget, 'ready')} onError={event => reportImage(event.currentTarget, 'error')} /></button>)}</div></section>)}
      </div>
      <div className={`story-gallery__mobile-stage${mobileViewer ? " is-viewer" : ""}`} onPointerDown={startGesture} onPointerUp={finishGesture} onPointerCancel={() => { gestureStart.current = null; }}>
        <div className="story-gallery__mobile-media">
          {current ? <img className="story-gallery__mobile-image" src={current.src} alt={current.label} title={current.label} onLoad={event => reportFrame(event.currentTarget, true)} onError={event => reportFrame(event.currentTarget, false)} /> : null}
          <PreviewGalleryStatus pending={framePending} error={frameError} />
          {visibleItems.length > 1 ? <><button className="story-gallery__tap story-gallery__tap--previous" type="button" disabled={selected === 0} data-slider-boundary onClick={() => move(-1)} aria-label="התמונה הקודמת"><span className="story-gallery__tap-icon" aria-hidden="true">{language === "he" ? "›" : "‹"}</span></button>
          <button className="story-gallery__tap story-gallery__tap--next" type="button" disabled={selected >= visibleItems.length - 1} data-slider-boundary onClick={() => move(1)} aria-label="התמונה הבאה"><span className="story-gallery__tap-icon" aria-hidden="true">{language === "he" ? "‹" : "›"}</span></button></> : null}
          <span className="sr-only" aria-live="polite">{selected + 1}/{visibleItems.length}</span>
        </div>
      </div>
      <div className="story-gallery__story" onPointerDown={startGesture} onPointerUp={finishGesture} onPointerCancel={() => { gestureStart.current = null; }}>
        {current ? <img className="story-gallery__image" src={current.src} alt={current.label} title={current.label} onLoad={event => reportFrame(event.currentTarget, true)} onError={event => reportFrame(event.currentTarget, false)} /> : null}
        <PreviewGalleryStatus pending={framePending} error={frameError} />
        {visibleItems.length > 1 ? <><button className="story-gallery__tap story-gallery__tap--previous" type="button" disabled={selected === 0} data-slider-boundary onClick={() => move(-1)} aria-label="התמונה הקודמת"><span className="story-gallery__tap-icon" aria-hidden="true">{language === "he" ? "›" : "‹"}</span></button>
        <button className="story-gallery__tap story-gallery__tap--next" type="button" disabled={selected >= visibleItems.length - 1} data-slider-boundary onClick={() => move(1)} aria-label="התמונה הבאה"><span className="story-gallery__tap-icon" aria-hidden="true">{language === "he" ? "‹" : "›"}</span></button></> : null}
      </div>

      <div className="story-gallery__grid" aria-label="כל התמונות בנושא">
        {visibleItems.map((item, index) => <button key={galleryItemKey(item, index)} className={index === selected ? "selected" : ""} type="button" onClick={() => setSelected(index)} aria-label={`הצגת ${item.label}`}><img src={item.src} alt="" title={item.label} data-image-role="decorative" loading="lazy" /><span>{item.label}</span></button>)}
      </div>
    </div>}
  </div>;
}
