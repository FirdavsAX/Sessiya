import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { ProfileModule } from './modules/profile/profile.module.js';
import { AcademicModule } from './modules/academic/academic.module.js';
import { QuestionsModule } from './modules/questions/questions.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { AccessModule } from './modules/access/access.module.js';
import { CatalogModule } from './modules/catalog/catalog.module.js';
import { AttemptsModule } from './modules/attempts/attempts.module.js';
import { DuelModule } from './modules/duel/duel.module.js';
import { DesktopModule } from './modules/desktop/desktop.module.js';
import { CollectionsModule } from './modules/collections/collections.module.js';
import { PermissionsModule } from './modules/permissions/permissions.module.js';
import { AssessmentsModule } from './modules/assessments/assessments.module.js';
import { ParticipationModule } from './modules/participation/participation.module.js';
import { AssessmentAttemptsModule } from './modules/assessment-attempts/assessment-attempts.module.js';
import { ImagesModule } from './modules/images/images.module.js';
import { AssessmentResultsModule } from './modules/assessment-results/assessment-results.module.js';

@Module({
  imports: [ConfigModule, PrismaModule, AuthModule, HealthModule, ProfileModule, AcademicModule, UsersModule, QuestionsModule, AccessModule, CatalogModule, AttemptsModule, DuelModule, DesktopModule, CollectionsModule, PermissionsModule, AssessmentsModule, ParticipationModule, AssessmentAttemptsModule, AssessmentResultsModule, ImagesModule],
})
export class AppModule {}
