import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from "@nestjs/common";
import { CurrentAuth } from "../auth/auth.guard.js";
import { Roles } from "../auth/roles.decorator.js";
import type { AuthContext } from "../auth/sessions.service.js";
import {
  addQuestionsSchema,
  CollectionsService,
  createCollectionSchema,
  listCollectionsSchema,
  listSubjectQuestionsSchema,
  reorderSchema,
  updateCollectionSchema,
  type AddQuestions,
  type AddableQuestionPage,
  type CollectionSubject,
  type ListSubjectQuestions,
  type CollectionDetail,
  type CollectionPage,
  type CreateCollection,
  type ListCollections,
  type Reorder,
  type UpdateCollection,
} from "./collections.service.js";

/**
 * Collections on the website for admins and teachers (not under /teacher,
 * which only the Savolchi desktop app may call, D127). SUPER_ADMIN passes the
 * role check too; who may touch which collection is decided in the service.
 */
@Controller("collections")
@Roles("TEACHER", "ADMIN")
export class CollectionsController {
  constructor(private readonly collections: CollectionsService) {}

  @Get()
  list(@CurrentAuth() { user }: AuthContext, @Query({ schema: listCollectionsSchema }) query: ListCollections): Promise<CollectionPage> {
    return this.collections.list(user, query);
  }

  @Post()
  create(@CurrentAuth() { user }: AuthContext, @Body({ schema: createCollectionSchema }) body: CreateCollection): Promise<CollectionDetail> {
    return this.collections.create(user, body);
  }

  /** Subjects the caller may make collections in (declared before :id). */
  @Get("subjects")
  subjects(@CurrentAuth() { user }: AuthContext): Promise<CollectionSubject[]> {
    return this.collections.subjects(user);
  }

  /** Published questions of such a subject, to choose from. */
  @Get("subjects/:subjectId/questions")
  questions(
    @CurrentAuth() { user }: AuthContext,
    @Param("subjectId", ParseUUIDPipe) subjectId: string,
    @Query({ schema: listSubjectQuestionsSchema }) query: ListSubjectQuestions,
  ): Promise<AddableQuestionPage> {
    return this.collections.addableQuestions(user, subjectId, query);
  }

  @Get(":id")
  get(@CurrentAuth() { user }: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<CollectionDetail> {
    return this.collections.get(user, id);
  }

  @Patch(":id")
  update(
    @CurrentAuth() { user }: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: updateCollectionSchema }) body: UpdateCollection,
  ): Promise<CollectionDetail> {
    return this.collections.update(user, id, body);
  }

  @Delete(":id")
  remove(@CurrentAuth() { user }: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<{ id: string }> {
    return this.collections.remove(user, id);
  }

  @Post(":id/publish")
  @HttpCode(200)
  publish(@CurrentAuth() { user }: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<CollectionDetail> {
    return this.collections.publish(user, id);
  }

  @Post(":id/archive")
  @HttpCode(200)
  archive(@CurrentAuth() { user }: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<CollectionDetail> {
    return this.collections.archive(user, id);
  }

  @Post(":id/restore")
  @HttpCode(200)
  restore(@CurrentAuth() { user }: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<CollectionDetail> {
    return this.collections.restore(user, id);
  }

  @Post(":id/questions")
  @HttpCode(200)
  addQuestions(
    @CurrentAuth() { user }: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: addQuestionsSchema }) body: AddQuestions,
  ): Promise<CollectionDetail> {
    return this.collections.addQuestions(user, id, body);
  }

  @Put(":id/questions/order")
  reorder(
    @CurrentAuth() { user }: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: reorderSchema }) body: Reorder,
  ): Promise<CollectionDetail> {
    return this.collections.reorder(user, id, body);
  }

  @Delete(":id/questions/:questionId")
  removeQuestion(
    @CurrentAuth() { user }: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("questionId", ParseUUIDPipe) questionId: string,
  ): Promise<CollectionDetail> {
    return this.collections.removeQuestion(user, id, questionId);
  }
}
