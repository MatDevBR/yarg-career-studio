/**
 * Chave PÚBLICA Ed25519 (base64, DER SPKI) que valida as atualizações. Gerada por
 * `npm run release:keygen`, que grava a chave privada FORA do repositório; a privada vai só para o
 * secret YCS_UPDATE_SIGNING_KEY do GitHub Actions. Trocar esta chave faz as versões já instaladas
 * recusarem as próximas atualizações (elas só confiam na chave com que foram compiladas).
 */
export const UPDATE_PUBLIC_KEY = 'MCowBQYDK2VwAyEA29Sgn6nrMmwTdEq0i+BVEG0UKsgtqmSxprZ7baqcCH0=';
