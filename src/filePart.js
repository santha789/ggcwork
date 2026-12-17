import { File } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';

function base64ToBlob(base64, mimeType, filename) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
  const blob = new Blob([bytes.buffer], { type: mimeType || 'application/octet-stream' });
  if (filename) {
    try {
      Object.defineProperty(blob, 'name', { value: filename, writable: true });
    } catch (e) {}
  }
  return blob;
}

/**
 * Ubah { uri, name, type } (atau string URI) menjadi part FormData yang didukung
 * fetch WinterCG Expo 57 / RN 0.86. Part legacy { uri, name, type } melempar
 * "Unsupported FormDataPart implementation".
 */
export async function buildFileFormPart(file) {
  const uri = typeof file === 'string' ? file : file?.uri;
  if (!uri) return null;

  const name = file?.name || file?.fileName || 'file.jpg';
  const type = file?.type || file?.mimeType || 'application/octet-stream';

  if (uri.startsWith('file://')) {
    try {
      return new File(uri);
    } catch (e) {}
  }

  const b64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  return base64ToBlob(b64, type, name);
}
