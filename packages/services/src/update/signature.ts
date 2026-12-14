/**
 * Assinatura das atualizações (Ed25519, node:crypto — sem dependências).
 *
 * O sha512 do latest.yml garante integridade (o arquivo baixado é o que o feed descreve), mas
 * não autenticidade: quem controlasse o feed poderia publicar outro instalador com outro hash.
 * Por isso o workflow de release assina { app, file, version, sha512 } com uma chave privada que
 * só existe nos Secrets do GitHub, e o app confere com a chave pública embutida no código.
 * A versão faz parte da mensagem: o instalador assinado de uma versão não vale para outra.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto';
import { createReadStream } from 'node:fs';

export const UPDATE_SIGNATURE_APP = 'yarg-career-studio';

export interface SignedUpdate {
  /** Nome do instalador no feed (ex.: YARG-Career-Studio-Setup-0.3.0-alpha.2.exe). */
  file: string;
  version: string;
  /** sha512 do instalador em base64 (o mesmo formato do latest.yml). */
  sha512: string;
}

/** Mensagem canônica assinada (ordem fixa de campos, sem espaços). */
export function signatureMessage(u: SignedUpdate): Buffer {
  return Buffer.from(JSON.stringify({ app: UPDATE_SIGNATURE_APP, file: u.file, version: u.version, sha512: u.sha512 }), 'utf8');
}

/** Chave pública Ed25519 em base64 (DER SPKI) → KeyObject. Retorna null se inválida. */
export function publicKeyFrom(b64: string): KeyObject | null {
  try {
    const key = createPublicKey({ key: Buffer.from(b64.trim(), 'base64'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ed25519' ? key : null;
  } catch {
    return null;
  }
}

export function signUpdate(privateKeyB64: string, u: SignedUpdate): string {
  const key = createPrivateKey({ key: Buffer.from(privateKeyB64.trim(), 'base64'), format: 'der', type: 'pkcs8' });
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('A chave de assinatura não é Ed25519.');
  return sign(null, signatureMessage(u), key).toString('base64');
}

export function verifyUpdateSignature(publicKeyB64: string, u: SignedUpdate, signatureB64: string): boolean {
  const key = publicKeyFrom(publicKeyB64);
  if (!key || !signatureB64) return false;
  try {
    return verify(null, signatureMessage(u), key, Buffer.from(signatureB64, 'base64'));
  } catch {
    return false;
  }
}

/** Gera um par novo (base64 DER): pública SPKI, privada PKCS#8. */
export function generateUpdateKeyPair(): { publicKey: string; privateKey: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64'),
    privateKey: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64'),
  };
}

/** sha512 de um arquivo, em base64 (lido em streaming: o instalador tem ~120 MB). */
export function sha512File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha512');
    createReadStream(path)
      .on('data', (c) => h.update(c))
      .on('error', reject)
      .on('end', () => resolve(h.digest('base64')));
  });
}

export type SignatureCheck = { ok: true } | { ok: false; reason: 'no-key' | 'no-signature' | 'hash-mismatch' | 'bad-signature' };

/**
 * Confere o arquivo baixado: o hash calculado precisa bater com o do feed E a assinatura
 * precisa valer para (arquivo, versão, hash). Qualquer falha bloqueia a instalação.
 */
export async function checkDownloadedUpdate(opts: {
  publicKey: string;
  filePath: string;
  file: string;
  version: string;
  expectedSha512: string;
  signature: string | undefined;
}): Promise<SignatureCheck> {
  if (!publicKeyFrom(opts.publicKey)) return { ok: false, reason: 'no-key' };
  if (!opts.signature) return { ok: false, reason: 'no-signature' };
  const actual = await sha512File(opts.filePath);
  if (actual !== opts.expectedSha512) return { ok: false, reason: 'hash-mismatch' };
  const valid = verifyUpdateSignature(opts.publicKey, { file: opts.file, version: opts.version, sha512: actual }, opts.signature);
  return valid ? { ok: true } : { ok: false, reason: 'bad-signature' };
}
