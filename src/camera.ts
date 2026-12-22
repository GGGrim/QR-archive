import { t } from './i18n';

export interface CameraInfo {
  label: string;
  deviceId: string;
  width: number;
  height: number;
  /** Lampe des Handys schaltbar. */
  torch: boolean;
  zoom: { min: number; max: number; step: number; value: number } | null;
}

/** Diese Angaben fehlen in den TypeScript-Typen, und viele Kameras kennen sie nicht. */
interface ExtraCapabilities {
  focusMode?: string[];
  torch?: boolean;
  zoom?: { min: number; max: number; step: number };
}

/** Auswahlwerte, die statt eines bestimmten Geräts eine Blickrichtung meinen. */
export const FRONT = 'front';

export function cameraError(e: unknown): string {
  if (!navigator.mediaDevices) {
    return t(
      'Die Kamera geht nur über localhost oder HTTPS.',
      'The camera only works via localhost or HTTPS.',
    );
  }
  switch (e instanceof Error ? e.name : '') {
    case 'NotAllowedError':
      return t('Kamerazugriff wurde verweigert. Bitte in den Browser-Einstellungen für diese Seite erlauben.', 'Camera access was denied. Please allow it for this page in the browser settings.');
    case 'NotFoundError':
      return t('Keine Kamera gefunden. Du kannst stattdessen Fotos oder Scans auswerten.', 'No camera found. You can use photos or scans instead.');
    case 'NotReadableError':
      return t('Die Kamera lässt sich nicht öffnen. Vermutlich benutzt sie gerade ein anderes Programm.', 'The camera cannot be opened. Another program is probably using it.');
    case 'OverconstrainedError':
      return t('Diese Kamera ist nicht verfügbar. Bitte ein anderes Gerät wählen.', 'This camera is not available. Please choose another device.');
    default:
      return `${t('Kamerafehler', 'Camera error')}: ${e instanceof Error ? e.message : String(e)}`;
  }
}

export class Camera {
  private stream: MediaStream | null = null;
  /** Erhöht sich bei jedem Start und Stopp. */
  private request = 0;

  constructor(private video: HTMLVideoElement) {}

  get running(): boolean {
    return this.stream !== null;
  }

  async start(device: string, width: number, onEnded: () => void): Promise<CameraInfo> {
    this.stop();
    const request = this.request;
    if (!navigator.mediaDevices) throw new Error('mediaDevices');
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        ...(device && device !== FRONT ? { deviceId: { exact: device } } : { facingMode: device === FRONT ? 'user' : 'environment' }),
        width: { ideal: width },
        height: { ideal: Math.round((width * 9) / 16) },
      },
    });
    // Während der Frage nach der Erlaubnis gestoppt: Die Kamera darf dann nicht anbleiben.
    if (request !== this.request) {
      for (const track of stream.getTracks()) track.stop();
      throw new DOMException('gestoppt', 'AbortError');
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

  /** Meldet, ob die Kamera die Einstellung übernommen hat. */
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
