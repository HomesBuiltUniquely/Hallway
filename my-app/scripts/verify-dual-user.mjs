/**
 * Probes CRM + Design login with one password for a dual-module candidate.
 * Usage: node scripts/verify-dual-user.mjs <email-or-username> [password]
 * Password may be omitted if HALLWAY_VERIFY_PASSWORD is set in the environment.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const identifier = process.argv[2];
const password = process.argv[3] || process.env.HALLWAY_VERIFY_PASSWORD || '';

if (!identifier || !password) {
  console.error(
    'Usage: node scripts/verify-dual-user.mjs <email-or-username> [password]\n' +
      'Or set HALLWAY_VERIFY_PASSWORD in the environment.'
  );
  process.exit(2);
}

const { resolveDualModuleIdentity } = require('../src/lib/hallwayLinkedIdentity.ts');
const { probeDualModulePassword } = require('../src/lib/hallwayModuleAuth.ts');

const identity = await resolveDualModuleIdentity(identifier);
const probe = await probeDualModulePassword(identity, password);

const out = {
  dualGranted: identity.dualGranted,
  canonicalEmail: identity.canonicalEmail,
  crmOk: probe.crmOk,
  designOk: probe.designOk,
  passwordPairInSync: probe.passwordPairInSync,
};

console.log(JSON.stringify(out, null, 2));
process.exit(probe.passwordPairInSync ? 0 : 1);