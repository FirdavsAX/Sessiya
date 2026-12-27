import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { CurrentAuth } from "../auth/auth.guard.js";
import { Roles } from "../auth/roles.decorator.js";
import { DesktopActivationGuard } from "../desktop/desktop-activation.guard.js";
import type { AuthContext } from "../auth/sessions.service.js";
import { RateLimit, perMinute } from "../auth/rate-limit.js";
import { ImagesService, MAX_IMAGE_BYTES, type UploadedImage } from "../images/images.service.js";
import { readImages } from "./import/images-field.js";
import { MAX_FILE_BYTES } from "./import/parsed-question.js";
import type { ImportPreview, UploadedImport } from "./question-import.service.js";
import {
  listQuestionsSchema,
  QuestionsAdminService,
  type AdminQuestion,
  type ListQuestions,
  type QuestionPage,
} from "./questions-admin.service.js";
import {
  listAllSchema,
  listMineSchema,
  publishSchema,
  rejectSchema,
  submitSchema,
  SubmissionsService,
  type AdminSubmissionDetail,
  type AdminSubmissionRow,
  type ListAll,
  type ListMine,
  type Page,
  type Publish,
  type Reject,
  type SubmissionDetail,
  type SubmissionFile,
  type SubmissionRow,
} from "./submissions.service.js";
import {
  TeacherSubjectsService,
  type SavolchiTeacherRow,
  type SubjectTeacherRow,
  type TeacherSubjectRow,
} from "./teacher-subjects.service.js";

// Multer runs after the guards, so only teachers' uploads are read (in memory, ≤ 10 MB, D69).
const upload = FileInterceptor("file", {
  limits: { fileSize: MAX_FILE_BYTES, files: 1 },
});

const uploadImage = FileInterceptor("file", {
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
});

function requireFile(file: UploadedImport | undefined): UploadedImport {
  if (!file)
    throw new BadRequestException('Attach the questions file as "file"');
  return file;
}

