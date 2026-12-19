import fs from 'fs';
import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export interface LinuxPortalCapabilities {
  sessionType: 'wayland' | 'x11' | 'unknown';
  desktopEnvironment: string;
  appIndicatorLikely: boolean;
  globalShortcutsSupported: boolean;
  screenshotPortalLikely: boolean;
  screenCastPortalLikely: boolean;
  pipewireAvailable: boolean;
}

let cachedCapabilities: { value: LinuxPortalCapabilities; cachedAt: number } | null = null;
const CAPABILITIES_TTL_MS = 5 * 60_000;

export async function detectLinuxCapabilities(): Promise<LinuxPortalCapabilities> {
  if (cachedCapabilities && Date.now() - cachedCapabilities.cachedAt < CAPABILITIES_TTL_MS) {
    return cachedCapabilities.value;
  }
  const sessionRaw = (process.env.XDG_SESSION_TYPE || '').toLowerCase();
  const sessionType: LinuxPortalCapabilities['sessionType'] =
    sessionRaw === 'wayland' ? 'wayland' : sessionRaw === 'x11' ? 'x11' : 'unknown';
  const desktopEnvironment = process.env.XDG_CURRENT_DESKTOP || 'Unknown';

  let pipewireAvailable = false;
  try {
    await execFileAsync('which', ['pw-cli']);
    pipewireAvailable = true;
  } catch {
    pipewireAvailable = fs.existsSync('/usr/bin/pipewire');
  }

  const isGnome = desktopEnvironment.toLowerCase().includes('gnome');
  const result: LinuxPortalCapabilities = {
    sessionType,
    desktopEnvironment,
    appIndicatorLikely: !isGnome || sessionType === 'x11',
    globalShortcutsSupported: sessionType === 'x11' || Boolean(process.env.DBUS_SESSION_BUS_ADDRESS),
    screenshotPortalLikely: Boolean(process.env.DBUS_SESSION_BUS_ADDRESS),
    screenCastPortalLikely: Boolean(process.env.DBUS_SESSION_BUS_ADDRESS) && pipewireAvailable,
    pipewireAvailable,
  };
  cachedCapabilities = { value: result, cachedAt: Date.now() };
  return result;
}
