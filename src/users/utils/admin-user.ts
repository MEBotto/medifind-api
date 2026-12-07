import { User } from '../models/User';
import { toPublicUser } from './public-user';

export const toAdminUser = (user: User) => ({
  ...toPublicUser(user), active: user.active, pharmacyId: user.pharmacy?.id ?? null,
  pharmacyName: user.pharmacy?.name ?? null, firstName: user.person?.name ?? null,
  lastName: user.person?.surname ?? null,
});
