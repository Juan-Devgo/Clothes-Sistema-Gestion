import type { AccountRepository, NewAccount } from '@/domain/account/account-repository';
import type { AccountDao } from '../dao/account-dao';
import { translateConstraintViolation } from '../sqlite-errors';

export class SqliteAccountRepository implements AccountRepository {
  constructor(private readonly dao: AccountDao) {}

  open(account: NewAccount): void {
    translateConstraintViolation(() =>
      this.dao.insert({ id: account.id, customer_id: account.customerId, created_at: account.createdAt }),
    );
  }
}
