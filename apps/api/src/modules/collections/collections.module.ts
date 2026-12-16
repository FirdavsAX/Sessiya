import { Module } from "@nestjs/common";
import { QuestionsModule } from "../questions/questions.module.js";
import { CollectionsController } from "./collections.controller.js";
import { CollectionsService } from "./collections.service.js";

@Module({
  imports: [QuestionsModule],
  controllers: [CollectionsController],
  providers: [CollectionsService],
})
export class CollectionsModule {}
