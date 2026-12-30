import { createContext, useContext } from "react";
import type { AppLanguage } from "../types";
import { en } from "./en";
import { id } from "./id";
import type { Translations } from "./en";

export type { Translations };

const DICTS: Record<AppLanguage, Translations> = {
  en,
  id,
};

export function getTranslations(lang: AppLanguage): Translations {
  return DICTS[lang] ?? DICTS.id;
}

interface I18nContextValue {
  lang: AppLanguage;
  t: Translations;
}

const I18nContext = createContext<I18nContextValue>({
  lang: "id",
  t: id,
});

export function I18nProvider({
  lang,
  children,
}: {
  lang: AppLanguage;
  children: React.ReactNode;
}) {
  return (
    <I18nContext.Provider value={{ lang, t: getTranslations(lang) }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
