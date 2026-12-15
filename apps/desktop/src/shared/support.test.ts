import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SPONSOR_URL, SPONSOR_USER } from './support';

describe('link de apoio', () => {
  it('aponta para a página do GitHub Sponsors do usuário', () => {
    expect(SPONSOR_URL).toBe(`https://github.com/sponsors/${SPONSOR_USER}`);
  });

  it('o FUNDING.yml do repositório usa o mesmo usuário', () => {
    const funding = readFileSync(fileURLToPath(new URL('../../../../.github/FUNDING.yml', import.meta.url)), 'utf8');
    expect(funding.trim()).toBe(`github: ${SPONSOR_USER}`);
  });
});
