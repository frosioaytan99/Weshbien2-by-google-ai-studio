import crypto from 'crypto';
import {hashPassword, verifyPassword} from '../middleware/auth.ts';

export interface StoredTransferCodeEntry {
  hint: string;
  hash: string;
  used: boolean;
  usedAt: string | null;
}

export interface EncryptedVaultNote {
  salt: string;
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: string;
}

export interface ServerEncryptedBlob {
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: string;
}

export interface TransferVaultPayload {
  codes?: StoredTransferCodeEntry[];
  codesGeneratedAt?: string;
  /** Codes générés chiffrés avec la clé gérée par le site afin qu'il puisse y accéder pour assister un transfert */
  encryptedCodes?: ServerEncryptedBlob | null;
  /** Codes ou instructions personnalisés enregistrés pour être accessibles directement par le site lors d'un transfert */
  siteManagedCodesText?: ServerEncryptedBlob | null;
  /** Coffre personnel optionnel verrouillé par phrase secrète utilisateur */
  encryptedNote?: EncryptedVaultNote | null;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomSegment(length: number): string {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function generateTransferCodes(count = 6): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    codes.push(`WB2-${randomSegment(4)}-${randomSegment(4)}`);
  }
  return codes;
}

export function normalizeTransferCode(code: string): string {
  return code.trim().toUpperCase();
}

export function buildStoredTransferCodeEntry(
  plaintextCode: string,
): StoredTransferCodeEntry {
  const normalized = normalizeTransferCode(plaintextCode);
  const tail = normalized.slice(-4);
  return {
    hint: `WB2-••••-${tail}`,
    hash: hashPassword(normalized),
    used: false,
    usedAt: null,
  };
}

export function verifyTransferCodeEntry(
  candidateCode: string,
  storedHash: string,
): boolean {
  const normalized = normalizeTransferCode(candidateCode);
  if (normalized.length < 6) return false;
  return verifyPassword(normalized, storedHash);
}

function deriveMasterKeyBytes(masterSecret: string): Buffer {
  if (!masterSecret || masterSecret.trim().length < 16) {
    throw new Error('Clé maître de chiffrement invalide.');
  }
  return crypto.createHash('sha256').update(masterSecret, 'utf8').digest();
}

export function encryptWithMasterKey(
  plaintext: string,
  masterSecret: string,
): ServerEncryptedBlob {
  const key = deriveMasterKeyBytes(masterSecret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]).toString('base64');
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ciphertext,
    updatedAt: new Date().toISOString(),
  };
}

export function decryptWithMasterKey(
  encrypted: ServerEncryptedBlob,
  masterSecret: string,
): string {
  try {
    const key = deriveMasterKeyBytes(masterSecret);
    const iv = Buffer.from(encrypted.iv, 'hex');
    const tag = Buffer.from(encrypted.tag, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([
      decipher.update(Buffer.from(encrypted.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    return plain;
  } catch {
    throw new Error('Impossible de déchiffrer les données du coffre serveur.');
  }
}

export function encryptSecretVaultNote(
  note: string,
  passphrase: string,
): EncryptedVaultNote {
  if (passphrase.length < 6) {
    throw new Error(
      'La phrase secrète doit contenir au moins 6 caractères.',
    );
  }
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(passphrase, salt, 32);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(note, 'utf8'),
    cipher.final(),
  ]).toString('base64');
  const tag = cipher.getAuthTag();
  return {
    salt: salt.toString('hex'),
    iv: iv.toString('hex'),
    tag: tag.toString('hex'),
    ciphertext,
    updatedAt: new Date().toISOString(),
  };
}

export function decryptSecretVaultNote(
  encrypted: EncryptedVaultNote,
  passphrase: string,
): string {
  try {
    const salt = Buffer.from(encrypted.salt, 'hex');
    const iv = Buffer.from(encrypted.iv, 'hex');
    const tag = Buffer.from(encrypted.tag, 'hex');
    const key = crypto.scryptSync(passphrase, salt, 32);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([
      decipher.update(Buffer.from(encrypted.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
    return plain;
  } catch {
    throw new Error('Phrase secrète incorrecte pour ouvrir ce coffre.');
  }
}

export function parseTransferVaultPayload(
  rawValue?: string | null,
): TransferVaultPayload {
  if (!rawValue) return {};
  try {
    const parsed = JSON.parse(rawValue) as TransferVaultPayload;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function summarizeTransferVault(payload: TransferVaultPayload) {
  const codes = Array.isArray(payload.codes) ? payload.codes : [];
  const unused = codes.filter((c) => !c.used);
  return {
    codeCountRemaining: unused.length,
    totalCodes: codes.length,
    codesGeneratedAt: payload.codesGeneratedAt || null,
    maskedHints: codes.map((c) => ({
      hint: c.hint,
      used: Boolean(c.used),
      usedAt: c.usedAt || null,
    })),
    canSiteRevealCodes: Boolean(payload.encryptedCodes?.ciphertext),
    hasSiteManagedCodes: Boolean(payload.siteManagedCodesText?.ciphertext),
    siteManagedCodesUpdatedAt: payload.siteManagedCodesText?.updatedAt || null,
    hasSecretNote: Boolean(payload.encryptedNote?.ciphertext),
    secretNoteUpdatedAt: payload.encryptedNote?.updatedAt || null,
  };
}
