import { tx } from '@ycs/core';
/**
 * Armazenamento de chaves de API. A implementação real (desktop) usa o safeStorage do Electron
 * (DPAPI no Windows) e fica no processo main. Este pacote só conhece a interface.
 */
export interface SecretStore {
  /** Criptografia do sistema disponível? Sem ela, o app recusa salvar chaves. */
  available(): boolean;
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
}

/** Só para testes: guarda em memória. */
export class MemorySecretStore implements SecretStore {
  private readonly map = new Map<string, string>();
  constructor(private readonly isAvailable = true) {}
  available() {
    return this.isAvailable;
  }
  async get(name: string) {
    return this.map.get(name) ?? null;
  }
  async set(name: string, value: string) {
    this.map.set(name, value);
  }
  async delete(name: string) {
    this.map.delete(name);
  }
}

/** Sem armazenamento seguro: nunca guarda nada. */
export class NoSecretStore implements SecretStore {
  available() {
    return false;
  }
  async get() {
    return null;
  }
  async set() {
    throw new Error(tx('Armazenamento seguro de chaves indisponível neste sistema.', 'Secure key storage is unavailable on this system.'));
  }
  async delete() {}
}

export const secretName = (provider: string) => `api-key:${provider}`;

export function keyHint(key: string): string {
  return `••••${key.slice(-4)}`;
}

/** Validação mínima de formato (sem rede). Não substitui o "Testar". */
export function checkKeyShape(key: string): string | null {
  const k = key.trim();
  if (k.length < 20) return tx('A chave parece curta demais.', 'The key looks too short.');
  if (/\s/.test(k)) return tx('A chave não pode conter espaços.', 'The key cannot contain spaces.');
  if (k.length > 400) return tx('A chave parece longa demais.', 'The key looks too long.');
  return null;
}
