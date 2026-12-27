import {
  BadRequestException,
  Body,
  Controller,
  Delete,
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
import { CurrentAuth } from "../auth/auth.guard.js";
import { Roles } from "../auth/roles.decorator.js";
import type { AuthContext } from "../auth/sessions.service.js";
import { MAX_FILE_BYTES } from "./import/parsed-question.js";
import {
  QuestionImportService,
  type ImportPreview,
  type ImportResult,
  type UploadedImport,
} from "./question-import.service.js";
import {
  createHotspotSchema,
  fixQuestionSchema,
  listQuestionsSchema,
  QuestionsAdminService,
  type AdminQuestion,
  type CreateHotspot,
  type DeletedQuestion,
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

const imagesSchema = z.record(z.string().max(500), z.uuid());

/** Multipart text field: JSON object, image name in the file → uploaded image id (D140). */
function readImages(value: unknown): Record<string, string> {
  if (value === undefined || value === "") return {};
  try {
    return imagesSchema.parse(JSON.parse(String(value)));
  } catch {
    throw new BadRequestException(
      "images must be a JSON object of image names and ids",
    );
  }
}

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
