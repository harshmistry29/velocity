/* 100% Local Web Crypto Helpers (PBKDF2 + AES-256-GCM, SHA, TOTP) */

const MAGIC_HEADER = 'VLC1';

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations = 150000): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt.slice(), iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptBytes(plainBytes: Uint8Array, passphrase: string): Promise<Uint8Array> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plainBytes.slice());
  const magic = new TextEncoder().encode(MAGIC_HEADER);
  const cipherArr = new Uint8Array(cipher);
  const packed = new Uint8Array(magic.length + salt.length + iv.length + cipherArr.length);
  packed.set(magic, 0);
  packed.set(salt, magic.length);
  packed.set(iv, magic.length + salt.length);
  packed.set(cipherArr, magic.length + salt.length + iv.length);
  return packed;
}

export async function decryptBytes(packed: Uint8Array, passphrase: string): Promise<Uint8Array> {
  const magic = new TextDecoder().decode(packed.slice(0, 4));
  if (magic !== MAGIC_HEADER) throw new Error('Invalid Velocity encrypted format');
  const salt = packed.slice(4, 20);
  const iv = packed.slice(20, 32);
  const cipher = packed.slice(32);
  const key = await deriveAesKey(passphrase, salt);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
  return new Uint8Array(plain);
}

export async function encryptString(text: string, passphrase: string): Promise<string> {
  const packed = await encryptBytes(new TextEncoder().encode(text), passphrase);
  return toBase64(packed);
}

export async function decryptString(b64: string, passphrase: string): Promise<string> {
  const plain = await decryptBytes(fromBase64(b64), passphrase);
  return new TextDecoder().decode(plain);
}

export async function sha256Hex(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const data = bytes instanceof Uint8Array ? bytes.slice() : bytes;
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha1Bytes(bytes: Uint8Array): Promise<Uint8Array> {
  const hash = await crypto.subtle.digest('SHA-1', bytes.slice());
  return new Uint8Array(hash);
}

/* Base32 decode + TOTP generator (RFC 6238) */
export async function generateTotp(secretBase32: string, stepSeconds = 30): Promise<{ code: string; remaining: number }> {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = secretBase32.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx >= 0) bits += idx.toString(2).padStart(5, '0');
  }
  const keyBytes = new Uint8Array(Math.floor(bits.length / 8));
  for (let i = 0; i < keyBytes.length; i++) {
    keyBytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  }
  const epoch = Math.floor(Date.now() / 1000);
  const counter = Math.floor(epoch / stepSeconds);
  const remaining = stepSeconds - (epoch % stepSeconds);

  const counterBuf = new ArrayBuffer(8);
  const view = new DataView(counterBuf);
  view.setUint32(0, Math.floor(counter / 0x100000000), false);
  view.setUint32(4, counter >>> 0, false);

  const hmacKey = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, counterBuf));
  const offset = sig[sig.length - 1] & 0x0f;
  const binCode =
    ((sig[offset] & 0x7f) << 24) |
    ((sig[offset + 1] & 0xff) << 16) |
    ((sig[offset + 2] & 0xff) << 8) |
    (sig[offset + 3] & 0xff);
  return { code: String(binCode % 1_000_000).padStart(6, '0'), remaining };
}

export function buildSelfDecryptingHtml(filename: string, encryptedB64: string): string {
  const safeName = filename.replace(/[<>"'&]/g, '_');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Encrypted File: ${safeName}</title>
<style>
body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#0f172a;color:#f1f5f9;display:grid;place-items:center;min-height:100vh;padding:16px}
.card{max-width:420px;width:100%;background:#1e293b;border:1px solid #334155;border-radius:18px;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,.4)}
h1{margin:0 0 8px;font-size:18px}p{margin:0 0 16px;font-size:13px;color:#94a3b8}
input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid #475569;background:#0f172a;color:#fff;margin-bottom:12px}
button{width:100%;padding:11px;border:0;border-radius:10px;background:#6366f1;color:#fff;font-weight:700;cursor:pointer}
.err{color:#f87171;font-size:12px;margin-top:8px}
</style>
</head>
<body>
<div class="card">
<h1>Encrypted File Bundle</h1>
<p>File: <strong>${safeName}</strong><br>Decrypted 100% locally in your browser using AES-256-GCM.</p>
<input id="pw" type="password" placeholder="Enter decryption password...">
<button onclick="unlock()">Decrypt & Download</button>
<div id="msg" class="err"></div>
</div>
<script>
const PAYLOAD = ${JSON.stringify(encryptedB64)};
const FILE_NAME = ${JSON.stringify(safeName)};
async function unlock(){
  const msg=document.getElementById('msg');msg.textContent='';
  try{
    const bin=atob(PAYLOAD),arr=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);
    const salt=arr.slice(4,20),iv=arr.slice(20,32),cipher=arr.slice(32);
    const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(document.getElementById('pw').value),'PBKDF2',false,['deriveKey']);
    const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:150000,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['decrypt']);
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv},key,cipher);
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([plain]));a.download=FILE_NAME;a.click();
  }catch(e){msg.textContent='Wrong password or corrupted bundle.';}
}
</script>
</body>
</html>`;
}
