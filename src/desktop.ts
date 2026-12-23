/** Native parts of the Tauri app. See desktop/tauri/src/main.rs. */
import { invoke } from '@tauri-apps/api/core';

/** Opens the save dialog of the system. Resolves with false when it was cancelled. */
export async function saveFile(blob: Blob, name: string): Promise<boolean> {
  return invoke<boolean>('save_file', await blob.arrayBuffer(), { headers: { 'x-name': encodeURIComponent(name) } });
}

/** On Linux, opening the camera without these plugins would freeze the whole page. */
export async function cameraPluginsMissing(): Promise<boolean> {
  return invoke<boolean>('camera_plugins_missing');
}
