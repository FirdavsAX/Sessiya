import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { z } from "zod";
import { Roles } from "../auth/roles.decorator.js";
import { MAX_FILE_BYTES } from "./import/parsed-question.js";
import {
  QuestionImportService,
  type ImportPreview,
  type ImportResult,
  type UploadedImport,
} from "./question-import.service.js";
import {
  fixQuestionSchema,
  listQuestionsSchema,
  QuestionsAdminService,
  type AdminQuestion,
  type FixQuestion,
  type ListQuestions,
  type QuestionPage,
} from "./questions-admin.service.js";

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
  ) {}

  @Post("subjects/:id/import/preview")
  @UseInterceptors(upload)
  preview(
    @Param("id", ParseUUIDPipe) subjectId: string,
    @UploadedFile() file: UploadedImport | undefined,
  ): Promise<ImportPreview> {
    return this.importer.preview(subjectId, requireFile(file));
  }

  @Post("subjects/:id/import/commit")
  @UseInterceptors(upload)
  commit(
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
    return this.importer.commit(subjectId, requireFile(file), include);
  }

  @Get("subjects/:id/questions")
  list(
    @Param("id", ParseUUIDPipe) subjectId: string,
    @Query({ schema: listQuestionsSchema }) query: ListQuestions,
  ): Promise<QuestionPage> {
    return this.questions.list(subjectId, query);
  }

  @Get("questions/:id")
  get(@Param("id", ParseUUIDPipe) id: string): Promise<AdminQuestion> {
    return this.questions.get(id);
  }

  @Post("questions/:id/archive")
  archive(@Param("id", ParseUUIDPipe) id: string): Promise<AdminQuestion> {
    return this.questions.archive(id);
  }

  @Post("questions/:id/fix")
  fix(
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: fixQuestionSchema }) body: FixQuestion,
  ): Promise<AdminQuestion> {
    return this.questions.fix(id, body);
  }
}
