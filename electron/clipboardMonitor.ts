/**
 * Background OS Clipboard Monitor Daemon modeled directly on CopyQ (hluk/CopyQ):
 * - Polls Electron clipboard in the main process so copies made in ANY app
 *   (Chrome, VS Code, Terminal, etc.) are captured even when OmniCapture is hidden.
 * - Filters out password manager / concealed items using CopyQ's exact MIME hints:
 *     - x-kde-passwordManagerHint ("secret")  [Linux KeePassXC / KWallet / Bitwarden]
 *     - application/x-nspasteboard-concealed-type
 *     - Clipboard Viewer Ignore / ExcludeClipboardContentFromMonitorProcessing
 *     - application/x-copyq-secret / application/x-copyq-hidden
 * - Deduplicates via SHA-256 hash and suppresses OmniCapture's own writes
 *   (matching CopyQ's anySessionOwnsClipboardData / Flameshot's m_clipboardSignalBlocked).
 */
import crypto from 'crypto';

export interface ClipboardSnapshotItem {
  contentType: 'text' | 'html' | 'image';
  textContent: string;
  htmlContent?: string;
  imageDataUrl?: string;
  hash: string;
}

export interface MinimalClipboardItemLike {
  types: readonly string[];
  getType: (type: string) => Promise<unknown>;
}

export interface MinimalElectronClipboard {
  readText: () => string | Promise<string>;
  read?: () => Promise<MinimalClipboardItemLike[]>;
  write?: (data: unknown[]) => Promise<void>;
  writeText?: (text: string) => void | Promise<void>;
  has?: (mimeType: string) => Promise<boolean>;
  readHTML?: () => string;
  readImage?: () => {
    isEmpty: () => boolean;
    toPNG: () => Buffer;
    getSize: () => { width: number; height: number };
  };
  availableFormats?: () => string[];
  readBuffer?: (format: string) => Buffer;
}

export const SECRET_CLIPBOARD_FORMATS = new Set([
  'application/x-nspasteboard-concealed-type',
  'application/x-copyq-secret',
  'application/x-copyq-hidden',
  'clipboard viewer ignore',
  'excludeclipboardcontentfrommonitorprocessing',
]);

/** Checks CopyQ's exact secret/concealed MIME markers before ingesting clipboard data. */
export function isClipboardPayloadSecret(
  formats: readonly string[],
  readBuffer?: (format: string) => Buffer,
): boolean {
  for (const rawFmt of formats) {
    const lower = rawFmt.trim().toLowerCase();
    if (SECRET_CLIPBOARD_FORMATS.has(lower)) {
      return true;
    }
    if (lower === 'x-kde-passwordmanagerhint') {
      if (!readBuffer) return true;
      try {
        const val = readBuffer(rawFmt).toString('utf8').trim().toLowerCase();
        if (!val || val === 'secret') return true;
      } catch {
        return true;
      }
    }
  }
  return false;
}

export function computeClipboardHash(kind: string, payload: string | Buffer): string {
  return crypto.createHash('sha256').update(kind).update(':').update(payload).digest('hex');
}

function readPngDimensionsFromBuffer(buf: Buffer): { width: number; height: number } {
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  return { width: 0, height: 0 };
}

