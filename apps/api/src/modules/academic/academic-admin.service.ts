import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';

const name = z.string().trim().min(1).max(200);

export const createUniversitySchema = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60),
  name,
  city: z.string().trim().min(1).max(100),
  isActive: z.boolean().optional(),
});
export const updateUniversitySchema = createUniversitySchema.partial();

export const createProgramSchema = z.object({ name, isActive: z.boolean().optional() });
export const updateProgramSchema = createProgramSchema.partial();

/** "N-kurs M-semestr" (D63): course 1–7, semester 1–2 within the course. */
export const createTermSchema = z.object({
  course: z.number().int().min(1).max(7),
  semester: z.number().int().min(1).max(2),
  isActive: z.boolean().optional(),
});
export const updateTermSchema = createTermSchema.partial();

export type CreateUniversity = z.infer<typeof createUniversitySchema>;
export type UpdateUniversity = z.infer<typeof updateUniversitySchema>;
export type CreateProgram = z.infer<typeof createProgramSchema>;
export type UpdateProgram = z.infer<typeof updateProgramSchema>;
export type CreateTerm = z.infer<typeof createTermSchema>;
export type UpdateTerm = z.infer<typeof updateTermSchema>;

export interface AdminUniversity {
  id: string;
  slug: string;
  name: string;
  city: string;
  isActive: boolean;
}
export interface AdminTerm {
  id: string;
  course: number;
  semester: number;
  isActive: boolean;
}
export interface AdminProgram {
  id: string;
  name: string;
  isActive: boolean;
  terms: AdminTerm[];
}

const universitySelect = { id: true, slug: true, name: true, city: true, isActive: true } as const;
const termSelect = { id: true, course: true, semester: true, isActive: true } as const;
const programSelect = {
  id: true,
  name: true,
  isActive: true,
  terms: { select: termSelect, orderBy: [{ course: 'asc' }, { semester: 'asc' }] },
} satisfies Prisma.ProgramSelect;

/**
 * Admin side of the academic structure (D63): university → programme → term.
 * Nothing is deleted; isActive hides an item from students. Duplicates answer 409.
 */
@Injectable()
export class AcademicAdminService {
  constructor(private readonly prisma: PrismaService) {}

  listUniversities(): Promise<AdminUniversity[]> {
    return this.prisma.university.findMany({ select: universitySelect, orderBy: { name: 'asc' } });
  }

  createUniversity(input: CreateUniversity): Promise<AdminUniversity> {
    return unique('A university with this slug already exists', () =>
      this.prisma.university.create({ data: input, select: universitySelect }),
    );
  }

  updateUniversity(id: string, input: UpdateUniversity): Promise<AdminUniversity> {
    return unique('A university with this slug already exists', () =>
      this.prisma.university.update({ where: { id }, data: input, select: universitySelect }),
    );
  }

  async listPrograms(universityId: string): Promise<AdminProgram[]> {
    await this.prisma.university.findUniqueOrThrow({ where: { id: universityId } }).catch(notFound);
    return this.prisma.program.findMany({ where: { universityId }, select: programSelect, orderBy: { name: 'asc' } });
  }

  createProgram(universityId: string, input: CreateProgram): Promise<AdminProgram> {
    return unique('This university already has a programme with this name', () =>
      this.prisma.program.create({ data: { universityId, ...input }, select: programSelect }),
    );
  }

  updateProgram(id: string, input: UpdateProgram): Promise<AdminProgram> {
    return unique('This university already has a programme with this name', () =>
      this.prisma.program.update({ where: { id }, data: input, select: programSelect }),
    );
  }

  createTerm(programId: string, input: CreateTerm): Promise<AdminTerm> {
    return unique('This programme already has this course and semester', () =>
      this.prisma.programTerm.create({ data: { programId, ...input }, select: termSelect }),
    );
  }

  updateTerm(id: string, input: UpdateTerm): Promise<AdminTerm> {
    return unique('This programme already has this course and semester', () =>
      this.prisma.programTerm.update({ where: { id }, data: input, select: termSelect }),
    );
  }
}

function notFound(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') throw new NotFoundException();
  throw err;
}

/** Maps Prisma's unique (P2002), missing parent (P2003) and missing row (P2025) errors to HTTP errors. */
async function unique<T>(message: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2002') throw new ConflictException(message);
      if (err.code === 'P2003' || err.code === 'P2025') throw new NotFoundException();
    }
    throw err;
  }
}
