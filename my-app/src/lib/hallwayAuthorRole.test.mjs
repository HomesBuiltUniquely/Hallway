/**
 * Role formatting + generic detection — run: npm run test:author-role
 */
import assert from 'node:assert/strict';

const GENERIC_ROLE_KEYS = new Set([
  '',
  'hub',
  'team',
  'member',
  'team member',
  'hub member',
  'user',
  'crm lead',
  'crm_lead',
]);

function formatJobRole(role) {
  const r = String(role || '').trim();
  if (!r || GENERIC_ROLE_KEYS.has(r.toLowerCase())) return '';
  if (/sales[_\s-]?manager/i.test(r) || r.toUpperCase() === 'SALES_MANAGER') return 'Sales Manager';
  if (/sales[_\s-]?executive/i.test(r) || r.toUpperCase() === 'SALES_EXECUTIVE') return 'Sales Executive';
  if (/presales[_\s-]?manager/i.test(r)) return 'Presales Manager';
  if (
    /territor(y|ial)[_\s-]?design[_\s-]?manager/i.test(r) ||
    r.toUpperCase() === 'TERRITORY_DESIGN_MANAGER' ||
    r.toUpperCase() === 'TERRITORIAL_DESIGN_MANAGER'
  ) {
    return 'Territory Design Manager';
  }
  if (/design[_\s-]?manager/i.test(r)) return 'Design Manager';
  if (/design[_\s-]?lead/i.test(r)) return 'Design Lead';
  if (/designer/i.test(r) && !/manager/i.test(r)) return 'Designer';
  return r
    .replace(/_/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function isGenericAuthorRole(role) {
  const r = String(role || '').trim();
  if (!r) return true;
  if (GENERIC_ROLE_KEYS.has(r.toLowerCase())) return true;
  return !formatJobRole(r);
}

assert.equal(formatJobRole('SALES_EXECUTIVE'), 'Sales Executive');
assert.equal(formatJobRole('sales_manager'), 'Sales Manager');
assert.equal(formatJobRole('DESIGNER'), 'Designer');
assert.equal(formatJobRole('TERRITORY_DESIGN_MANAGER'), 'Territory Design Manager');
assert.equal(formatJobRole('territorial_design_manager'), 'Territory Design Manager');
assert.equal(formatJobRole('Design Manager'), 'Design Manager');
assert.equal(formatJobRole('Hub'), '');
assert.equal(formatJobRole('Team member'), '');
assert.equal(formatJobRole('CRM Lead'), '');

assert.equal(isGenericAuthorRole('Hub'), true);
assert.equal(isGenericAuthorRole('Team Member'), true);
assert.equal(isGenericAuthorRole('CRM Lead'), true);
assert.equal(isGenericAuthorRole(''), true);
assert.equal(isGenericAuthorRole('Sales Executive'), false);
assert.equal(isGenericAuthorRole('SALES_EXECUTIVE'), false);

console.log('hallwayAuthorRole.test.mjs: ok');
