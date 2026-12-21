import { Book, FIELD_LIMITS } from '../types/bookstore';

const PHOTO_DATA_URL_REGEX = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export function isValidExternalImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.length > FIELD_LIMITS.imageUrlMax) return false;
  return /^https?:\/\/.+/.test(trimmed);
}

export function isValidPhotoDataUrl(dataUrl: string): boolean {
  return (
    dataUrl.length >= 20 &&
    dataUrl.length <= FIELD_LIMITS.photoDataMax &&
    PHOTO_DATA_URL_REGEX.test(dataUrl)
  );
}

export function resolveBookPhoto(
  book: Pick<Book, 'id' | 'imageUrl'> | undefined,
  bookPhotos: Record<string, string>
): string {
  if (!book) return '';
  return bookPhotos[book.id] || book.imageUrl || '';
}

function renderScaledJpeg(
  img: HTMLImageElement,
  maxDimension: number,
  quality: number
): string {
  const ratio = Math.min(1, maxDimension / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const width = Math.max(1, Math.round((img.naturalWidth || maxDimension) * ratio));
  const height = Math.max(1, Math.round((img.naturalHeight || maxDimension) * ratio));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Impossible de traiter l’image dans ce navigateur.');
  }

  // White background for transparent PNG/WebP images before JPEG encoding
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  return canvas.toDataURL('image/jpeg', quality);
}

export async function compressImageFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Veuillez sélectionner un fichier image (JPG, PNG ou WebP).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('La photo sélectionnée dépasse 15 Mo.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Impossible de lire ce fichier image.'));
      image.src = objectUrl;
    });

    const attempts: Array<{ size: number; quality: number }> = [
      { size: 280, quality: 0.78 },
      { size: 220, quality: 0.68 },
      { size: 170, quality: 0.58 },
      { size: 140, quality: 0.5 },
    ];

    for (const attempt of attempts) {
      const dataUrl = renderScaledJpeg(img, attempt.size, attempt.quality);
      if (dataUrl.length <= 42000 && isValidPhotoDataUrl(dataUrl)) {
        return dataUrl;
      }
    }

    throw new Error('Image trop volumineuse après compression. Essayez une autre photo.');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
