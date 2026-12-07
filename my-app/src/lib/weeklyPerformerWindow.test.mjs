/**
 * Weekly performer IST windows — run: npm run test:weekly-performer
 */
import assert from 'node:assert/strict';

function addDaysYmd(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function istYmdFromDate(now) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

function dayOfWeekIst(ymd) {
  return new Date(`${ymd}T12:00:00+05:30`).getUTCDay();
}

function displayWeekBounds(now = new Date()) {
  const today = istYmdFromDate(now);
  const dow = dayOfWeekIst(today);
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  const mondayYmd = addDaysYmd(today, diffToMonday);
  const sundayYmd = addDaysYmd(mondayYmd, 6);
  return { mondayYmd, sundayYmd };
}

function scoringWeekBounds(now = new Date()) {
  const display = displayWeekBounds(now);
  const mondayYmd = addDaysYmd(display.mondayYmd, -7);
  const sundayYmd = addDaysYmd(mondayYmd, 6);
  return { mondayYmd, sundayYmd };
}

function formatScoredWeekLabel(mondayYmd, sundayYmd) {
  const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const [, sm, sd] = mondayYmd.split('-').map(Number);
  const [, em, ed] = sundayYmd.split('-').map(Number);
  if (sm === em) return `${sd}–${ed} ${MONTH[em - 1]}`;
  return `${sd} ${MONTH[sm - 1]} – ${ed} ${MONTH[em - 1]}`;
}

// Mon 23 Nov 2026 display → score 16–22 Nov
{
  const now = new Date('2026-11-23T10:00:00+05:30');
  const display = displayWeekBounds(now);
  const scoring = scoringWeekBounds(now);
  assert.equal(display.mondayYmd, '2026-11-23');
  assert.equal(display.sundayYmd, '2026-11-29');
  assert.equal(scoring.mondayYmd, '2026-11-16');
  assert.equal(scoring.sundayYmd, '2026-11-22');
  assert.equal(formatScoredWeekLabel(scoring.mondayYmd, scoring.sundayYmd), '16–22 Nov');
}

// Mon 16 Nov display → score 9–15 Nov (prior completed week)
{
  const now = new Date('2026-11-16T00:05:00+05:30');
  const scoring = scoringWeekBounds(now);
  assert.equal(scoring.mondayYmd, '2026-11-09');
  assert.equal(scoring.sundayYmd, '2026-11-15');
}

// Sun 22 Nov still display week 16–22, scoring still 9–15
{
  const now = new Date('2026-11-22T23:30:00+05:30');
  const display = displayWeekBounds(now);
  const scoring = scoringWeekBounds(now);
  assert.equal(display.mondayYmd, '2026-11-16');
  assert.equal(scoring.mondayYmd, '2026-11-09');
}

// Cross-month: Mon 2 Feb 2026 display → score Jan 26 – Feb 1
{
  const now = new Date('2026-02-02T12:00:00+05:30');
  const scoring = scoringWeekBounds(now);
  assert.equal(scoring.mondayYmd, '2026-01-26');
  assert.equal(scoring.sundayYmd, '2026-02-01');
  assert.equal(formatScoredWeekLabel(scoring.mondayYmd, scoring.sundayYmd), '26 Jan – 1 Feb');
}

// Card id keys off scoring Monday
{
  const scoringMonday = '2026-11-16';
  assert.equal(`crm-weekly-top-${scoringMonday}`, 'crm-weekly-top-2026-11-16');
}

const PROGRAM_START = displayWeekBounds(new Date('2026-11-28T12:00:00+05:30')).mondayYmd;

// Program reset Nov 28 2026 — 16–22 card hidden; first publish after current week ends
{
  const now = new Date('2026-11-28T15:00:00+05:30');
  const scoring = scoringWeekBounds(now);
  assert.equal(scoring.mondayYmd, '2026-11-16');
  assert.ok(scoring.mondayYmd < PROGRAM_START);
}

// Monday 10:00 IST publish (Mon 30 Nov → score 23–29 Nov)
{
  const display = displayWeekBounds(new Date('2026-11-30T10:00:00+05:30'));
  const publishedAt = `${display.mondayYmd}T10:00:00+05:30`;
  assert.equal(publishedAt, '2026-11-30T10:00:00+05:30');
  const before = new Date('2026-11-30T09:30:00+05:30').getTime();
  const after = new Date(publishedAt).getTime();
  assert.ok(before < after);
}

const WEEKLY_PUBLISH_HOUR = 10;

function isPastWeeklyPublishGateIst(now) {
  const display = displayWeekBounds(now);
  const today = istYmdFromDate(now);
  if (today < display.mondayYmd) return false;
  if (today > display.mondayYmd) return true;
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      hour12: false,
    }).format(now)
  );
  return Number.isFinite(hour) && hour >= WEEKLY_PUBLISH_HOUR;
}

function shouldPublishWeekly(now) {
  const scoring = scoringWeekBounds(now);
  if (!scoring.mondayYmd || scoring.mondayYmd < PROGRAM_START) return false;
  return isPastWeeklyPublishGateIst(now);
}

// Mon 7 Dec 2026 display week → score 30 Nov – 6 Dec; gate at 10am
{
  assert.equal(shouldPublishWeekly(new Date('2026-12-07T09:30:00+05:30')), false);
  assert.equal(shouldPublishWeekly(new Date('2026-12-07T10:00:00+05:30')), true);
  assert.equal(shouldPublishWeekly(new Date('2026-12-07T12:00:00+05:30')), true);
  const scoring = scoringWeekBounds(new Date('2026-12-07T12:00:00+05:30'));
  assert.equal(scoring.mondayYmd, '2026-11-30');
  assert.equal(`crm-weekly-top-${scoring.mondayYmd}`, 'crm-weekly-top-2026-11-30');
}

console.log('weeklyPerformerWindow.test.mjs: ok');