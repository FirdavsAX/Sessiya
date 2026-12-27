// The pictures an import file names (D140): finding each one among the chosen
// files, and uploading it. A name is matched by its whole path, never guessed:
// a question must not end up with another question's picture.
import { adminUpload, type UploadedImage } from "@/lib/admin";

/** The picture names a JSON import file uses, each once; none for a text file. */
export function imageNames(content: string): string[] {
  try {
    const data = JSON.parse(content.replace(/^\uFEFF/, "")) as unknown;
    const list = Array.isArray(data)
      ? data
      : (data as { questions?: unknown } | null)?.questions;
    if (!Array.isArray(list)) return [];
    const names = list.flatMap((q: unknown) => {
      const { image, images } = (q ?? {}) as { image?: unknown; images?: unknown };
      return [
        image,
        ...(Array.isArray(images)
          ? images.map((i: unknown) => (i as { path?: unknown } | null)?.path)
          : []),
      ];
    });
    return [...new Set(names.filter((n): n is string => typeof n === "string" && n !== ""))];
  } catch {
    return [];
  }
}

const clean = (path: string) => path.replaceAll("\\", "/").replace(/^\.?\//, "");
const baseName = (path: string) => clean(path).split("/").at(-1)!;

/**
 * The chosen file for each name. From a folder the end of the path must be the
 * name; files chosen one by one have no path, so only the file name is
 * compared, and only when no other name in the import shares it. A name that
 * fits two files stays without one.
 */
export function matchImages(names: readonly string[], files: readonly File[]): Map<string, File> {
  const found = new Map<string, File>();
  for (const name of names) {
    const path = clean(name);
    const alone = names.filter((n) => baseName(n) === baseName(name)).length === 1;
    const fits = files.filter((f) => {
      const own = clean(f.webkitRelativePath || f.name);
      if (own === path || own.endsWith(`/${path}`)) return true;
      return !f.webkitRelativePath && alone && own === baseName(name);
    });
    if (fits.length === 1) found.set(name, fits[0]!);
  }
  return found;
}

async function sha256(file: File): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Uploads the files, the same picture once, and names each one's id. `done`
 * holds what an earlier try uploaded, by content, and is filled as it goes.
 */
export async function uploadImages(
  files: ReadonlyMap<string, File>,
  done: Map<string, string>,
  onProgress: (count: number, total: number) => void,
): Promise<{ ids: Record<string, string> } | { error: string }> {
  const ids: Record<string, string> = {};
  let count = 0;
  for (const [name, file] of files) {
    onProgress(count, files.size);
    const key = await sha256(file);
    let id = done.get(key);
    if (!id) {
      const form = new FormData();
      form.append("file", file);
      const r = await adminUpload<UploadedImage>("/images", form);
      if (!r.ok)
        return {
          error:
            r.status === 503
              ? "Rasm ombori (R2) hali sozlanmagan"
              : r.status === 400 || r.status === 413
                ? `${name}: rasm JPG, PNG yoki WebP bo'lsin, ko'pi bilan 10 MB`
                : `${name}: ${r.error}`,
        };
      id = r.data.id;
      done.set(key, id);
    }
    ids[name] = id;
    count++;
  }
  return { ids };
}
