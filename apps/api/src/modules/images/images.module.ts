import { Global, Module } from "@nestjs/common";
import { ImagesController } from "./images.controller.js";
import { ImagesService } from "./images.service.js";

/** Global: every module that shows a question shows its image. */
@Global()
@Module({
  controllers: [ImagesController],
  providers: [ImagesService],
  exports: [ImagesService],
})
export class ImagesModule {}
