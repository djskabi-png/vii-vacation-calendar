"use client";

import { createContext, type RefCallback } from "react";
import type { SearchMode } from "../data/search-taxonomy";

export const WorldEntrySearchContext = createContext<{
  mode: SearchMode;
  attach: RefCallback<HTMLDivElement>;
} | null>(null);
