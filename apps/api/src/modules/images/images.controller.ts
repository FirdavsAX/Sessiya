import { BadRequestException, Controller, Post, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Roles } from "../auth/roles.decorator.js";
import { ImagesService, MAX_IMAGE_BYTES, type UploadedImage } from "./images.service.js";

// Multer runs after the guards, so only admins' uploads are read.
const upload = FileInterceptor("file", { limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } });

/** Question images for the import and for fixes (D140): uploaded first, then named by id. */
@Controller("admin/images")
@Roles("ADMIN")
export class ImagesController {
  constructor(private readonly images: ImagesService) {}

  @Post()
  @UseInterceptors(upload)
  upload(@UploadedFile() file: { buffer: Buffer } | undefined): Promise<UploadedImage> {
    if (!file) throw new BadRequestException('Attach the image as "file"');
    return this.images.upload(file.buffer);
  }
}
