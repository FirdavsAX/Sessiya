import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthContext } from '../auth/sessions.service.js';
import {
  listUsersSchema,
  setRoleSchema,
  UsersAdminService,
  type AdminUser,
  type ListUsers,
  type SetRole,
} from './users-admin.service.js';

/** Admin list of users and role changes (D67). SUPER_ADMIN passes too. */
@Controller('admin/users')
@Roles('ADMIN')
export class UsersAdminController {
  constructor(private readonly users: UsersAdminService) {}

  @Get()
  list(@Query({ schema: listUsersSchema }) query: ListUsers): Promise<AdminUser[]> {
    return this.users.list(query);
  }

  @Patch(':id/role')
  setRole(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: setRoleSchema }) body: SetRole,
  ): Promise<AdminUser> {
    return this.users.setRole(auth.user, id, body);
  }
}
