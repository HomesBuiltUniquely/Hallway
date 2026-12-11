import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** @type {typeof import('./hallwayHomeFeed')} */
const { defaultHomeFeedSource } = require('./hallwayHomeFeed.ts');

assert.equal(defaultHomeFeedSource({ name: 'Ranjith Raj', email: 'ranjith@hubinterior.com', role: 'SUPER_ADMIN' }), 'crm');
assert.equal(defaultHomeFeedSource({ name: 'Susmita', email: 'susmita@hubinterior.com', role: 'ADMIN' }), 'design');
assert.equal(
  defaultHomeFeedSource({
    dualModuleAccess: true,
    defaultHomeFeed: 'design',
    name: 'Dorothy',
    email: 'dorothy@hubinterior.com',
    role: 'ADMIN',
  }),
  'design'
);
assert.equal(defaultHomeFeedSource({ name: 'Sales Exec', role: 'SALES_EXECUTIVE' }), 'crm');

console.log('hallwayDualLogin.test.mjs: ok');