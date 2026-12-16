import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Res } from "@nestjs/common";
import type { Response } from "express";
import { CurrentAuth } from "../auth/auth.guard.js";
import { RateLimit, perMinute } from "../auth/rate-limit.js";
import type { AuthContext } from "../auth/sessions.service.js";
import {
  joinSchema,
  lookupSchema,
  ParticipationService,
  type Join,
  type Lookup,
  type LookupResult,
  type Participation,
} from "./participation.service.js";

/**
 * A signed-in user (Telegram login) joins an assessment (D133). Any role may
 * take part: access is decided by the codes, not by a list. Under
 * /participations so it never meets the organisers' /assessments/:id routes.
 */
@Controller("participations")
export class ParticipationController {
  constructor(private readonly participation: ParticipationService) {}

  /** The assessment behind a link token or access code, and whether the caller joined it. */
  @Post("lookup")
  @HttpCode(200)
  // Also caps parallel guesses, which the wrong-code counter alone lets through (D112)
  @RateLimit(perMinute("user", 10))
  lookup(@CurrentAuth() { user }: AuthContext, @Body({ schema: lookupSchema }) body: Lookup): Promise<LookupResult> {
    return this.participation.lookup(user.id, body);
  }

  /** Joins: 201 with the new participation, or 200 with the one the caller already has. */
  @Post()
  @RateLimit(perMinute("user", 10))
  async join(
    @CurrentAuth() { user }: AuthContext,
    @Body({ schema: joinSchema }) body: Join,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Participation> {
    const { created, participation } = await this.participation.join(user.id, body);
    res.status(created ? 201 : 200);
    return participation;
  }

  @Get()
  list(@CurrentAuth() { user }: AuthContext): Promise<Participation[]> {
    return this.participation.list(user.id);
  }

  @Get(":assessmentId")
  get(@CurrentAuth() { user }: AuthContext, @Param("assessmentId", ParseUUIDPipe) assessmentId: string): Promise<Participation> {
    return this.participation.get(user.id, assessmentId);
  }
}
