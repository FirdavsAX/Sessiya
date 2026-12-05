import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from "@nestjs/common";
import { Roles } from "../auth/roles.decorator.js";
import {
  AcademicAdminService,
  createProgramSchema,
  createTermSchema,
  createUniversitySchema,
  updateProgramSchema,
  updateTermSchema,
  updateUniversitySchema,
  type AdminProgram,
  type AdminTerm,
  type AdminUniversity,
  type CreateProgram,
  type CreateTerm,
  type CreateUniversity,
  type UpdateProgram,
  type UpdateTerm,
  type UpdateUniversity,
} from "./academic-admin.service.js";

/** Admin API for universities, programmes and terms (M3, D63). SUPER_ADMIN passes too. */
@Controller("admin")
@Roles("ADMIN")
export class AcademicAdminController {
  constructor(private readonly academic: AcademicAdminService) {}

  @Get("universities")
  universities(): Promise<AdminUniversity[]> {
    return this.academic.listUniversities();
  }

  @Post("universities")
  createUniversity(
    @Body({ schema: createUniversitySchema }) body: CreateUniversity,
  ): Promise<AdminUniversity> {
    return this.academic.createUniversity(body);
  }

  @Patch("universities/:id")
  updateUniversity(
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: updateUniversitySchema }) body: UpdateUniversity,
  ): Promise<AdminUniversity> {
    return this.academic.updateUniversity(id, body);
  }

  @Get("universities/:id/programs")
  programs(@Param("id", ParseUUIDPipe) id: string): Promise<AdminProgram[]> {
    return this.academic.listPrograms(id);
  }

  @Post("universities/:id/programs")
  createProgram(
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: createProgramSchema }) body: CreateProgram,
  ): Promise<AdminProgram> {
    return this.academic.createProgram(id, body);
  }

  @Patch("programs/:id")
  updateProgram(
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: updateProgramSchema }) body: UpdateProgram,
  ): Promise<AdminProgram> {
    return this.academic.updateProgram(id, body);
  }

  @Post("programs/:id/terms")
  createTerm(
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: createTermSchema }) body: CreateTerm,
  ): Promise<AdminTerm> {
    return this.academic.createTerm(id, body);
  }

  @Patch("terms/:id")
  updateTerm(
    @Param("id", ParseUUIDPipe) id: string,
    @Body({ schema: updateTermSchema }) body: UpdateTerm,
  ): Promise<AdminTerm> {
    return this.academic.updateTerm(id, body);
  }
}
