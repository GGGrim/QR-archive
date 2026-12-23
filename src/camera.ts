import { Capacitor } from '@capacitor/core';
import { isTauri } from '@tauri-apps/api/core';
import { t } from './i18n';

export interface CameraInfo {
  label: string;
  deviceId: string;
  width: number;
  height: number;
  /** The phone's torch can be switched. */
  torch: boolean;
  zoom: { min: number; max: number; step: number; value: number } | null;
}

/** The TypeScript types lack these, and many cameras do not support them. */
interface ExtraCapabilities {
  focusMode?: string[];
  torch?: boolean;
  zoom?: { min: number; max: number; step: number };
}

/** Selection value that means a facing direction instead of a specific device. */
export const FRONT = 'front';

export function cameraError(e: unknown): string {
  if (!navigator.mediaDevices) {
    return t('The camera only works via localhost or HTTPS.');
  }
  switch (e instanceof Error ? e.name : '') {
    case 'NotAllowedError':
      return Capacitor.isNativePlatform()
        ? t('Camera access was denied. Please allow it for QR-archive in the Android settings under Apps.')
        : t('Camera access was denied. Please allow it for this page in the browser settings.');
    case 'MissingPluginsError':
      return t('The camera needs the GStreamer plugins “good” (gst-plugins-good). Please install them with the package manager and restart QR-archive.');
    case 'NotFoundError':
      return t('No camera found. You can use photos or scans instead.');
    case 'NotReadableError':
      return t('The camera cannot be opened. Another program is probably using it.');
    case 'OverconstrainedError':
      return t('This camera is not available. Please choose another device.');
    default:
      return `${t('Camera error')}: ${e instanceof Error ? e.message : String(e)}`;
  }
}

export class Camera {
  private stream: MediaStream | null = null;
  /** Goes up with every start and stop. */
  private request = 0;

  constructor(private video: HTMLVideoElement) {}

  get running(): boolean {
    return this.stream !== null;
  }

  async start(device: string, width: number, onEnded: () => void): Promise<CameraInfo> {
    this.stop();
    const request = this.request;
    if (!navigator.mediaDevices) throw new Error('mediaDevices');
    if (isTauri() && (await (await import('./desktop')).cameraPluginsMissing())) {
      throw new DOMException('gst-plugins-good', 'MissingPluginsError');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        ...(device && device !== FRONT ? { deviceId: { exact: device } } : { facingMode: device === FRONT ? 'user' : 'environment' }),
        width: { ideal: width },
        height: { ideal: Math.round((width * 9) / 16) },
      },
    }).catch(async (e: unknown) => {
      // WebKit reports a missing camera as an unsuitable one.
      const none = e instanceof Error && e.name === 'OverconstrainedError' && !(await navigator.mediaDevices.enumerateDevices()).some((d) => d.kind === 'videoinput');
      throw none ? new DOMException(e.message, 'NotFoundError') : e;
    });
    // Stopped while the permission prompt was open: the camera must not stay on.
    if (request !== this.request) {
      for (const track of stream.getTracks()) track.stop();
      throw new DOMException('stopped', 'AbortError');
    }
    this.stream = stream;
    const track = stream.getVideoTracks()[0]!;
    track.addEventListener('ended', onEnded);
    this.video.srcObject = stream;
    await this.video.play();

    const caps = (track.getCapabilities?.() ?? {}) as ExtraCapabilities;
    if (caps.focusMode?.includes('continuous')) await this.apply({ focusMode: 'continuous' });
    const settings = track.getSettings() as MediaTrackSettings & { zoom?: number };
    return {
      label: track.label,
      deviceId: settings.deviceId ?? '',
      width: this.video.videoWidth,
      height: this.video.videoHeight,
      torch: caps.torch === true,
      zoom: caps.zoom && caps.zoom.max > caps.zoom.min ? { ...caps.zoom, value: settings.zoom ?? caps.zoom.min } : null,
    };
  }

  /** Tells whether the camera accepted the setting. */
  async apply(setting: { torch: boolean } | { zoom: number } | { focusMode: string }): Promise<boolean> {
    const track = this.stream?.getVideoTracks()[0];
    if (!track) return false;
    return track.applyConstraints({ advanced: [setting as MediaTrackConstraintSet] }).then(
      () => true,
      () => false,
    );
  }

  stop(): void {
    this.request++;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
    this.video.srcObject = null;
  }
}

export async function listCameras(): Promise<MediaDeviceInfo[]> {
  const devices = (await navigator.mediaDevices?.enumerateDevices()) ?? [];
  return devices.filter((d) => d.kind === 'videoinput' && d.deviceId);
}
