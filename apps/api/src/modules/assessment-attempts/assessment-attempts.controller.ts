import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Res } from "@nestjs/common";
import type { Response } from "express";
import { CurrentAuth } from "../auth/auth.guard.js";
import { RateLimit, perMinute } from "../auth/rate-limit.js";
import type { AuthContext } from "../auth/sessions.service.js";
import {
  AssessmentAttemptsService,
  saveAnswerSchema,
  startAttemptSchema,
  type AssessmentAttemptView,
  type SaveAnswerInput,
  type SavedAnswer,
  type StartAttemptInput,
} from "./assessment-attempts.service.js";

/**
 * A participant takes an assessment (D134): start (or resume) the one
 * attempt, save answers one by one, submit. Every time and status comes from
 * the server; the key is never sent while the attempt is open.
 */
@Controller("assessment-attempts")
export class AssessmentAttemptsController {
  constructor(private readonly attempts: AssessmentAttemptsService) {}

  /** 201 with the new attempt, or 200 with the caller's existing one (reconnecting). */
  @Post()
  // Starting writes the attempt with its questions (D112)
  @RateLimit(perMinute("user", 20))
  async start(
    @CurrentAuth() { user }: AuthContext,
    @Body({ schema: startAttemptSchema }) body: StartAttemptInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AssessmentAttemptView> {
    const { created, attempt } = await this.attempts.start(user.id, body.assessmentId);
    res.status(created ? 201 : 200);
    return attempt;
  }

  @Get(":id")
  view(@CurrentAuth() { user }: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<AssessmentAttemptView> {
    return this.attempts.view(user.id, id);
  }

  /** Saves (or replaces, or with an empty list clears) the answer to one question. */
  @Put(":id/answers/:questionId")
  @RateLimit(perMinute("user", 120))
  answer(
    @CurrentAuth() { user }: AuthContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("questionId", ParseUUIDPipe) questionId: string,
    @Body({ schema: saveAnswerSchema }) body: SaveAnswerInput,
  ): Promise<SavedAnswer> {
    return this.attempts.answer(user.id, id, questionId, body);
  }

  /** Hands the attempt in; repeating it returns the same result. */
  @Post(":id/submit")
  @HttpCode(200)
  @RateLimit(perMinute("user", 20))
  submit(@CurrentAuth() { user }: AuthContext, @Param("id", ParseUUIDPipe) id: string): Promise<AssessmentAttemptView> {
    return this.attempts.submit(user.id, id);
  }
}
