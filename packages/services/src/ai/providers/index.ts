import { AnthropicTextProvider } from './anthropic.ts';
import { GeminiImageProvider, GeminiTextProvider } from './gemini.ts';
import { OpenAIImageProvider, OpenAITextProvider } from './openai.ts';
import type { ImageProvider, ImageProviderId, TextProvider, TextProviderId } from './types.ts';

export * from './types.ts';
export { FakeImageProvider, FakeTextProvider, gradientPng } from './fake.ts';

/** Fábrica dos provedores reais. Injetável para testes (ProviderFactory). */
export interface ProviderFactory {
  text(id: TextProviderId, apiKey: string): TextProvider;
  image(id: ImageProviderId, apiKey: string): ImageProvider;
}

export const realProviders: ProviderFactory = {
  text(id, apiKey) {
    switch (id) {
      case 'anthropic':
        return new AnthropicTextProvider(apiKey);
      case 'openai':
        return new OpenAITextProvider(apiKey);
      case 'gemini':
        return new GeminiTextProvider(apiKey);
    }
  },
  image(id, apiKey) {
    switch (id) {
      case 'openai':
        return new OpenAIImageProvider(apiKey);
      case 'gemini':
        return new GeminiImageProvider(apiKey);
    }
  },
};
