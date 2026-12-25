export interface CompressedImageResult {
  file: File;
  originalSize: number;
  compressedSize: number;
  width: number;
  height: number;
}

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const DEFAULT_MAX_INPUT_BYTES = 4 * 1024 * 1024; // 4 MB
const DEFAULT_MAX_DIMENSION = 512;
const DEFAULT_QUALITY = 0.8;
const DEFAULT_TARGET_MAX_BYTES = 450 * 1024; // 450 KB

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('File gambar tidak dapat dibaca atau rusak.'));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Gagal mengonversi gambar ke format WebP.'));
          return;
        }
        resolve(blob);
      },
      type,
      quality
    );
  });
}

/**
 * Resize, compress, and convert an image file to WebP directly in the browser.
 * Avoids native server binaries (sharp) so it stays compatible with Bun, Windows, and serverless.
 */
export async function compressImageToWebP(
  file: File,
  options?: {
    maxDimension?: number;
    quality?: number;
    maxInputBytes?: number;
    targetMaxBytes?: number;
  }
): Promise<CompressedImageResult> {
  const maxDimension = options?.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const startQuality = options?.quality ?? DEFAULT_QUALITY;
  const maxInputBytes = options?.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES;
  const targetMaxBytes = options?.targetMaxBytes ?? DEFAULT_TARGET_MAX_BYTES;

  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new Error('Format foto harus JPG, PNG, atau WebP.');
  }

  if (file.size > maxInputBytes) {
    throw new Error(`Ukuran foto terlalu besar. Maksimal ${formatFileSize(maxInputBytes)}.`);
  }

  const img = await loadImageElement(file);
  const ratio = Math.min(1, maxDimension / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * ratio));
  const height = Math.max(1, Math.round(img.height * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung pemrosesan gambar.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);

  let quality = startQuality;
  let blob = await canvasToBlob(canvas, 'image/webp', quality);

  // Iteratively reduce quality if file is still above target size
  while (blob.size > targetMaxBytes && quality > 0.45) {
    quality = Math.max(0.45, Number((quality - 0.1).toFixed(2)));
    blob = await canvasToBlob(canvas, 'image/webp', quality);
  }

  const baseName = file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-') || 'avatar';
  const webpFile = new File([blob], `${baseName}.webp`, {
    type: 'image/webp',
    lastModified: Date.now(),
  });

  return {
    file: webpFile,
    originalSize: file.size,
    compressedSize: webpFile.size,
    width,
    height,
  };
}
