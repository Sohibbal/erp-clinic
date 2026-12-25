import { UTApi } from 'uploadthing/server';

let cachedApi: UTApi | null = null;

function getUtApi(): UTApi | null {
  if (!process.env.UPLOADTHING_TOKEN) return null;
  if (!cachedApi) {
    cachedApi = new UTApi();
  }
  return cachedApi;
}

/**
 * Best-effort cleanup of replaced/deleted employee avatars in UploadThing.
 * Safely no-ops if UPLOADTHING_TOKEN is not configured or key is empty.
 */
export async function deleteUploadThingFile(fileKey?: string | null): Promise<void> {
  if (!fileKey) return;
  const api = getUtApi();
  if (!api) return;

  try {
    await api.deleteFiles(fileKey);
  } catch (err) {
    console.warn('[UploadThing] Gagal menghapus file lama:', fileKey, err);
  }
}
