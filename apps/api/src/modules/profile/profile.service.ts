import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import type { InstitutionKind } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';

/** Edition of the terms of use and platform rules (web: /shartlar, /qoidalar); bump it when they change (D111). */
export const TERMS_VERSION = '2026-12-24';

export const updateProfileSchema = z.object({
  universityId: z.uuid(),
  /** Required for a student or pupil; a teacher (D128) names only the university or school. */
  programTermId: z.uuid().optional(),
  /** Registration as a teacher (D128): only on the first profile, the role becomes TEACHER at once. */
  asTeacher: z.literal(true).optional(),
  /** The registration checkbox (D111): required until the user has accepted once. */
  acceptTerms: z.literal(true).optional(),
});
export type UpdateProfile = z.infer<typeof updateProfileSchema>;

/**
 * Words a student's name may not contain (D115): nobody may look like the
 * site's staff in an assessment's ranking or a Duel. Whole words, any case.
 */
const RESERVED_NAME = /(^|[^\p{L}])(admin|administrator|moderator|sessiya|asosan|support)([^\p{L}]|$)/iu;

export const updateNameSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .refine((name) => !RESERVED_NAME.test(name), { message: 'This name is reserved' }),
});

export interface Option {
  id: string;
  name: string;
}

/** University or school (D119); the onboarding form splits the list by kind. */
export interface InstitutionOption extends Option {
  city: string;
  kind: InstitutionKind;
}

/** A programme's course + semester, e.g. course 1, semester 2 (D63). */
export interface Term {
  id: string;
  course: number;
  semester: number;
}

export interface ProgramOption extends Option {
  terms: Term[];
}

/** `program` and `term` are null for a teacher (D128). */
export interface ProfileView {
  university: InstitutionOption;
  program: Option | null;
  term: Term | null;
}

const termSelect = { id: true, course: true, semester: true } as const;

/** Student profile (D33, D63) and the active academic lists the onboarding form needs. */
@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}

  listUniversities(): Promise<InstitutionOption[]> {
    return this.prisma.university.findMany({
      where: { isActive: true },
      select: { id: true, name: true, city: true, kind: true },
      orderBy: { name: 'asc' },
    });
  }

  /** Active programmes of an active university, each with its active terms. */
  async listPrograms(universityId: string): Promise<ProgramOption[]> {
    const university = await this.prisma.university.findFirst({ where: { id: universityId, isActive: true } });
    if (!university) throw new NotFoundException();
    return this.prisma.program.findMany({
      where: { universityId, isActive: true },
      select: {
        id: true,
        name: true,
        terms: { where: { isActive: true }, select: termSelect, orderBy: [{ course: 'asc' }, { semester: 'asc' }] },
      },
      orderBy: { name: 'asc' },
    });
  }

  async get(userId: string): Promise<ProfileView | null> {
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId },
      include: { university: true, programTerm: { include: { program: true } } },
    });
    if (!profile) return null;
    const { university, programTerm: term } = profile;
    return {
      university: { id: university.id, name: university.name, city: university.city, kind: university.kind },
      program: term ? { id: term.program.id, name: term.program.name } : null,
      term: term ? { id: term.id, course: term.course, semester: term.semester } : null,
    };
  }

  /**
   * Creates or replaces the profile. A student's term and its programme must be
   * active and belong to the university. A teacher (D128) gives only an active
   * university or school; `asTeacher` on the first profile makes a student a teacher.
   */
  async upsert(userId: string, input: UpdateProfile): Promise<ProfileView> {
    // Registration (the first profile) needs the terms accepted (D111); an existing profile is edited without it.
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { role: true, termsAcceptedAt: true, profile: { select: { userId: true } } },
    });
    if (!input.acceptTerms && !user.termsAcceptedAt && !user.profile) {
      throw new BadRequestException('Terms of use must be accepted');
    }
    if (input.asTeacher && (user.profile || user.role !== 'STUDENT')) {
      throw new BadRequestException('Only a new student can register as a teacher');
    }
    const teacher = input.asTeacher === true || user.role === 'TEACHER';

    if (teacher) {
      if (input.programTermId) throw new BadRequestException('A teacher has no programme or term');
      const university = await this.prisma.university.findFirst({ where: { id: input.universityId, isActive: true } });
      if (!university) throw new BadRequestException('Not an active university');
    } else {
      if (!input.programTermId) throw new BadRequestException('Term is required');
      const term = await this.prisma.programTerm.findFirst({
        where: {
          id: input.programTermId,
          isActive: true,
          program: { isActive: true, universityId: input.universityId, university: { isActive: true } },
        },
      });
      if (!term) throw new BadRequestException('Term does not belong to an active university');
    }

    const data = { universityId: input.universityId, programTermId: teacher ? null : input.programTermId! };
    const userData = {
      ...(input.acceptTerms && !user.termsAcceptedAt && { termsAcceptedAt: new Date(), termsVersion: TERMS_VERSION }),
      ...(input.asTeacher && { role: 'TEACHER' as const }),
    };
    await this.prisma.$transaction([
      this.prisma.studentProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data }),
      ...(Object.keys(userData).length ? [this.prisma.user.update({ where: { id: userId }, data: userData })] : []),
    ]);
    const view = await this.get(userId);
    if (!view) throw new NotFoundException();
    return view;
  }

  async rename(userId: string, displayName: string): Promise<void> {
    await this.prisma.user.update({ where: { id: userId }, data: { displayName } });
  }
}
