import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {ICEBREAKER_LIBRARY} from '../src/data/icebreakers.ts';

test('La bibliothèque de questions brise-glace contient des questions en français', () => {
  assert.ok(ICEBREAKER_LIBRARY.length >= 6);
  for (const item of ICEBREAKER_LIBRARY) {
    assert.ok(item.title.length > 5);
    assert.ok(item.category.length > 2);
  }
});

test('Les fichiers PWA requis (icônes et manifeste Vite) sont présents', () => {
  const requiredPublic = [
    'public/icon.svg',
    'public/pwa-192x192.png',
    'public/pwa-512x512.png',
    'public/pwa-maskable-512x512.png',
    'public/apple-touch-icon.png',
  ];
  for (const rel of requiredPublic) {
    assert.ok(fs.existsSync(path.resolve(process.cwd(), rel)), `Manquant: ${rel}`);
  }
});

test('Les scripts SQL Supabase et politiques RLS couvrent les 16 tables demandées', () => {
  const schemaSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/schema.sql'),
    'utf8',
  );
  const rlsSql = fs.readFileSync(
    path.resolve(process.cwd(), 'supabase/rls.sql'),
    'utf8',
  );

  const tables = [
    'profiles',
    'friendships',
    'blocked_users',
    'conversations',
    'conversation_members',
    'messages',
    'posts',
    'comments',
    'reactions',
    'questions',
    'albums',
    'photos',
    'notifications',
    'reports',
    'moderation_results',
    'admin_logs',
  ];

  for (const table of tables) {
    assert.ok(
      schemaSql.includes(`CREATE TABLE IF NOT EXISTS public.${table}`),
      `Table absente du schéma SQL: ${table}`,
    );
    assert.ok(
      rlsSql.includes(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`),
      `RLS absent pour: ${table}`,
    );
  }
});

test('Le projet Android Kotlin Jetpack Compose possède son manifeste et son client API', () => {
  const androidFiles = [
    'android/settings.gradle.kts',
    'android/app/build.gradle.kts',
    'android/app/src/main/AndroidManifest.xml',
    'android/app/src/main/java/fr/weshbien2/app/MainActivity.kt',
    'android/app/src/main/java/fr/weshbien2/app/data/WeshbienApiClient.kt',
  ];
  for (const rel of androidFiles) {
    assert.ok(fs.existsSync(path.resolve(process.cwd(), rel)), `Manquant: ${rel}`);
  }
});

test('Le hachage scrypt, la signature de jeton HMAC et le filtrage de passwordHash fonctionnent correctement', async () => {
  const {
    hashPassword,
    verifyPassword,
    signSessionToken,
    verifySessionToken,
    sanitizeProfile,
  } = await import('../src/middleware/auth.ts');

  const hash = hashPassword('MotDePasseSecurise2026!');
  assert.ok(hash.includes(':'));
  assert.equal(verifyPassword('MotDePasseSecurise2026!', hash), true);
  assert.equal(verifyPassword('MauvaisMotDePasse', hash), false);

  const token = signSessionToken('local_123', 'test@weshbien2.fr');
  assert.ok(token.startsWith('wb2.'));
  const verified = verifySessionToken(token);
  assert.deepEqual(verified, {uid: 'local_123', email: 'test@weshbien2.fr'});
  assert.equal(verifySessionToken(`${token}tampered`), null);

  const safe = sanitizeProfile({
    id: 1,
    pseudo: 'camille',
    passwordHash: 'secret_hash',
  });
  assert.equal('passwordHash' in safe, false);
  assert.equal(safe.pseudo, 'camille');
});

test('Les jetons modérateur HMAC et la sanitisation SVG fonctionnent correctement', async () => {
  const {
    signModeratorToken,
    verifyModeratorToken,
    verifyPlaintextSecret,
  } = await import('../src/middleware/auth.ts');
  const {sanitizeSvgMarkup} = await import('../src/server/studio.ts');

  const modToken = signModeratorToken('local_admin_1');
  assert.ok(modToken.startsWith('wb2mod.'));
  assert.deepEqual(verifyModeratorToken(modToken), {uid: 'local_admin_1'});
  assert.equal(verifyModeratorToken(`${modToken}x`), null);

  assert.equal(verifyPlaintextSecret('MonCodeSecret!', 'MonCodeSecret!'), true);
  assert.equal(verifyPlaintextSecret('MauvaisCode', 'MonCodeSecret!'), false);

  const dirtySvg =
    '```svg\n<svg width="512" height="512"><script>alert(1)</script><rect width="100" height="100" onclick="evil()" fill="url(#g1)"/><a href="https://evil.example"><circle cx="50" cy="50" r="20"/></a></svg>\n```';
  const cleanSvg = sanitizeSvgMarkup(dirtySvg, 512, 512);
  assert.ok(cleanSvg);
  assert.equal(cleanSvg.includes('<script'), false);
  assert.equal(cleanSvg.includes('onclick'), false);
  assert.equal(cleanSvg.includes('https://evil.example'), false);
  assert.equal(cleanSvg.includes('url(#g1)'), true);
  assert.equal(cleanSvg.includes('xmlns="http://www.w3.org/2000/svg"'), true);
});

test('Le coffre secret de transfert génère des codes à usage unique et chiffre/déchiffre les notes AES-256-GCM', async () => {
  const {
    generateTransferCodes,
    buildStoredTransferCodeEntry,
    verifyTransferCodeEntry,
    encryptSecretVaultNote,
    decryptSecretVaultNote,
    summarizeTransferVault,
  } = await import('../src/server/transferVault.ts');

  const codes = generateTransferCodes(6);
  assert.equal(codes.length, 6);
  for (const code of codes) {
    assert.match(code, /^WB2-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  }

  const stored = buildStoredTransferCodeEntry(codes[0]);
  assert.equal(stored.used, false);
  assert.equal(stored.hint.startsWith('WB2-••••-'), true);
  assert.equal(verifyTransferCodeEntry(codes[0].toLowerCase(), stored.hash), true);
  assert.equal(verifyTransferCodeEntry('WB2-FAKE-0000', stored.hash), false);

  const encrypted = encryptSecretVaultNote(
    'Codes secours : ABC-123-XYZ',
    'MaPhraseSecrete2026',
  );
  assert.notEqual(encrypted.ciphertext, 'Codes secours : ABC-123-XYZ');
  assert.equal(
    decryptSecretVaultNote(encrypted, 'MaPhraseSecrete2026'),
    'Codes secours : ABC-123-XYZ',
  );
  assert.throws(() => decryptSecretVaultNote(encrypted, 'MauvaisePhrase'));

  const summary = summarizeTransferVault({
    codes: [stored, {...stored, used: true}],
    encryptedNote: encrypted,
  });
  assert.equal(summary.codeCountRemaining, 1);
  assert.equal(summary.totalCodes, 2);
  assert.equal(summary.hasSecretNote, true);
});

test('Le chiffrement serveur du coffre de transfert et le filtrage anti-SSRF du Studio sont opérationnels', async () => {
  const {encryptWithMasterKey, decryptWithMasterKey} = await import(
    '../src/server/transferVault.ts'
  );
  const {validateSafeRemoteImageUrl, isDisallowedIpAddress} = await import(
    '../src/server/studio.ts'
  );

  const masterSecret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const encrypted = encryptWithMasterKey('WB2-ABCD-EFGH\nWB2-JKLM-NPQR', masterSecret);
  assert.notEqual(encrypted.ciphertext, 'WB2-ABCD-EFGH\nWB2-JKLM-NPQR');
  assert.equal(
    decryptWithMasterKey(encrypted, masterSecret),
    'WB2-ABCD-EFGH\nWB2-JKLM-NPQR',
  );
  assert.throws(() =>
    decryptWithMasterKey(encrypted, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'),
  );

  assert.equal(
    validateSafeRemoteImageUrl('https://perchance.org/natsevknzt').hostname,
    'perchance.org',
  );
  assert.throws(() => validateSafeRemoteImageUrl('http://perchance.org/test.png'));
  assert.throws(() => validateSafeRemoteImageUrl('https://localhost/secret.png'));
  assert.throws(() => validateSafeRemoteImageUrl('https://169.254.169.254/latest'));
  assert.throws(() => validateSafeRemoteImageUrl('https://user:pass@example.com/a.png'));

  assert.equal(isDisallowedIpAddress('127.0.0.1'), true);
  assert.equal(isDisallowedIpAddress('10.0.0.5'), true);
  assert.equal(isDisallowedIpAddress('192.168.1.10'), true);
  assert.equal(isDisallowedIpAddress('169.254.169.254'), true);
  assert.equal(isDisallowedIpAddress('::1'), true);
  assert.equal(isDisallowedIpAddress('8.8.8.8'), false);
});

test('La détection des notes vocales distingue correctement audio et photos', async () => {
  const {isAudioAttachmentUrl} = await import('../src/lib/clipboardFallback.ts');
  assert.equal(isAudioAttachmentUrl('/uploads/voice-abc.webm'), true);
  assert.equal(isAudioAttachmentUrl('/uploads/voice-abc.ogg?t=1'), true);
  assert.equal(isAudioAttachmentUrl('/uploads/voice-abc.m4a'), true);
  assert.equal(isAudioAttachmentUrl('/uploads/voice-abc.mp3'), true);
  assert.equal(isAudioAttachmentUrl('/uploads/photo-abc.jpg'), false);
  assert.equal(isAudioAttachmentUrl('/uploads/photo-abc.webp'), false);
  assert.equal(isAudioAttachmentUrl(''), false);
});

