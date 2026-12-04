import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service.js';

export const updateProfileSchema = z.object({
  universityId: z.uuid(),
  programId: z.uuid(),
  courseYear: z.number().int().min(1).max(7),
});
export type UpdateProfile = z.infer<typeof updateProfileSchema>;

export const updateNameSchema = z.object({
  displayName: z.string().trim().min(1).max(100),
});

export interface Option {
  id: string;
  name: string;
}

export interface ProfileView {
  university: Option;
  faculty: Option;
  program: Option;
  courseYear: number;
}

/** Student profile (D33) and the active academic lists the onboarding form needs. */
@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}

  listUniversities(): Promise<Option[]> {
    return this.prisma.university.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  async listFaculties(universityId: string): Promise<Option[]> {
    const university = await this.prisma.university.findFirst({ where: { id: universityId, isActive: true } });
    if (!university) throw new NotFoundException();
    return this.prisma.faculty.findMany({
      where: { universityId, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  async listPrograms(facultyId: string): Promise<Option[]> {
    const faculty = await this.prisma.faculty.findFirst({
      where: { id: facultyId, isActive: true, university: { isActive: true } },
    });
    if (!faculty) throw new NotFoundException();
    return this.prisma.program.findMany({
      where: { facultyId, isActive: true },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  /** Active programmes of all active faculties of the university: the onboarding form picks a programme directly. */
  async listUniversityPrograms(universityId: string): Promise<Option[]> {
    const university = await this.prisma.university.findFirst({ where: { id: universityId, isActive: true } });
    if (!university) throw new NotFoundException();
    return this.prisma.program.findMany({
      where: { isActive: true, faculty: { universityId, isActive: true } },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  async get(userId: string): Promise<ProfileView | null> {
    const profile = await this.prisma.studentProfile.findUnique({
      where: { userId },
      include: { university: true, program: { include: { faculty: true } } },
    });
    if (!profile) return null;
    const { university, program } = profile;
    return {
      university: { id: university.id, name: university.name },
      faculty: { id: program.faculty.id, name: program.faculty.name },
      program: { id: program.id, name: program.name },
      courseYear: profile.courseYear,
    };
  }

  /** Creates or replaces the profile. The programme must be active and belong to the university. */
  async upsert(userId: string, input: UpdateProfile): Promise<ProfileView> {
    const program = await this.prisma.program.findFirst({
      where: {
        id: input.programId,
        isActive: true,
        faculty: { isActive: true, universityId: input.universityId, university: { isActive: true } },
      },
    });
    if (!program) throw new BadRequestException('Program does not belong to an active university');

    const data = { universityId: input.universityId, programId: input.programId, courseYear: input.courseYear };
    await this.prisma.studentProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    const view = await this.get(userId);
    if (!view) throw new NotFoundException();
    return view;
  }

  async rename(userId: string, displayName: string): Promise<void> {
    await this.prisma.user.update({ where: { id: userId }, data: { displayName } });
  }
}
