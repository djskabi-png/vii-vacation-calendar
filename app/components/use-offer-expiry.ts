"use client";

import { useEffect, useState } from "react";

export function useOfferExpiry(expiry: number | undefined) {
  const [, invalidate] = useState(0);
  useEffect(() => {
    if (expiry === undefined || !Number.isFinite(expiry)) return;
    const timer = setTimeout(() => invalidate(value => value + 1), Math.max(1, expiry - Date.now()));
    return () => clearTimeout(timer);
  }, [expiry]);
}
