import { after, mock } from 'node:test';
import Database from 'better-sqlite3';

// Both the manager and its read-only facade delegate to the native driver.
// Observe that common path in the isolated test process without mutating the facade.
export function watchSqlitePrepare(connection, observe) {
  const name = connection.name;
  const prepare = Database.prototype.prepare;
  const spy = mock.method(Database.prototype, 'prepare', function (sql, ...args) {
    if (this.name === name) observe(sql);
    return prepare.call(this, sql, ...args);
  });
  after(() => spy.mock.restore());
}
