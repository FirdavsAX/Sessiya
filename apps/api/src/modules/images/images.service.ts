import { createHash, randomUUID } from "node:crypto";
import {
  BadGatewayException,
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import sharp from "sharp";
import { ENV, r2Config, type Env, type R2Config } from "../../config/env.js";
import { Prisma } from "../../generated/prisma/client.js";
import { PrismaService } from "../../prisma/prisma.service.js";
import { presign } from "./presign.js";

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** Longest side of a stored image, px (D140) */
const MAX_SIDE = 1280;
const WEBP_QUALITY = 80;
// One image at a time on a 512 MB server: no cache of decoded pixels, one thread
sharp.cache(false);
sharp.concurrency(1);
const FORMATS = new Set(["jpeg", "png", "webp"]);

const HOUR_MS = 3_600_000;
/**
 * A link outlives the longest assessment (24 h, D132) opened at any moment of
 * the hour it is signed for, so an image still loads late in an attempt.
 */
const LINK_SECONDS = 26 * 3600;

/** What a question's row must select for `view`. */
export const imageSelect = { id: true, width: true, height: true } satisfies Prisma.QuestionImageSelect;
type ImageRow = Prisma.QuestionImageGetPayload<{ select: typeof imageSelect }>;

/** A question's image as every API response carries it. */
export interface ImageView {
  /** Temporary link; the same one within an hour, so the browser can cache it */
  url: string;
  width: number;
  height: number;
}

export interface UploadedImage extends ImageView {
  id: string;
}

const objectKey = (id: string) => `questions/${id}.webp`;

/**
 * Question images (D140): kept in a private R2 bucket as WebP, rows in
 * `question_images`. The same source file is stored once. Students get only
 * temporary signed links, inside the questions they may see.
 */
@Injectable()
export class ImagesService {
  private readonly logger = new Logger(ImagesService.name);
  private readonly r2: R2Config | null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) env: Env,
  ) {
    this.r2 = r2Config(env);
  }

  /** Shrinks and stores an image; a file stored before returns its existing row. */
  async upload(source: Buffer): Promise<UploadedImage> {
    if (!this.r2) throw new ServiceUnavailableException("Image storage is not configured");
    const sha256 = createHash("sha256").update(source).digest("hex");
    const existing = await this.prisma.questionImage.findUnique({ where: { sha256 }, select: imageSelect });
    if (existing) return this.uploaded(existing);

    const { data, info } = await shrink(source);
    const id = randomUUID();
    await this.put(this.r2, objectKey(id), data);
    try {
      return this.uploaded(
        await this.prisma.questionImage.create({
          data: { id, sha256, width: info.width, height: info.height, bytes: data.length },
          select: imageSelect,
        }),
      );
    } catch (err) {
      // A parallel upload of the same file won
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
      return this.uploaded(await this.prisma.questionImage.findUniqueOrThrow({ where: { sha256 }, select: imageSelect }));
    }
  }

  view(image: ImageRow): ImageView;
  view(image: ImageRow | null): ImageView | null;
  view(image: ImageRow | null): ImageView | null {
    if (!image) return null;
    if (!this.r2) {
      this.logger.error(`Image ${image.id} cannot be shown: R2 is not configured`);
      return null;
    }
    const at = new Date(Math.floor(Date.now() / HOUR_MS) * HOUR_MS);
    return { url: this.link(this.r2, "GET", objectKey(image.id), at, LINK_SECONDS), width: image.width, height: image.height };
  }

  private uploaded(row: ImageRow): UploadedImage {
    return { id: row.id, ...this.view(row) };
  }

  private link(r2: R2Config, method: "GET" | "PUT", key: string, at: Date, expiresSeconds: number): string {
    return presign({
      method,
      url: `${r2.endpoint}/${r2.bucket}/${key}`,
      accessKeyId: r2.accessKeyId,
      secretAccessKey: r2.secretAccessKey,
      region: "auto",
      at,
      expiresSeconds,
    });
  }

  private async put(r2: R2Config, key: string, data: Buffer): Promise<void> {
    const res = await fetch(this.link(r2, "PUT", key, new Date(), 300), {
      method: "PUT",
      // Objects never change: a new image gets a new key
      headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400, immutable" },
      body: new Uint8Array(data),
      signal: AbortSignal.timeout(30_000),
    }).catch((err: unknown) => {
      this.logger.error(`R2 upload failed: ${String(err)}`);
      return null;
    });
    if (res?.ok) return;
    if (res) this.logger.error(`R2 upload failed: ${res.status} ${(await res.text()).slice(0, 300)}`);
    throw new BadGatewayException("Image storage did not accept the file");
  }
}

/** JPEG, PNG or WebP → WebP on white, upright, at most 1280 px on the longest side. */
async function shrink(source: Buffer) {
  try {
    const image = sharp(source, { limitInputPixels: 50_000_000 });
    const { format } = await image.metadata();
    if (!format || !FORMATS.has(format)) throw new Error(`format ${format}`);
    return await image
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new BadRequestException("Rasm o'qilmadi: JPG, PNG yoki WebP bo'lishi kerak");
  }
}
