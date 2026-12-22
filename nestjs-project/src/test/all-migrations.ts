import { CreateUsersAndChannels1775687773260 } from '../database/migrations/1775687773260-CreateUsersAndChannels';
import { CreateAuthTokens1777579850478 } from '../database/migrations/1777579850478-CreateAuthTokens';
import { CreateVideos1797893141182 } from '../database/migrations/1797893141182-CreateVideos';

/** Listed by hand: ts-jest does not resolve the glob used by the TypeORM CLI. */
export const ALL_MIGRATIONS = [
  CreateUsersAndChannels1775687773260,
  CreateAuthTokens1777579850478,
  CreateVideos1797893141182,
];
