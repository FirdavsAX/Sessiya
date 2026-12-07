import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import type { InstitutionKind } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';

export const updateProfileSchema = z.object({
  universityId: z.uuid(),
  programTermId: z.uuid(),
});
export type UpdateProfile = z.infer<typeof updateProfileSchema>;

export const updateNameSchema = z.object({
  displayName: z.string().trim().min(1).max(100),
});

export interface Option {
  id: string;
  name: string;
}

/** University or school (D111); the onboarding form splits the list by kind. */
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

export interface ProfileView {
  university: InstitutionOption;
  program: Option;
  term: Term;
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
      program: { id: term.program.id, name: term.program.name },
      term: { id: term.id, course: term.course, semester: term.semester },
    };
  }

  /** Creates or replaces the profile. The term and its programme must be active and belong to the university. */
  async upsert(userId: string, input: UpdateProfile): Promise<ProfileView> {
    const term = await this.prisma.programTerm.findFirst({
      where: {
        id: input.programTermId,
        isActive: true,
        program: { isActive: true, universityId: input.universityId, university: { isActive: true } },
      },
    });
    if (!term) throw new BadRequestException('Term does not belong to an active university');

    const data = { universityId: input.universityId, programTermId: input.programTermId };
    await this.prisma.studentProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    const view = await this.get(userId);
    if (!view) throw new NotFoundException();
    return view;
  }

  async rename(userId: string, displayName: string): Promise<void> {
    await this.prisma.user.update({ where: { id: userId }, data: { displayName } });
  }
}