async function blobLikeToBuffer(val: unknown): Promise<Buffer | null> {
  if (!val) return null;
  if (Buffer.isBuffer(val)) return val;
  if (typeof val === 'string') return Buffer.from(val, 'utf8');
  if (typeof val === 'object' && 'arrayBuffer' in val && typeof (val as { arrayBuffer: unknown }).arrayBuffer === 'function') {
    const ab = await (val as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer();
    return Buffer.from(ab);
  }
  return null;
}

/**
 * Supports both Electron 45+ W3C async clipboard API (`read()` / `readText(): Promise<string>`)
 * and legacy synchronous clipboard objects used in older Electron builds and unit tests.
 */
export async function readSafeClipboardSnapshotAsync(
  clipboard: MinimalElectronClipboard,
  maxImageBytes = 4 * 1024 * 1024,
): Promise<{ secret: true } | { item: ClipboardSnapshotItem | null }> {
  // 1. Electron 45+ W3C async ClipboardItem path
  if (typeof clipboard.read === 'function') {
    try {
      const items = await clipboard.read();
      if (!Array.isArray(items) || items.length === 0) {
        return { item: null };
      }
      const entry = items[0];
      const types = Array.isArray(entry?.types) ? entry.types : [];
      for (const rawType of types) {
        const lower = rawType.trim().toLowerCase();
        if (SECRET_CLIPBOARD_FORMATS.has(lower)) {
          return { secret: true };
        }
        if (lower === 'x-kde-passwordmanagerhint') {
          try {
            const buf = await blobLikeToBuffer(await entry.getType(rawType));
            const val = buf ? buf.toString('utf8').trim().toLowerCase() : '';
            if (!val || val === 'secret') return { secret: true };
          } catch {
            return { secret: true };
          }
        }
      }

      const textType = types.find((t) => t.toLowerCase() === 'text/plain');
      const htmlType = types.find((t) => t.toLowerCase() === 'text/html');
      const pngType = types.find((t) => t.toLowerCase() === 'image/png');

      let text = '';
      if (textType) {
        const buf = await blobLikeToBuffer(await entry.getType(textType));
        text = (buf?.toString('utf8') ?? '').replace(/\r\n/g, '\n');
      } else {
        const rawText = await Promise.resolve(clipboard.readText?.() ?? '');
        text = typeof rawText === 'string' ? rawText.replace(/\r\n/g, '\n') : '';
      }

      let html = '';
      if (htmlType) {
        const buf = await blobLikeToBuffer(await entry.getType(htmlType));
        html = buf?.toString('utf8') ?? '';
      }

      if (text.trim().length > 0) {
        return {
          item: {
            contentType: html.trim().length > 0 && /<[a-z][\s\S]*>/i.test(html) ? 'html' : 'text',
            textContent: text,
            htmlContent: html.trim().length > 0 ? html : undefined,
            hash: computeClipboardHash('text', text),
          },
        };
      }

      if (pngType) {
        const png = await blobLikeToBuffer(await entry.getType(pngType));
        if (png && png.length > 0 && png.length <= maxImageBytes) {
          const size = readPngDimensionsFromBuffer(png);
          return {
            item: {
              contentType: 'image',
              textContent: size.width > 0 ? `Image ${size.width}×${size.height}` : 'Clipboard Image',
              imageDataUrl: `data:image/png;base64,${png.toString('base64')}`,
              hash: computeClipboardHash('image', png),
            },
          };
        }
      }

      return { item: null };
    } catch {
      // Fall through to safe readText() below
    }
  }

  // 2. Fallback: await readText() safely (never throws if readText returns a Promise)
  if (typeof clipboard.availableFormats === 'function') {
    const formats = clipboard.availableFormats() ?? [];
    if (isClipboardPayloadSecret(formats, clipboard.readBuffer)) {
      return { secret: true };
    }
  }

  const rawText = await Promise.resolve(clipboard.readText?.() ?? '').catch(() => '');
  const text = typeof rawText === 'string' ? rawText.replace(/\r\n/g, '\n') : '';
  const html = typeof clipboard.readHTML === 'function' ? clipboard.readHTML() || '' : '';

  if (text.trim().length > 0) {
    return {
      item: {
        contentType: html.trim().length > 0 && /<[a-z][\s\S]*>/i.test(html) ? 'html' : 'text',
        textContent: text,
        htmlContent: html.trim().length > 0 ? html : undefined,
        hash: computeClipboardHash('text', text),
      },
    };
  }

  if (typeof clipboard.readImage === 'function') {
    try {
      const img = clipboard.readImage();
      if (img && !img.isEmpty()) {
        const png = img.toPNG();
        if (png.length > 0 && png.length <= maxImageBytes) {
          const size = img.getSize();
          return {
            item: {
              contentType: 'image',
              textContent: `Image ${size.width}×${size.height}`,
              imageDataUrl: `data:image/png;base64,${png.toString('base64')}`,
              hash: computeClipboardHash('image', png),
            },
          };
        }
      }
    } catch {
      // Ignore transient clipboard read errors on Wayland
    }
  }

  return { item: null };
}

/** Synchronous snapshot helper for legacy clipboards and unit tests. */
export function readSafeClipboardSnapshot(
  clipboard: MinimalElectronClipboard,
  maxImageBytes = 4 * 1024 * 1024,
): { secret: true } | { item: ClipboardSnapshotItem | null } {
  const formats = clipboard.availableFormats?.() ?? [];
  if (isClipboardPayloadSecret(formats, clipboard.readBuffer)) {
    return { secret: true };
  }

  const maybeText = clipboard.readText?.();
  const text = typeof maybeText === 'string' ? maybeText.replace(/\r\n/g, '\n') : '';
  const html = typeof clipboard.readHTML === 'function' ? clipboard.readHTML() || '' : '';

  if (text.trim().length > 0) {
    return {
      item: {
        contentType: html.trim().length > 0 && /<[a-z][\s\S]*>/i.test(html) ? 'html' : 'text',
        textContent: text,
        htmlContent: html.trim().length > 0 ? html : undefined,
        hash: computeClipboardHash('text', text),
      },
    };
  }

  if (typeof clipboard.readImage === 'function') {
    try {
      const img = clipboard.readImage();
      if (img && !img.isEmpty()) {
        const png = img.toPNG();
        if (png.length > 0 && png.length <= maxImageBytes) {
          const size = img.getSize();
          return {
            item: {
              contentType: 'image',
              textContent: `Image ${size.width}×${size.height}`,
              imageDataUrl: `data:image/png;base64,${png.toString('base64')}`,
              hash: computeClipboardHash('image', png),
            },
          };
        }
      }
    } catch {
      // Ignore transient clipboard read errors on Wayland
    }
  }

  return { item: null };
}

export interface RecentTrayClip {
  id: string;
  label: string;
  textContent: string;
  imageDataUrl?: string;
}

export class ClipboardMonitorDaemon {
  private timer: NodeJS.Timeout | null = null;
  private lastHash = '';
  private suppressedHashes = new Set<string>();
  private paused = false;
  private busy = false;
  private recentClips: RecentTrayClip[] = [];

  constructor(
    private readonly clipboard: MinimalElectronClipboard,
    private readonly onCapture: (item: ClipboardSnapshotItem) => Promise<{ id?: string; skipped?: boolean; deduplicated?: boolean } | null>,
    private readonly onRecentChanged?: (clips: RecentTrayClip[]) => void,
    private readonly pollIntervalMs = 1250,
  ) {}

  isPaused(): boolean {
    return this.paused;
  }

  setPaused(nextPaused: boolean): void {
    this.paused = nextPaused;
  }

  getRecentClips(): RecentTrayClip[] {
    return this.recentClips;
  }

  setRecentClips(clips: RecentTrayClip[]): void {
    this.recentClips = clips.slice(0, 8);
    this.onRecentChanged?.(this.recentClips);
  }

  /** Suppress the next poll match for data OmniCapture itself just wrote to the OS clipboard. */
  markSelfWrite(kind: 'text' | 'image', payload: string | Buffer): void {
    const h = computeClipboardHash(kind, payload);
    this.suppressedHashes.add(h);
    this.lastHash = h;
    if (this.suppressedHashes.size > 16) {
      const oldest = this.suppressedHashes.values().next().value;
      if (oldest) this.suppressedHashes.delete(oldest);
    }
  }

  start(): void {
    if (this.timer) return;
    // Seed initial hash asynchronously so Electron 45+ async clipboard never crashes startup
    void readSafeClipboardSnapshotAsync(this.clipboard)
      .then((seed) => {
        if ('item' in seed && seed.item && !this.lastHash) {
          this.lastHash = seed.item.hash;
        }
      })
      .catch(() => {
        // Never allow clipboard read errors to prevent the app from launching
      });
    this.timer = setInterval(() => {
      void this.pollOnce();
    }, this.pollIntervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async pollOnce(): Promise<void> {
    if (this.paused || this.busy) return;
    this.busy = true;
    try {
      const snap = await readSafeClipboardSnapshotAsync(this.clipboard);
      if ('secret' in snap) return;
      const item = snap.item;
      if (!item || item.hash === this.lastHash) return;
      this.lastHash = item.hash;
      if (this.suppressedHashes.has(item.hash)) {
        this.suppressedHashes.delete(item.hash);
        return;
      }

      const saved = await this.onCapture(item);
      if (saved && !saved.skipped && saved.id) {
        const labelSource = item.contentType === 'image' ? item.textContent : item.textContent.replace(/\s+/g, ' ').trim();
        const label = labelSource.length > 42 ? `${labelSource.slice(0, 42)}…` : labelSource;
        const entry: RecentTrayClip = {
          id: saved.id,
          label: label || 'Clipboard item',
          textContent: item.textContent,
          imageDataUrl: item.imageDataUrl,
        };
        this.recentClips = [entry, ...this.recentClips.filter((c) => c.id !== entry.id)].slice(0, 8);
        this.onRecentChanged?.(this.recentClips);
      }
    } catch {
      // Transient IPC/clipboard hiccups should never crash the daemon
    } finally {
      this.busy = false;
    }
  }
}
