/**
 * Idioma das mensagens geradas fora da UI (validação, erros, prompts de IA).
 * O app tem um único usuário por processo: o idioma é global, definido pelo Studio ao abrir
 * e quando o usuário troca nas Configurações. Padrão: português do Brasil.
 */
export type Locale = 'pt-BR' | 'en';

export const LOCALES: readonly Locale[] = ['pt-BR', 'en'];

let current: Locale = 'pt-BR';

export function isLocale(v: unknown): v is Locale {
  return v === 'pt-BR' || v === 'en';
}

export function setLocale(locale: Locale): void {
  if (!isLocale(locale)) throw new Error(`Unsupported locale: ${String(locale)}`);
  current = locale;
}

export function getLocale(): Locale {
  return current;
}

/** Escolhe o texto do idioma atual. Os dois textos ficam lado a lado no código que gera a mensagem. */
export function tx(pt: string, en: string): string {
  return current === 'en' ? en : pt;
}

/** Idioma do sistema (ex.: "pt-BR", "pt", "en-US") → idioma suportado. */
export function localeFromSystem(tag: string | null | undefined): Locale {
  return /^pt\b/i.test(String(tag ?? '')) ? 'pt-BR' : 'en';
}

/** Padrão do campo "idioma dos textos da IA" para cada idioma do app. */
export const AI_LANGUAGE_DEFAULT: Readonly<Record<Locale, string>> = {
  'pt-BR': 'português do Brasil',
  en: 'English',
};
