import { existsSync } from 'node:fs';
import { configDefaults, defineConfig } from 'vitest/config';

/**
 * Testes que dependem das fixtures reais (privadas, não versionadas: fixtures/). Sem elas — no
 * GitHub Actions, por exemplo — esses arquivos ficam de fora e o resto da suíte roda normalmente.
 * YCS_NO_FIXTURES=1 simula a ausência localmente.
 */
const FIXTURE_TESTS = [
  'packages/core/src/ai/ai.test.ts',
  'packages/core/src/career/career.test.ts',
  'packages/core/src/career/regression.test.ts',
  'packages/core/src/library/library.test.ts',
  'packages/core/src/preset/preset.test.ts',
  'packages/core/src/resolver/resolver.test.ts',
  'packages/services/src/ai/ai.test.ts',
  'packages/services/src/ai/chat.test.ts',
  'packages/services/src/studio.test.ts',
];
const hasFixtures = existsSync(new URL('./fixtures/TOP-final.preset', import.meta.url)) && process.env['YCS_NO_FIXTURES'] !== '1';
if (!hasFixtures) console.warn(`[vitest] fixtures/ ausente: ${FIXTURE_TESTS.length} arquivos de teste que dependem dela foram pulados.`);

export default defineConfig({
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/desktop/src/**/*.test.ts', 'scripts/**/*.test.ts'],
    exclude: [...configDefaults.exclude, ...(hasFixtures ? [] : FIXTURE_TESTS)],
    testTimeout: 20000,
  },
});
