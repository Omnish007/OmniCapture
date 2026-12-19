/**
 * Linux PipeWire / PulseAudio Audio Device Discovery & System Monitor Recorder.
 * Modeled on Kooha (SeaDve/Kooha src/device.rs + src/pipeline.rs) and Kazam:
 * - Discovers Audio/Sink devices via `pw-dump` JSON and derives `<node.name>.monitor`
 *   for desktop/system audio capture (since Electron's `loopback` audio is Windows-only).
 * - Captures desktop audio cleanly via `ffmpeg -f pulse -i <monitor> -c:a libopus`
 *   and finalizes the Ogg/Opus container gracefully on stop (`SIGINT` / `q`).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile, spawn, type ChildProcess } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export interface LinuxAudioDevice {
  id: number;
  name: string;
  description: string;
  kind: 'sink' | 'source';
  monitorSource?: string;
}

export interface LinuxAudioInventory {
  sinks: LinuxAudioDevice[];
  sources: LinuxAudioDevice[];
  defaultSinkMonitor: string | null;
  defaultSource: string | null;
  systemAudioAvailable: boolean;
}

export function parsePwDumpAudioDevices(rawJson: string): LinuxAudioInventory {
  const sinks: LinuxAudioDevice[] = [];
  const sources: LinuxAudioDevice[] = [];

  try {
    const objs = JSON.parse(rawJson) as Array<{
      id?: number;
      type?: string;
      info?: { props?: Record<string, unknown> };
    }>;

    if (Array.isArray(objs)) {
      for (const obj of objs) {
        if (obj?.type !== 'PipeWire:Interface:Node') continue;
        const props = obj.info?.props;
        if (!props) continue;
        const mediaClass = String(props['media.class'] || '');
        const nodeName = String(props['node.name'] || '').trim();
        const desc = String(props['node.description'] || props['node.nick'] || nodeName).trim();
        if (!nodeName) continue;

        if (mediaClass === 'Audio/Sink') {
          sinks.push({
            id: Number(obj.id ?? 0),
            name: nodeName,
            description: desc,
            kind: 'sink',
            monitorSource: `${nodeName}.monitor`,
          });
        } else if (mediaClass === 'Audio/Source') {
          sources.push({
            id: Number(obj.id ?? 0),
            name: nodeName,
            description: desc,
            kind: 'source',
          });
        }
      }
    }
  } catch {
    // Return empty inventory if JSON cannot be parsed
  }

  const defaultSinkMonitor = sinks[0]?.monitorSource ?? null;
  const defaultSource = sources[0]?.name ?? null;
  return {
    sinks,
    sources,
    defaultSinkMonitor,
    defaultSource,
    systemAudioAvailable: Boolean(defaultSinkMonitor),
  };
}

export async function discoverLinuxAudioDevices(): Promise<LinuxAudioInventory> {
  if (process.platform !== 'linux') {
    return { sinks: [], sources: [], defaultSinkMonitor: null, defaultSource: null, systemAudioAvailable: false };
  }
  try {
    const { stdout } = await execFileAsync('pw-dump', [], { timeout: 3000, maxBuffer: 8 * 1024 * 1024 });
    return parsePwDumpAudioDevices(stdout);
  } catch {
    return { sinks: [], sources: [], defaultSinkMonitor: null, defaultSource: null, systemAudioAvailable: false };
  }
}

function getFfmpegPath(): string {
  return fs.existsSync('/usr/bin/ffmpeg') ? '/usr/bin/ffmpeg' : 'ffmpeg';
}

export interface SystemAudioRecordingStopResult {
  ok: boolean;
  dataUrl?: string;
  mimeType?: string;
  sizeBytes?: number;
  error?: string;
}

export class LinuxSystemAudioRecorder {
  private proc: ChildProcess | null = null;
  private outPath: string | null = null;
  private activeSource: string | null = null;

  isRecording(): boolean {
    return this.proc !== null;
  }

  getActiveSource(): string | null {
    return this.activeSource;
  }

  async start(preferredMonitorSource?: string): Promise<{ ok: true; source: string } | { ok: false; error: string }> {
    if (this.proc) {
      return { ok: false, error: 'System audio capture is already running.' };
    }
    const inventory = await discoverLinuxAudioDevices();
    const source = preferredMonitorSource?.trim() || inventory.defaultSinkMonitor;
    if (!source) {
      return { ok: false, error: 'No PipeWire/PulseAudio monitor sink detected for system audio.' };
    }

    const tmpFile = path.join(os.tmpdir(), `omnicap-sysaudio-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.ogg`);
    const args = [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'pulse',
      '-i',
      source,
      '-ac',
      '2',
      '-ar',
      '48000',
      '-c:a',
      'libopus',
      '-b:a',
      '96k',
      tmpFile,
    ];

    try {
      const child = spawn(getFfmpegPath(), args, { stdio: ['pipe', 'ignore', 'pipe'] });
      let stderrBuf = '';
      child.stderr?.on('data', (chunk) => {
        stderrBuf += String(chunk);
      });

      const started = await new Promise<{ ok: boolean; error?: string }>((resolve) => {
        let settled = false;
        const finish = (res: { ok: boolean; error?: string }) => {
          if (settled) return;
          settled = true;
          resolve(res);
        };
        const timer = setTimeout(() => finish({ ok: true }), 260);
        child.once('error', (err) => {
          clearTimeout(timer);
          finish({ ok: false, error: err.message });
        });
        child.once('exit', (code) => {
          clearTimeout(timer);
          if (code !== 0) {
            finish({ ok: false, error: stderrBuf.trim() || `ffmpeg exited with code ${String(code)}` });
          } else {
            finish({ ok: true });
          }
        });
      });

      if (!started.ok) {
        try { fs.unlinkSync(tmpFile); } catch { /* noop */ }
        return { ok: false, error: started.error || 'Failed to start system audio monitor.' };
      }

      this.proc = child;
      this.outPath = tmpFile;
      this.activeSource = source;
      return { ok: true, source };
    } catch (err) {
      try { fs.unlinkSync(tmpFile); } catch { /* noop */ }
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async stop(discard = false): Promise<SystemAudioRecordingStopResult> {
    const proc = this.proc;
    const outPath = this.outPath;
    this.proc = null;
    this.outPath = null;
    this.activeSource = null;

    if (!proc || !outPath) {
      return { ok: false, error: 'No active system audio recording.' };
    }

    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      const killer = setTimeout(() => {
        try { proc.kill('SIGKILL'); } catch { /* noop */ }
        finish();
      }, 2500);
      proc.once('exit', () => {
        clearTimeout(killer);
        finish();
      });
      try {
        proc.stdin?.write('q\n');
        proc.stdin?.end();
      } catch {
        try { proc.kill('SIGINT'); } catch { /* noop */ }
      }
    });

    try {
      if (discard || !fs.existsSync(outPath)) {
        try { fs.unlinkSync(outPath); } catch { /* noop */ }
        return { ok: true, sizeBytes: 0 };
      }
      const buf = fs.readFileSync(outPath);
      try { fs.unlinkSync(outPath); } catch { /* noop */ }
      if (buf.length < 128) {
        return { ok: false, error: 'Captured system audio stream was empty.' };
      }
      return {
        ok: true,
        dataUrl: `data:audio/ogg;base64,${buf.toString('base64')}`,
        mimeType: 'audio/ogg',
        sizeBytes: buf.length,
      };
    } catch (err) {
      try { fs.unlinkSync(outPath); } catch { /* noop */ }
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }
}
