"use client";

import { createContext, useContext } from "react";
import type { Lang } from "./config";
import type { Dict } from "./en";

const I18nContext = createContext<{ lang: Lang; t: Dict; buyEnabled:boolean } | null>(null);

export function I18nProvider({ lang, dict, children, buyEnabled=false }: { lang: Lang; dict: Dict; children: React.ReactNode; buyEnabled?:boolean }) {
  return <I18nContext.Provider value={{ lang, t: dict, buyEnabled }}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return ctx;
}
