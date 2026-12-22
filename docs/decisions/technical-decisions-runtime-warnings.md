# Technical Decisions — Runtime Warnings of the Backend

**Date:** 2026-12-22
**Scope:** `nestjs-project/`. Maintenance of phase 03, with no change in API behavior.

An independent review of commit `14c953a` found two warnings while the tests ran. Both were fixed at their cause; no warning is hidden.

| Package | Before | After |
|---|---|---|
| `typeorm` | 0.3.28 | 0.3.31 |
| `jest` | 30.3.0 | 30.5.2 |
| Node.js (image) | 25.6.0 | 24.24.0 |

## TD-01: Concurrent queries on one PostgreSQL connection

**Cause:** `pg` 8 warns when a query is sent while another one is already waiting on the same connection; `pg` 9 will refuse it. When synchronizing tables, TypeORM 0.3.28 reads columns, constraints, indices and foreign keys at the same time. Only the tests synchronized; the application never did.

**Decision:** update to TypeORM 0.3.31, which runs those four queries one by one, **and** create the test tables only from the migrations.

**Why both:** the update alone removes the warning today. However, 0.3.31 still reads `enum` columns at the same time: a test with two of them gives no warning, and with three it comes back. The project has two (`videos.status` and `verification_tokens.type`). Without `synchronize`, the tests also fail when an entity changes and its migration is missing.

**Not chosen:** TypeORM 1.x, a major version that is not needed for this fix; and updating `pg`, because the queries were started by TypeORM.

## TD-02: `localStorage` read by Jest

**Cause:** Node 25 turns Web Storage on by default. When Jest 30.3.0 cleans up a test environment, it reads every global, `localStorage` included, and Node warns because no file was given to it.

**Decision:** update Jest to 30.5.2. The fix is in Jest since 30.4.0. `ts-jest` stays on 29.4.6, which accepts Jest 30.

## TD-03: Node.js version

**Cause:** Node 25 reached its end of life on 2026-06-01, so it gets no more security fixes.

**Decision:** Node 24.24.0, an LTS line supported until 2028-04-30. The image keeps Debian 12 and FFmpeg 5.1.9. This is independent from TD-02: the Jest update removes the warning on Node 25 as well.

**Not chosen:** Node 26, LTS since 2026-10-28. It was not evaluated: Node 24 was enough to leave an unsupported version, and moving to a newer major line deserves its own change.

**After pulling this change:** rebuild the image with `docker compose build` and run `npm install` in the container.

**Known notice:** npm 11.21, shipped with this Node, lists the packages that have install scripts and are not in `allowScripts`. It is information about supply chain, not an error, and it was left visible.

## References

- [TypeORM changelog](https://github.com/typeorm/typeorm/blob/master/CHANGELOG.md), version 0.3.29, and [typeorm/typeorm#12105](https://github.com/typeorm/typeorm/issues/12105)
- [Jest changelog](https://github.com/jestjs/jest/blob/main/CHANGELOG.md), version 30.4.0, and [jestjs/jest#16086](https://github.com/jestjs/jest/pull/16086)
- [Node.js release schedule](https://github.com/nodejs/Release/blob/main/schedule.json)
