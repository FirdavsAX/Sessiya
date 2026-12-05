import { Module } from '@nestjs/common';
import { ProfileController } from './profile.controller.js';
import { PointsService } from './points.service.js';
import { RankingService } from './ranking.service.js';
import { ProfileService } from './profile.service.js';

@Module({
  controllers: [ProfileController],
  providers: [ProfileService, PointsService, RankingService],
})
export class ProfileModule {}
