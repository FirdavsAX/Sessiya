import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { z } from "zod";
import { CurrentAuth } from "../auth/auth.guard.js";
import { Roles } from "../auth/roles.decorator.js";
import type { AuthContext } from "../auth/sessions.service.js";
import { readImages } from "./import/images-field.js";
import { MAX_FILE_BYTES } from "./import/parsed-question.js";
import {
  QuestionImportService,
  type ImportPreview,
  type ImportResult,
  type UploadedImport,
} from "./question-import.service.js";
import {
  chooseSamplesSchema,
  createHotspotSchema,
  fixQuestionSchema,
  listQuestionsSchema,
  QuestionsAdminService,
  type AdminQuestion,
  type ChooseSamples,
  type CreateHotspot,
  type DeletedQuestion,
  type FixQuestion,
  type ListQuestions,
  type QuestionPage,
  type QuestionRef,
} from "./questions-admin.service.js";
import {
  bulkSchema,
  QuestionsBulkService,
  type BulkInput,
  type BulkResult,
} from "./questions-bulk.service.js";

// Multer runs after the guards, so only admins' uploads are read (in memory, ≤ 10 MB, D69).
const upload = FileInterceptor("file", {
  limits: { fileSize: MAX_FILE_BYTES, files: 1 },
});

/** Multipart text field: JSON array of line/question numbers of duplicates to import anyway. */
const includeSchema = z
  .string()
  .optional()
  .transform((v, ctx) => {
    if (!v) return [];
    const parsed = z
      .array(z.number().int().min(1))
      .max(5000)
      .safeParse(JSON.parse(v));
    if (!parsed.success) {
      ctx.addIssue({
        code: "custom",
        message: "includeDuplicates must be a JSON array of numbers",
      });
      return z.NEVER;
    }
    return parsed.data;
  });

function requireFile(file: UploadedImport | undefined): UploadedImport {
  if (!file)
    throw new BadRequestException('Attach the questions file as "file"');
  return file;
}

/** Admin API for importing and managing questions (M4, docs/07). SUPER_ADMIN passes too. */
@Controller("admin")
@Roles("ADMIN")
export class QuestionsAdminController {
  constructor(
    private readonly importer: QuestionImportService,
    private readonly questions: QuestionsAdminService,
    private readonly bulk: QuestionsBulkService,
  ) {}

  @Post("subjects/:id/import/preview")
  @UseInterceptors(upload)
  preview(
    @Param("id", ParseUUIDPipe) subjectId: string,
    @UploadedFile() file: UploadedImport | undefined,
    @Body() body: Record<string, unknown>,
  ): Promise<ImportPreview> {
    return this.importer.preview(subjectId, {
      ...requireFile(file),
      images: readImages(body.images),
    });
  }

  @Post("subjects/:id/import/commit")
  @UseInterceptors(upload)
  commit(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) subjectId: string,
    @UploadedFile() file: UploadedImport | undefined,
    @Body() body: Record<string, unknown>,
  ): Promise<ImportResult> {
    let include: number[];
    try {
      include = includeSchema.parse(body.includeDuplicates);
    } catch {
      throw new BadRequestException(
        "includeDuplicates must be a JSON array of numbers",
      );
    }
    return this.importer.commit(
      subjectId,
      { ...requireFile(file), images: readImages(body.images) },
      include,
      auth.user.id,
    );
  }

  @Get("subjects/:id/questions")
  list(
    @Param("id", ParseUUIDPipe) subjectId: string,
    @Query({ schema: listQuestionsSchema }) query: ListQuestions,
  ): Promise<QuestionPage> {
    return this.questions.list(subjectId, query);
  }

  /** Ids of every question the filter matches, for "select all"; `page` is ignored. */
  @Get("subjects/:id/questions/ids")
  listIds(
    @Param("id", ParseUUIDPipe) subjectId: string,
    @Query({ schema: listQuestionsSchema }) query: ListQuestions,
  ): Promise<QuestionRef[]> {
    return this.questions.listIds(subjectId, query);
  }

  /** Sets which questions are the free samples (D144). */
  @Put("subjects/:id/samples")
  chooseSamples(
    @Param("id", ParseUUIDPipe) subjectId: string,
    @Body({ schema: chooseSamplesSchema }) body: ChooseSamples,
  ): Promise<QuestionPage> {
    return this.questions.chooseSamples(subjectId, body);
  }

  /** Archives, restores or permanently deletes the selected questions. */
  @Post("subjects/:id/questions/bulk")
  runBulk(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) subjectId: string,
    @Body({ schema: bulkSchema }) body: BulkInput,
  ): Promise<BulkResult> {
    return this.bulk.run(subjectId, body, auth.user.id);
  }

  /** One question answered on its picture (D141); the picture is uploaded first. */
  @Post("subjects/:id/questions/hotspot")
  createHotspot(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) subjectId: string,
    @Body({ schema: createHotspotSchema }) body: CreateHotspot,
  ): Promise<AdminQuestion> {
    return this.questions.createHotspot(subjectId, body, auth.user.id);
  }

  @Get("questions/:id")
  get(@Param("id", ParseUUIDPipe) id: string): Promise<AdminQuestion> {
    return this.questions.get(id);
  }

  @Post("questions/:id/archive")
  archive(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<AdminQuestion> {
    return this.questions.archive(id, auth.user.id);
  }

  @Post("questions/:id/restore")
  restore(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<AdminQuestion> {
    return this.questions.restore(id, auth.user.id);
  }

  /** Permanent delete of an archived question (hybrid: removed, or hidden for good). */
  @Delete("questions/:id")
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<DeletedQuestion> {
    return this.questions.remove(id, auth.user.id);
  }

  @Post("questions/:id/fix")
  fix(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: fixQuestionSchema }) body: FixQuestion,
  ): Promise<AdminQuestion> {
    return this.questions.fix(id, body, { id: auth.user.id });
  }
}
