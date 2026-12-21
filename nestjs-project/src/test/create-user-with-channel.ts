import { DataSource } from 'typeorm';
import { Channel } from '../channels/entities/channel.entity';
import { User } from '../users/entities/user.entity';

export async function createUserWithChannel(
  dataSource: DataSource,
  nickname: string,
): Promise<{ user: User; channel: Channel }> {
  const user = await dataSource.getRepository(User).save({
    email: `${nickname}@example.com`,
    password: 'hashed',
    is_confirmed: true,
  });
  const channel = await dataSource
    .getRepository(Channel)
    .save({ name: nickname, nickname, user_id: user.id });
  return { user, channel };
}
