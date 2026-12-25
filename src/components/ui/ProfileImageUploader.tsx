'use client';

import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { useUploadThing } from '@/lib/uploadthing';
import { compressImageToWebP, formatFileSize } from '@/lib/image-compress';
import { toFriendlyErrorMessage } from '@/lib/error-message';

interface ProfileImageUploaderProps {
  imageUrl?: string;
  imageKey?: string;
  initials?: string;
  onChange: (next: { imageUrl: string; imageKey: string }) => void;
  onUploadingChange?: (isUploading: boolean) => void;
}

export function ProfileImageUploader({
  imageUrl,
  initials,
  onChange,
  onUploadingChange,
}: ProfileImageUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [statusText, setStatusText] = useState<string>('');
  const [compressionInfo, setCompressionInfo] = useState<string>('');
  const [progress, setProgress] = useState<number>(0);
  const [isBusy, setIsBusy] = useState(false);

  const setBusy = (val: boolean) => {
    setIsBusy(val);
    onUploadingChange?.(val);
  };

  const { startUpload } = useUploadThing('employeeAvatar', {
    onUploadProgress: (p) => {
      setProgress(p);
      setStatusText(`Mengunggah foto... ${p}%`);
    },
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    // Reset input so selecting the same file again still triggers onChange
    e.target.value = '';
    if (!rawFile) return;

    setBusy(true);
    setProgress(0);
    setCompressionInfo('');

    try {
      setStatusText('Mengompres ke WebP...');
      const compressed = await compressImageToWebP(rawFile, {
        maxDimension: 512,
        quality: 0.8,
      });

      setStatusText('Mengunggah ke server...');
      const res = await startUpload([compressed.file]);
      const uploaded = res?.[0];

      if (!uploaded) {
        throw new Error('Unggahan gagal. Pastikan UPLOADTHING_TOKEN sudah dikonfigurasi.');
      }

      const finalUrl = uploaded.ufsUrl || uploaded.url;
      const finalKey = uploaded.key;

      onChange({ imageUrl: finalUrl, imageKey: finalKey });
      setCompressionInfo(
        `${formatFileSize(compressed.originalSize)} → ${formatFileSize(compressed.compressedSize)} (WebP ${compressed.width}×${compressed.height})`
      );
      toast.success('Foto profil berhasil dikompres ke WebP & diunggah!');
    } catch (error) {
      const msg = toFriendlyErrorMessage(
        error,
        'Gagal mengunggah foto profil. Pastikan token UploadThing sudah aktif di .env.'
      );
      toast.error(msg);
    } finally {
      setBusy(false);
      setStatusText('');
      setProgress(0);
    }
  };

  const handleRemove = () => {
    onChange({ imageUrl: '', imageKey: '' });
    setCompressionInfo('');
  };

  return (
    <div className="flex items-center gap-4 p-3.5 rounded-xl bg-surface-container-low/60 border border-outline-variant/40">
      <div className="relative w-16 h-16 rounded-full overflow-hidden shrink-0 border border-outline-variant/50 bg-white flex items-center justify-center">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt="Foto profil"
            className="w-full h-full object-cover"
          />
        ) : initials ? (
          <span className="text-[18px] font-bold text-primary">{initials}</span>
        ) : (
          <span className="material-symbols-outlined text-[24px] text-outline">
            add_a_photo
          </span>
        )}
        {isBusy && (
          <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
            <span className="material-symbols-outlined text-white text-[22px] animate-spin">
              progress_activity
            </span>
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <input
          ref={inputRef}
          type="file"
          className="hidden"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          disabled={isBusy}
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => inputRef.current?.click()}
            className="px-3.5 py-1.5 rounded-lg bg-white border border-outline-variant/70 text-[12.5px] font-semibold text-primary hover:bg-primary-container/20 hover:border-primary/50 transition-colors flex items-center gap-1.5 disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[16px]">
              {imageUrl ? 'edit' : 'upload'}
            </span>
            {isBusy ? 'Memproses...' : imageUrl ? 'Ganti Foto' : 'Unggah Foto'}
          </button>

          {imageUrl && !isBusy && (
            <button
              type="button"
              onClick={handleRemove}
              className="px-3 py-1.5 rounded-lg bg-white border border-red-200 text-[12.5px] font-semibold text-red-600 hover:bg-red-50 transition-colors flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[16px]">delete</span>
              Hapus
            </button>
          )}
        </div>

        {isBusy ? (
          <div className="mt-2 space-y-1">
            <p className="text-[11px] font-medium text-primary">{statusText}</p>
            {progress > 0 && (
              <div className="w-full h-1.5 bg-outline-variant/30 rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary transition-all duration-150"
                  style={{ width: `${progress}%` }}
                />
              </div>
            )}
          </div>
        ) : compressionInfo ? (
          <p className="text-[11px] text-green-700 font-medium mt-1.5 flex items-center gap-1">
            <span className="material-symbols-outlined text-[13px]">check_circle</span>
            Terkompres: {compressionInfo}
          </p>
        ) : (
          <p className="text-[11px] text-on-surface-variant mt-1.5">
            Opsional. JPG/PNG/WebP maks 4 MB — otomatis dikonversi & dikompres ke WebP (maks 512px).
          </p>
        )}
      </div>
    </div>
  );
}
