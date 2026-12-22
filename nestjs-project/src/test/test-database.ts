/** The only database the suites may touch. Recreated by `global-setup.ts`. */
export const TEST_DATABASE = 'streamtube_test';

/** The suites erase data, so any other destination is refused beforehand. */
export function assertTestDatabase(name: unknown): void {
  if (name !== TEST_DATABASE) {
    throw new Error(
      `Refusing to run tests on database "${String(name)}": only "${TEST_DATABASE}" is allowed`,
    );
  }
}