/** The stored file as sent, as a download. */
function download({ fileName, content }: SubmissionFile): StreamableFile {
  const ascii = fileName.replace(/[^\w.-]/g, "_") || "questions.json";
  return new StreamableFile(content, {
    type: "application/json",
    disposition: `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    length: content.length,
  });
}

/**
 * A teacher's side (D126), used by the Sessiya Savolchi desktop app: reads
 * questions of assigned subjects and submits files for review. Never imports,
 * publishes, archives or fixes. SUPER_ADMIN passes the role check too and
 * works with every live subject, but like everyone needs an activated PC (D127).
 */
@Controller("teacher")
@Roles("TEACHER")
// Only from an activated Savolchi PC (D127)
@UseGuards(DesktopActivationGuard)
export class TeacherController {
  constructor(
    private readonly subjects: TeacherSubjectsService,
    private readonly questions: QuestionsAdminService,
    private readonly submissions: SubmissionsService,
    private readonly images: ImagesService,
  ) {}

  /** A picture the questions file names (D143): uploaded first, then named by id. */
  @Post("images")
  @RateLimit(perMinute("user", 120))
  @UseInterceptors(uploadImage)
  uploadImage(
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ): Promise<UploadedImage> {
    if (!file) throw new BadRequestException('Attach the image as "file"');
    return this.images.upload(file.buffer);
  }

  @Get("subjects")
  mySubjects(@CurrentAuth() auth: AuthContext): Promise<TeacherSubjectRow[]> {
    return this.subjects.listOwn(auth.user);
  }

  @Get("subjects/:id/questions")
  async list(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) subjectId: string,
    @Query({ schema: listQuestionsSchema }) query: ListQuestions,
  ): Promise<QuestionPage> {
    await this.subjects.assertAssigned(auth.user.id, subjectId);
    return this.questions.list(subjectId, query);
  }

  @Get("questions/:id")
  async get(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<AdminQuestion> {
    await this.subjects.assertAssigned(
      auth.user.id,
      await this.questions.subjectOf(id),
    );
    return this.questions.get(id);
  }

  /** Same status and body as the admin import preview, plus `pendingSubmissions`. */
  @Post("subjects/:id/submissions/preview")
  @UseInterceptors(upload)
  preview(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) subjectId: string,
    @UploadedFile() file: UploadedImport | undefined,
    @Body() body: Record<string, unknown>,
  ): Promise<ImportPreview & { pendingSubmissions: number }> {
    return this.submissions.preview(auth.user.id, subjectId, {
      ...requireFile(file),
      images: readImages(body?.images),
    });
  }

  /** 201 for a new submission, 200 when the same clientRequestId was already stored. */
  @Post("subjects/:id/submissions")
  @UseInterceptors(upload)
  async submit(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) subjectId: string,
    @UploadedFile() file: UploadedImport | undefined,
    @Body() body: Record<string, unknown>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SubmissionDetail> {
    const fields = submitSchema.safeParse(body ?? {});
    if (!fields.success)
      throw new BadRequestException(
        "clientRequestId (UUID) is required; title ≤ 200, note ≤ 2000 characters",
      );
    const { created, submission } = await this.submissions.submit(
      auth.user.id,
      subjectId,
      { ...requireFile(file), images: readImages(body?.images) },
      fields.data,
    );
    res.status(created ? 201 : 200);
    return submission;
  }

  @Get("submissions")
  mine(
    @CurrentAuth() auth: AuthContext,
    @Query({ schema: listMineSchema }) query: ListMine,
  ): Promise<Page<SubmissionRow>> {
    return this.submissions.listMine(auth.user.id, query);
  }

  @Get("submissions/:id")
  one(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<SubmissionDetail> {
    return this.submissions.mine(auth.user.id, id);
  }

  @Get("submissions/:id/file")
  async file(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<StreamableFile> {
    return download(await this.submissions.fileMine(auth.user.id, id));
  }

  @Post("submissions/:id/withdraw")
  @HttpCode(200)
  withdraw(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<SubmissionDetail> {
    return this.submissions.withdraw(auth.user.id, id);
  }
}

/** Admin gives and takes back a teacher's subjects (D126), like an agent's (D108). */
@Controller("admin/teachers/:teacherId/subjects")
@Roles("ADMIN")
export class TeacherSubjectsAdminController {
  constructor(private readonly subjects: TeacherSubjectsService) {}

  @Get()
  list(
    @Param("teacherId", ParseUUIDPipe) teacherId: string,
  ): Promise<TeacherSubjectRow[]> {
    return this.subjects.list(teacherId);
  }

  @Put(":subjectId")
  assign(
    @CurrentAuth() auth: AuthContext,
    @Param("teacherId", ParseUUIDPipe) teacherId: string,
    @Param("subjectId", ParseUUIDPipe) subjectId: string,
  ): Promise<TeacherSubjectRow[]> {
    return this.subjects.assign(auth.user.id, teacherId, subjectId);
  }

  @Delete(":subjectId")
  unassign(
    @CurrentAuth() auth: AuthContext,
    @Param("teacherId", ParseUUIDPipe) teacherId: string,
    @Param("subjectId", ParseUUIDPipe) subjectId: string,
  ): Promise<TeacherSubjectRow[]> {
    return this.subjects.unassign(auth.user.id, teacherId, subjectId);
  }
}

/** The admin "Savolchi" section (D128): teachers, and who writes for a subject. */
@Controller("admin")
@Roles("ADMIN")
export class SavolchiAdminController {
  constructor(private readonly subjects: TeacherSubjectsService) {}

  @Get("savolchi/teachers")
  teachers(): Promise<SavolchiTeacherRow[]> {
    return this.subjects.teachers();
  }

  @Get("subjects/:subjectId/teachers")
  ofSubject(
    @Param("subjectId", ParseUUIDPipe) subjectId: string,
  ): Promise<SubjectTeacherRow[]> {
    return this.subjects.ofSubject(subjectId);
  }
}

/** The review queue (D126): an admin publishes a teacher's file (all or part) or rejects it. */
@Controller("admin/submissions")
@Roles("ADMIN")
export class SubmissionsAdminController {
  constructor(private readonly submissions: SubmissionsService) {}

  @Get()
  list(
    @Query({ schema: listAllSchema }) query: ListAll,
  ): Promise<Page<AdminSubmissionRow>> {
    return this.submissions.list(query);
  }

  @Get(":id")
  get(@Param("id", ParseUUIDPipe) id: string): Promise<AdminSubmissionDetail> {
    return this.submissions.get(id);
  }

  @Get(":id/file")
  async file(@Param("id", ParseUUIDPipe) id: string): Promise<StreamableFile> {
    return download(await this.submissions.fileAny(id));
  }

  @Post(":id/publish")
  @HttpCode(200)
  publish(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: publishSchema }) body: Publish,
  ): Promise<AdminSubmissionDetail> {
    return this.submissions.publish(auth.user.id, id, body);
  }

  @Post(":id/reject")
  @HttpCode(200)
  reject(
    @CurrentAuth() auth: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: rejectSchema }) body: Reject,
  ): Promise<AdminSubmissionDetail> {
    return this.submissions.reject(auth.user.id, id, body);
  }
}
