import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api';
import { initLocale } from './i18n';
import './styles.css';

// O idioma vem antes de carregar as telas: assim nenhum texto é montado no idioma errado.
async function start() {
  try {
    initLocale((await api.app.settings()).locale);
  } catch {
    initLocale('pt-BR');
  }
  const { App } = await import('./App');
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void start();
