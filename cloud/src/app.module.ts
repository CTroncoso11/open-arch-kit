import { Module, type DynamicModule } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AccountService } from './auth/account.service.js';
import { AuthController } from './auth/auth.controller.js';
import { ConnectController } from './auth/connect.controller.js';
import { ConnectService } from './auth/connect.service.js';
import { SessionsService } from './auth/sessions.service.js';
import { TokensController } from './auth/tokens.controller.js';
import { TicketsService } from './auth/tickets.service.js';
import { TokensService } from './auth/tokens.service.js';
import { CONFIG, type CloudConfig } from './config.js';
import { ConnectionsController } from './connections/connections.controller.js';
import { ConnectionsService } from './connections/connections.service.js';
import { DB, type Db } from './db/client.js';
import { AccessService } from './docs/access.service.js';
import { CleanupService } from './docs/cleanup.service.js';
import { DocsController } from './docs/docs.controller.js';
import { DocsService } from './docs/docs.service.js';
import { LinksService } from './docs/links.service.js';
import { EmbedController } from './embed/embed.controller.js';
import { VersionsService } from './docs/versions.service.js';
import { DocStore } from './sync/doc-store.js';
import { EventsController } from './events/events.controller.js';
import { EventsService } from './events/events.service.js';
import { McpController } from './mcp/mcp.controller.js';
import { AppRequestsController } from './oauth/app-requests.controller.js';
import { ClientsService } from './oauth/clients.service.js';
import { GrantsService } from './oauth/grants.service.js';
import { OauthController } from './oauth/oauth.controller.js';
import { PermissionsService } from './oauth/permissions.service.js';
import { PackagesController } from './packages/packages.controller.js';
import { PackagesService } from './packages/packages.service.js';
import { ReviewsService } from './packages/reviews.service.js';
import { RateLimitService } from './rate-limit.js';
import { RoomsService } from './sync/rooms.service.js';
import { TeamsController } from './teams/teams.controller.js';
import { TeamsService } from './teams/teams.service.js';

@Module({})
export class AppModule {
  static create(config: CloudConfig, db: Db): DynamicModule {
    return {
      module: AppModule,
      imports: [ScheduleModule.forRoot()],
      controllers: [AuthController, ConnectionsController, DocsController, EmbedController, TokensController, ConnectController, TeamsController, EventsController, PackagesController, ...(config.mcp ? [OauthController, AppRequestsController, McpController] : [])],
      providers: [
        { provide: CONFIG, useValue: config },
        { provide: DB, useValue: db },
        TokensService,
        TicketsService,
        ClientsService,
        GrantsService,
        PermissionsService,
        ConnectService,
        SessionsService,
        AccessService,
        DocStore,
        RoomsService,
        DocsService,
        VersionsService,
        LinksService,
        ConnectionsService,
        TeamsService,
        AccountService,
        CleanupService,
        RateLimitService,
        EventsService,
        PackagesService,
        ReviewsService,
      ],
    };
  }
}
