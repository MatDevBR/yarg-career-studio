/**
 * Normalização SOMENTE para busca e sugestão. Nunca usar o resultado no payload exportado:
 * o YARG compara Artist/Title/Charter de SongTuple de forma exata e case-sensitive.
 */
export function normalizeForSearch(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Chave casefold usada nas estatísticas da especificação (pares artista+título distintos). */
export function casefoldKey(value: string | null | undefined): string {
  return (value ?? '').toLowerCase();
}
