import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const {
  computeDualGranted,
  isCrmAdminRoleForDual,
  isDesignAdminRoleForDual,
  parseHallwayDualModuleFlag,
  passwordPairInSync,
  defaultHomeFeedFromCrmColumn,
} = require('./hallwayDualModulePolicy.ts');

assert.equal(isCrmAdminRoleForDual('ADMIN'), true);
assert.equal(isCrmAdminRoleForDual('SALES_EXECUTIVE'), false);
assert.equal(isDesignAdminRoleForDual('ADMIN'), true);
assert.equal(isDesignAdminRoleForDual('DESIGNER'), false);
assert.equal(parseHallwayDualModuleFlag(1), true);
assert.equal(parseHallwayDualModuleFlag(0), false);
assert.equal(passwordPairInSync(true, true), true);
assert.equal(passwordPairInSync(true, false), false);
assert.equal(defaultHomeFeedFromCrmColumn('design'), 'design');
assert.equal(defaultHomeFeedFromCrmColumn(null), 'crm');

const baseCrm = {
  id: 1,
  email: 'dorothy@hubinterior.com',
  username: 'dorothy',
  full_name: 'Dorothy',
  role: 'ADMIN',
  active: 1,
  hallway_dual_module: 1,
};
const designUser = { id: 9, email: 'dorothy@hubinterior.com', role: 'ADMIN' };

assert.equal(
  computeDualGranted({
    crmUser: baseCrm,
    designUser,
    canonicalEmail: 'dorothy@hubinterior.com',
  }),
  true
);

assert.equal(
  computeDualGranted({
    crmUser: { ...baseCrm, hallway_dual_module: 0 },
    designUser,
    canonicalEmail: 'dorothy@hubinterior.com',
  }),
  false
);

assert.equal(
  computeDualGranted({
    crmUser: baseCrm,
    designUser: { ...designUser, role: 'DESIGNER' },
    canonicalEmail: 'dorothy@hubinterior.com',
  }),
  false
);

console.log('hallwayDualModulePolicy.test.mjs: ok');