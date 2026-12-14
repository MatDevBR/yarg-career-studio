/**
 * Idioma da interface. Cada texto fica no código como par tx('português', 'English'): o
 * compilador exige as duas versões em toda chamada. O idioma é lido do main antes de o app
 * ser carregado (main.tsx) e trocar de idioma recarrega a janela, então ele não muda em execução.
 */
export type Locale = 'pt-BR' | 'en';

let current: Locale = 'pt-BR';

export function initLocale(locale: Locale): void {
  current = locale === 'en' ? 'en' : 'pt-BR';
  document.documentElement.lang = current;
}

export function locale(): Locale {
  return current;
}

export function tx(pt: string, en: string): string {
  return current === 'en' ? en : pt;
}

export function fmtNumber(n: number, options?: Intl.NumberFormatOptions): string {
  return n.toLocaleString(current, options);
}
