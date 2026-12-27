import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

const imagesSchema = z.record(z.string().max(500), z.uuid());

/** Multipart text field: JSON object, image name in the file → uploaded image id (D140). */
export function readImages(value: unknown): Record<string, string> {
  if (value === undefined || value === "") return {};
  try {
    return imagesSchema.parse(JSON.parse(String(value)));
  } catch {
    throw new BadRequestException(
      "images must be a JSON object of image names and ids",
    );
  }
}
