"use client";

/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { ResilientImage } from "./resilient-image";
import { observeSectionActivation } from "../lib/section-activation";
import { imageTitle } from "../lib/image-metadata";

/** Room photos keep their full source and failure handling, but do not compete
 * with the hero while they are several screens below the visitor. */
export function ViewportResilientImage({ activationMargin, ...props }: ComponentProps<typeof ResilientImage> & { activationMargin?: string }) {
  const [active, setActive] = useState(false);
  const placeholder = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (active) return;
    const image = placeholder.current;
    if (!image) { setActive(true); return; }
    return observeSectionActivation(image.closest("button") || image, () => setActive(true), undefined, activationMargin);
  }, [activationMargin, active]);
  const { src, srcSet, onFailure, style, ...imageProps } = props;
  return <>
    {active ? <ResilientImage {...props} /> : <img {...imageProps} ref={placeholder} alt="" title="" aria-hidden="true" data-image-role="decorative" data-vii-room-placeholder="" style={{ ...style, visibility: "hidden" }} />}
    <noscript><style>{"[data-vii-room-placeholder] { display: none !important; }"}</style><img {...imageProps} loading="lazy" src={src} srcSet={srcSet} style={style} alt={props.alt ?? ""} title={imageTitle(props.alt, props.title, props["data-image-role"] === "decorative")} /></noscript>
  </>;
}
