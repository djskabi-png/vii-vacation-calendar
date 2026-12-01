"use client";

import { useEffect, useState } from "react";
import type { SupplierPlaceDetail } from "../data/supplier-place-detail";

const DETAIL_REUSE_MS = 5 * 60_000;
const resolvedDetails = new Map<string, { detail: SupplierPlaceDetail; expiresAt: number }>();
const pendingDetails = new Map<string, Promise<SupplierPlaceDetail | undefined>>();

function fetchDetail(url: string) {
  const resolved = resolvedDetails.get(url);
  if (resolved && Date.now() < resolved.expiresAt) return Promise.resolve(resolved.detail);
  const pending = pendingDetails.get(url);
  if (pending) return pending;
  const request = fetch(url, { credentials: "same-origin", cache: "no-cache", headers: { Accept: "application/json" } })
    .then(async (response) => {
      if (!response.ok) return undefined;
      const payload = await response.json() as { detail?: SupplierPlaceDetail };
      if (!payload.detail) return undefined;
      resolvedDetails.set(url, { detail: payload.detail, expiresAt: Date.now() + DETAIL_REUSE_MS });
      return payload.detail;
    })
    .catch(() => undefined)
    .finally(() => pendingDetails.delete(url));
  pendingDetails.set(url, request);
  return request;
}

export function useDeferredSupplierDetail(url?: string, initial?: SupplierPlaceDetail) {
  const [resolved, setResolved] = useState<{ url: string; detail: SupplierPlaceDetail }>();

  useEffect(() => {
    if (initial || !url) return;
    let active = true;
    void fetchDetail(url).then((value) => {
      if (active && value) setResolved({ url, detail: value });
    });
    return () => { active = false; };
  }, [initial, url]);

  return initial ?? (resolved && resolved.url === url ? resolved.detail : undefined);
}
