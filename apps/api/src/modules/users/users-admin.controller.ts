import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { CurrentAuth } from '../auth/auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import type { AuthContext } from '../auth/sessions.service.js';
import {
  blockSchema,
  listUsersSchema,
  setRoleSchema,
  UsersAdminService,
  type AdminUser,
  type AdminUserRow,
  type Block,
  type UserCard,
  type ListUsers,
  type SetRole,
} from './users-admin.service.js';

/** Admin list of users, user card, blocking and role changes (D67). SUPER_ADMIN passes too. */
@Controller('admin/users')
@Roles('ADMIN')
export class UsersAdminController {
  constructor(private readonly users: UsersAdminService) {}

  @Get()
  list(@Query({ schema: listUsersSchema }) query: ListUsers): Promise<AdminUserRow[]> {
    return this.users.list(query);
  }

  @Get(':id')
  card(@Param('id', ParseUUIDPipe) id: string): Promise<UserCard> {
    return this.users.card(id);
  }

  @Post(':id/block')
  block(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: blockSchema }) body: Block,
  ): Promise<AdminUser> {
    return this.users.block(auth.user, id, body);
  }

  /** POST, not DELETE: the row stays, anonymised (D36). */
  @Post(':id/delete')
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: blockSchema }) body: Block,
  ): Promise<AdminUser> {
    return this.users.remove(auth.user, id, body);
  }

  @Post(':id/unblock')
  unblock(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: blockSchema }) body: Block,
  ): Promise<AdminUser> {
    return this.users.unblock(auth.user, id, body);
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
