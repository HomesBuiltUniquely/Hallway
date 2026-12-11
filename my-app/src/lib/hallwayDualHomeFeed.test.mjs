import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const {
  corridorActsAsDesign,
  isDualCorridorUser,
  resolveHomeCorridorFeedForUser,
} = require('./hallwayDualHomeFeed.ts');

assert.equal(isDualCorridorUser({ name: 'Ranjith', email: 'r@hubinterior.com', role: 'ADMIN' }), true);
assert.equal(isDualCorridorUser({ name: 'Sales', role: 'SALES_EXECUTIVE' }), false);

assert.equal(
  corridorActsAsDesign(
    { dualModuleAccess: true, name: 'Dorothy', email: 'd@hubinterior.com', role: 'ADMIN', department: 'Design' },
    'crm'
  ),
  false
);
assert.equal(
  corridorActsAsDesign(
    { dualModuleAccess: true, name: 'Dorothy', email: 'd@hubinterior.com', role: 'ADMIN', department: 'Design' },
    'design'
  ),
  true
);

assert.equal(
  resolveHomeCorridorFeedForUser({
    name: 'Susmita',
    email: 'susmita@hubinterior.com',
    role: 'ADMIN',
    department: 'Sales',
  }),
  'design'
);

console.log('hallwayDualHomeFeed.test.mjs: ok');