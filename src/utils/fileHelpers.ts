export function formatBytes(bytes: number, decimals = 2): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(decimals))} ${sizes[i]}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadText(content: string, filename: string, mime = 'text/plain;charset=utf-8'): void {
  downloadBlob(new Blob([content], { type: mime }), filename);
}

export function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

export function loadImageFromUrl(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime = 'image/png',
  quality = 0.92
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to export image canvas'));
      },
      mime,
      quality
    );
  });
}

export function stripExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx > 0 ? name.slice(0, idx) : name;
}

export function getExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx > 0 ? name.slice(idx + 1).toLowerCase() : '';
}

export function detectMagicSignature(bytes: Uint8Array): { type: string; mime: string; ext: string } {
  const hex = Array.from(bytes.slice(0, 12))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join(' ')
    .toUpperCase();

  if (hex.startsWith('25 50 44 46')) return { type: 'PDF Document', mime: 'application/pdf', ext: 'pdf' };
  if (hex.startsWith('89 50 4E 47 0D 0A 1A 0A')) return { type: 'PNG Image', mime: 'image/png', ext: 'png' };
  if (hex.startsWith('FF D8 FF')) return { type: 'JPEG Image', mime: 'image/jpeg', ext: 'jpg' };
  if (hex.startsWith('47 49 46 38')) return { type: 'GIF Image', mime: 'image/gif', ext: 'gif' };
  if (hex.startsWith('52 49 46 46') && bytes[8] === 0x57 && bytes[9] === 0x45) {
    return { type: 'WebP Image', mime: 'image/webp', ext: 'webp' };
  }
  if (hex.startsWith('52 49 46 46') && bytes[8] === 0x57 && bytes[9] === 0x41) {
    return { type: 'WAV Audio', mime: 'audio/wav', ext: 'wav' };
  }
  if (hex.startsWith('50 4B 03 04')) return { type: 'ZIP / Office OOXML (.zip/.docx/.xlsx)', mime: 'application/zip', ext: 'zip' };
  if (hex.startsWith('1A 45 DF A3')) return { type: 'WebM / MKV Video', mime: 'video/webm', ext: 'webm' };
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    return { type: 'MP4 / M4A / MOV Container', mime: 'video/mp4', ext: 'mp4' };
  }
  if (hex.startsWith('49 44 33') || hex.startsWith('FF FB')) return { type: 'MP3 Audio', mime: 'audio/mpeg', ext: 'mp3' };
  if (hex.startsWith('4F 67 67 53')) return { type: 'OGG Media', mime: 'audio/ogg', ext: 'ogg' };
  if (hex.startsWith('1F 8B')) return { type: 'GZIP Compressed Archive', mime: 'application/gzip', ext: 'gz' };
  if (hex.startsWith('37 7A BC AF 27 1C')) return { type: '7-Zip Archive', mime: 'application/x-7z-compressed', ext: '7z' };
  return { type: 'Plain Text or Unknown Binary', mime: 'application/octet-stream', ext: 'bin' };
}
