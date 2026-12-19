const MAX_BLOB_CACHE = 24;
const pngBlobCache = new Map<string, Blob>();

function rememberPngBlob(key: string, blob: Blob): void {
  if (pngBlobCache.has(key)) {
    pngBlobCache.delete(key);
  } else if (pngBlobCache.size >= MAX_BLOB_CACHE) {
    const oldest = pngBlobCache.keys().next().value;
    if (oldest) pngBlobCache.delete(oldest);
  }
  pngBlobCache.set(key, blob);
}

export function clearClipboardBlobCache(): void {
  pngBlobCache.clear();
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Failed to encode canvas to PNG blob.'));
    }, 'image/png');
  });
}

async function ensurePngBlob(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob;
  // Chromium ClipboardItem.write() rejects image/webp and image/jpeg; convert cleanly to PNG.
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    try {
      const c = document.createElement('canvas');
      c.width = bitmap.width;
      c.height = bitmap.height;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      ctx.drawImage(bitmap, 0, 0);
      return await canvasToPngBlob(c);
    } finally {
      bitmap.close?.();
    }
  }
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode image for clipboard.'));
      el.src = objectUrl;
    });
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0);
    return await canvasToPngBlob(c);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function copyPngBlobToClipboard(blobPromise: Promise<Blob>): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard || !('write' in navigator.clipboard) || typeof ClipboardItem === 'undefined') {
    return false;
  }
  try {
    // Pass Promise<Blob> directly so browser preserves user-gesture activation immediately
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })]);
    return true;
  } catch {
    try {
      const resolved = await blobPromise;
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': resolved })]);
      return true;
    } catch {
      return false;
    }
  }
}

export async function copyCanvasToClipboard(canvas: HTMLCanvasElement, cacheKey?: string): Promise<boolean> {
  const blobPromise = canvasToPngBlob(canvas).then((blob) => {
    if (cacheKey) rememberPngBlob(cacheKey, blob);
    return blob;
  });
  return copyPngBlobToClipboard(blobPromise);
}

export async function copyImageUrlToClipboard(url: string): Promise<boolean> {
  const cached = pngBlobCache.get(url);
  if (cached) {
    // Touch LRU position
    rememberPngBlob(url, cached);
    return copyPngBlobToClipboard(Promise.resolve(cached));
  }

  const blobPromise = (async () => {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const raw = await resp.blob();
    const png = await ensurePngBlob(raw);
    rememberPngBlob(url, png);
    return png;
  })();

  return copyPngBlobToClipboard(blobPromise);
}

export function primeClipboardBlobCache(url: string, blob: Blob): void {
  if (blob.type === 'image/png') {
    rememberPngBlob(url, blob);
  }
}
