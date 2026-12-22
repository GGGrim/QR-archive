/**
 * Safari auf iPhone und iPad erlaubt je nach Version nur rund 16,7 Millionen Pixel pro Canvas
 * und lässt größere ohne Fehlermeldung leer. Deshalb einmal ausprobieren.
 */
const STEPS = [36_000_000, 16_000_000, 5_000_000];
let limit = 0;

function works(pixels: number): boolean {
  const side = Math.floor(Math.sqrt(pixels));
  const canvas = document.createElement('canvas');
  try {
    canvas.width = canvas.height = side;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.fillRect(side - 1, side - 1, 1, 1);
    return ctx.getImageData(side - 1, side - 1, 1, 1).data[3] === 255;
  } catch {
    return false;
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/** Größte Bildfläche, die dieses Gerät sicher verarbeitet. */
export function maxPixels(): number {
  return (limit ||= STEPS.find(works) ?? STEPS.at(-1)!);
}

/** Verkleinert ein zu großes Foto. Das übergebene Bild ist danach verbraucht. */
export async function fitBitmap(bitmap: ImageBitmap): Promise<ImageBitmap> {
  const pixels = bitmap.width * bitmap.height;
  // Kleinere Bilder verarbeitet jedes Gerät, dafür braucht es keinen Versuch.
  if (pixels <= STEPS.at(-1)! || pixels <= maxPixels()) return bitmap;
  const scale = Math.sqrt(maxPixels() / pixels);
  try {
    return await createImageBitmap(bitmap, {
      resizeWidth: Math.floor(bitmap.width * scale),
      resizeHeight: Math.floor(bitmap.height * scale),
      resizeQuality: 'high',
    });
  } finally {
    bitmap.close();
  }
}
