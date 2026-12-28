import assert from 'node:assert/strict';
import { parseAmountFromText } from './crmAnnouncementsGenerator.ts';

// Persisted November monthly copy must parse to a non-zero quote for the generator gate.
{
  const content = 'Aman Nirmal topped November 2026 with ₹76.73L in gross bookings.';
  const parsed = parseAmountFromText(content);
  assert.equal(parsed.formatted, '₹76.73L');
  assert.ok(parsed.valueInr > 0);
}

{
  const content = 'Aman Nirmal topped the week of 14–20 Dec with ₹13.15L in gross bookings.';
  const parsed = parseAmountFromText(content);
  assert.equal(parsed.formatted, '₹13.15L');
}

console.log('hallwayPeriodPerformerCards.test.mjs: ok');