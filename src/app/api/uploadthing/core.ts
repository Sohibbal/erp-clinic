import { createUploadthing, type FileRouter } from 'uploadthing/next';
import { UploadThingError } from 'uploadthing/server';
import { requireActiveSession } from '@/lib/session';

const f = createUploadthing();

export const ourFileRouter = {
  employeeAvatar: f({
    image: {
      maxFileSize: '1MB',
      maxFileCount: 1,
    },
  })
    .middleware(async () => {
      if (!process.env.UPLOADTHING_TOKEN) {
        throw new UploadThingError(
          'UPLOADTHING_TOKEN belum dikonfigurasi di file .env.'
        );
      }

      try {
        const session = await requireActiveSession(['OWNER']);
        return { userId: session.userId };
      } catch {
        throw new UploadThingError('Anda tidak memiliki izin untuk mengunggah foto.');
      }
    })
    .onUploadComplete(async ({ file }) => {
      return {
        url: file.ufsUrl,
        key: file.key,
      };
    }),
} satisfies FileRouter;

export type OurFileRouter = typeof ourFileRouter;
