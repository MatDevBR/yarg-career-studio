/**
 * Chaves de API criptografadas com o safeStorage do Electron (DPAPI no Windows: só o usuário do
 * Windows que salvou consegue descriptografar). Arquivo: <userData>/secrets.bin, fora da pasta de
 * projetos e nunca incluído em exportações. Só o processo main lê; o renderer nunca vê a chave.
 */
import { safeStorage } from 'electron';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { SecretStore } from '@ycs/services';
import { tx } from '@ycs/core';

export class SafeStorageSecretStore implements SecretStore {
  constructor(private readonly file: string) {}

  available(): boolean {
    return safeStorage.isEncryptionAvailable();
  }

  private read(): Record<string, string> {
    if (!existsSync(this.file)) return {};
    try {
      return JSON.parse(readFileSync(this.file, 'utf8')) as Record<string, string>;
    } catch {
      return {};
    }
  }

  private write(map: Record<string, string>): void {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(map), { encoding: 'utf8', mode: 0o600 });
    renameSync(tmp, this.file);
  }

  async get(name: string): Promise<string | null> {
    if (!this.available()) return null;
    const enc = this.read()[name];
    if (!enc) return null;
    try {
      return safeStorage.decryptString(Buffer.from(enc, 'base64'));
    } catch {
      return null; // outro usuário/máquina: trata como ausente
    }
  }

  async set(name: string, value: string): Promise<void> {
    if (!this.available()) throw new Error(tx('Armazenamento seguro indisponível: a chave não foi salva.', 'Secure storage unavailable: the key was not saved.'));
    const map = this.read();
    map[name] = safeStorage.encryptString(value).toString('base64');
    this.write(map);
  }

  async delete(name: string): Promise<void> {
    const map = this.read();
    if (name in map) {
      delete map[name];
      this.write(map);
    }
  }
}
