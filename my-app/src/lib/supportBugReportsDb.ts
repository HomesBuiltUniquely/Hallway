import { randomUUID } from 'node:crypto';
import { getDatabaseTargetInfo, getPool } from './db';
import type {
  ApiBugModule,
  ApiBugSeverity,
  ApiBugStatus,
  BugActivityEventDto,
  BugCommentDto,
  BugEvidenceDto,
  BugInternalNoteDto,
  BugReportAdminDetailDto,
  BugReportDetailDto,
  BugReportListItemDto,
  BugType,
  ReportBugRequestDto,
} from '../types/supportBugApi';
import type { SupportBugActorDto } from '../types/supportBugApi';
import { reporterIdFromActor } from './bugApiAuth';
import { normalizeBugTicketId } from './bugReportFilters';
import { resolveAttachmentIds } from './supportBugEvidence';
import {
  autoResolvedActivity,
  canEmployeeReopen,
  mysqlDatetime,
  reopenDeadlineFromSolvedAt,
} from './supportBugWorkflow';

let schemaReady: Promise<void> | null = null;

export async function ensureSupportBugReportsTable(): Promise<void> {
  if (schemaReady) return schemaReady;
  schemaReady = (async () => {
    const pool = getPool();
    await pool.query(`
      CREATE TABLE IF NOT EXISTS support_bug_reports (
        id VARCHAR(32) PRIMARY KEY,
        issue_title VARCHAR(512) NOT NULL,
        issue_type VARCHAR(64) NOT NULL,
        module VARCHAR(64) NOT NULL,
        reporter_id VARCHAR(255) NOT NULL,
        reporter_name VARCHAR(255) NOT NULL,
        manager_id VARCHAR(255) NULL,
        suggested_severity VARCHAR(16) NOT NULL,
        severity VARCHAR(16) NOT NULL,
        status VARCHAR(32) NOT NULL DEFAULT 'Reported',
        description MEDIUMTEXT NOT NULL,
        expected_behaviour MEDIUMTEXT NOT NULL,
        steps_to_reproduce MEDIUMTEXT NOT NULL,
        evidence JSON NOT NULL,
        public_comments JSON NOT NULL,
        internal_notes JSON NOT NULL,
        activity JSON NOT NULL,
        fix_reference VARCHAR(512) NULL,
        resolution_summary MEDIUMTEXT NULL,
        super_admin_public_update MEDIUMTEXT NULL,
        duplicate_of_id VARCHAR(32) NULL,
        reported_at DATETIME NOT NULL,
        last_updated_at DATETIME NOT NULL,
        resolved_at DATETIME NULL,
        solved_at DATETIME NULL,
        reopen_deadline_at DATETIME NULL,
        INDEX idx_support_bugs_reporter (reporter_id),
        INDEX idx_support_bugs_status (status),
        INDEX idx_support_bugs_module (module),
        INDEX idx_support_bugs_reported (reported_at),
        INDEX idx_support_bugs_solved (solved_at),
        INDEX idx_support_bugs_reopen (reopen_deadline_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await migrateSupportBugReportsColumns(pool);
    await pool.query(
      `UPDATE support_bug_reports SET status = 'Resolved' WHERE status = 'Closed'`
    );
  })();
  return schemaReady;
}

async function migrateSupportBugReportsColumns(pool: ReturnType<typeof getPool>) {
  const alters: string[] = [
    'ADD COLUMN manager_id VARCHAR(255) NULL',
    'ADD COLUMN steps_to_reproduce MEDIUMTEXT NOT NULL DEFAULT \'\'',
    'ADD COLUMN solved_at DATETIME NULL',
    'ADD COLUMN reopen_deadline_at DATETIME NULL',
  ];
  for (const clause of alters) {
    try {
      await pool.query(`ALTER TABLE support_bug_reports ${clause}`);
    } catch {
      /* column exists */
    }
  }
}

export async function applySupportBugAutoResolve(): Promise<number> {
  await ensureSupportBugReportsTable();
  const pool = getPool();
  const now = new Date();
  const stamp = mysqlDatetime(now);
  const atIso = toIsoFromMysql(stamp);
  const [rows] = (await pool.query(
    `SELECT id, activity FROM support_bug_reports
     WHERE status = 'Solved'
       AND reopen_deadline_at IS NOT NULL
       AND reopen_deadline_at < ?
       AND reopen_deadline_at > '1970-01-01'`,
    [stamp]
  )) as [{ id: string; activity: string }[], unknown];
  const list = Array.isArray(rows) ? rows : [];
  for (const row of list) {
    const activity = parseJson<BugActivityEventDto[]>(row.activity, []);
    activity.push(autoResolvedActivity(atIso));
    await pool.query(
      `UPDATE support_bug_reports SET status = 'Resolved', resolved_at = ?, last_updated_at = ?, activity = ? WHERE id = ?`,
      [stamp, stamp, JSON.stringify(activity), row.id]
    );
  }
  return list.length;
}

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function nowMysqlDatetime(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function toIsoFromMysql(dt: string): string {
  if (!dt) return new Date().toISOString();
  return dt.includes('T') ? dt : `${dt.replace(' ', 'T')}Z`;
}

async function nextTicketId(): Promise<string> {
  const pool = getPool();
  const [rows] = (await pool.query(
    `SELECT id FROM support_bug_reports
     WHERE id REGEXP '^BUG-[0-9]+$'
     ORDER BY CAST(SUBSTRING(id, 5) AS UNSIGNED) DESC
     LIMIT 1`
  )) as [{ id: string }[], unknown];
  const top = Array.isArray(rows) && rows[0]?.id ? parseInt(rows[0].id.slice(4), 10) : 1041;
  return `BUG-${top + 1}`;
}

const ALLOWED_TYPES = new Set<BugType>([
  'functional_bug',
  'ui_visual_issue',
  'performance_issue',
  'data_issue',
  'other',
]);
const ALLOWED_MODULES = new Set<ApiBugModule>(['Hallway', 'CRM', 'Design']);
const ALLOWED_SEVERITIES = new Set<ApiBugSeverity>(['low', 'medium', 'high', 'critical']);

export function validateReportBugRequest(body: ReportBugRequestDto): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  const push = (field: string, msg: string) => {
    fieldErrors[field] = [...(fieldErrors[field] || []), msg];
  };
  if (!body.issueTitle?.trim()) push('issueTitle', 'Issue title is required.');
  if (!body.description?.trim()) push('description', 'Description is required.');
  if (!body.issueType || !ALLOWED_TYPES.has(body.issueType)) {
    push('issueType', 'Invalid issue type.');
  }
  if (!body.module || !ALLOWED_MODULES.has(body.module)) {
    push('module', 'Invalid module.');
  }
  if (!body.suggestedSeverity || !ALLOWED_SEVERITIES.has(body.suggestedSeverity)) {
    push('suggestedSeverity', 'Invalid suggested severity.');
  }
  if (!body.stepsToReproduce?.trim()) {
    push('stepsToReproduce', 'Steps to reproduce are required.');
  }
  return fieldErrors;
}

type BugRow = {
  id: string;
  issue_title: string;
  issue_type: string;
  module: string;
  reporter_id: string;
  reporter_name: string;
  manager_id: string | null;
  suggested_severity: string;
  severity: string;
  status: string;
  description: string;
  expected_behaviour: string | null;
  steps_to_reproduce: string | null;
  evidence: string | BugEvidenceDto[];
  public_comments: string;
  internal_notes: string;
  activity: string;
  fix_reference: string | null;
  resolution_summary: string | null;
  super_admin_public_update: string | null;
  duplicate_of_id: string | null;
  reported_at: string;
  last_updated_at: string;
  resolved_at: string | null;
  solved_at: string | null;
  reopen_deadline_at: string | null;
};

function parseJson<T>(raw: unknown, fallback: T): T {
  if (raw == null) return fallback;
  if (typeof raw === 'object') return raw as T;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export function rowToDetailDto(row: BugRow, includeReporterName = true): BugReportDetailDto {
  const evidence = parseJson<BugEvidenceDto[]>(row.evidence, []);
  const activity = parseJson<BugActivityEventDto[]>(row.activity, []);
  const publicComments = parseJson(row.public_comments, []);
  return {
    id: row.id,
    issueTitle: row.issue_title,
    issueType: row.issue_type as BugType,
    module: row.module as ApiBugModule,
    reporterId: row.reporter_id,
    reporterName: includeReporterName ? row.reporter_name : undefined,
    managerId: row.manager_id || undefined,
    reportedAt: toIsoFromMysql(row.reported_at),
    lastUpdatedAt: toIsoFromMysql(row.last_updated_at),
    suggestedSeverity: row.suggested_severity as ApiBugSeverity,
    severity: row.severity as ApiBugSeverity,
    status: row.status as ApiBugStatus,
    descriptionSummary: row.description.slice(0, 160),
    description: row.description,
    expectedBehaviour: row.expected_behaviour || undefined,
    stepsToReproduce: row.steps_to_reproduce || undefined,
    evidence,
    publicComments,
    activity: activity.filter((e) => e.type !== 'internal_note'),
    superAdminPublicUpdate: row.super_admin_public_update || undefined,
    resolutionSummary: row.resolution_summary || undefined,
    resolvedAt: row.resolved_at ? toIsoFromMysql(row.resolved_at) : undefined,
    solvedAt: row.solved_at ? toIsoFromMysql(row.solved_at) : undefined,
    reopenDeadlineAt: row.reopen_deadline_at
      ? toIsoFromMysql(row.reopen_deadline_at)
      : undefined,
    duplicateOfId: row.duplicate_of_id || undefined,
  };
}

export async function createSupportBugReport(
  actor: SupportBugActorDto,
  body: ReportBugRequestDto
): Promise<BugReportDetailDto> {
  await ensureSupportBugReportsTable();
  const pool = getPool();
  const id = await nextTicketId();
  const stamp = nowMysqlDatetime();
  const reporterId = reporterIdFromActor(actor);
  const reporterName = (actor.name || actor.email || 'Employee').trim();
  const actualSeverity: ApiBugSeverity = body.suggestedSeverity;

  const evidence =
    body.attachmentIds?.length ? await resolveAttachmentIds(body.attachmentIds) : [];

  const activity: BugActivityEventDto[] = [
    {
      id: randomUUID(),
      type: 'submitted',
      at: toIsoFromMysql(stamp),
      actorId: reporterId,
      actorName: reporterName,
      summary: 'Bug report submitted.',
    },
  ];
  if (evidence.length) {
    activity.push({
      id: randomUUID(),
      type: 'evidence_added',
      at: toIsoFromMysql(stamp),
      actorId: reporterId,
      actorName: reporterName,
      summary: `${evidence.length} screenshot(s) attached.`,
    });
  }

  await pool.query(
    `INSERT INTO support_bug_reports (
      id, issue_title, issue_type, module, reporter_id, reporter_name, manager_id,
      suggested_severity, severity, status, description, expected_behaviour, steps_to_reproduce,
      evidence, public_comments, internal_notes, activity,
      reported_at, last_updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, 'Reported', ?, ?, ?, ?, '[]', '[]', ?, ?, ?)`,
    [
      id,
      body.issueTitle.trim(),
      body.issueType,
      body.module,
      reporterId,
      reporterName,
      body.suggestedSeverity,
      actualSeverity,
      body.description.trim(),
      (body.expectedBehaviour || '').trim(),
      body.stepsToReproduce.trim(),
      JSON.stringify(evidence),
      JSON.stringify(activity),
      stamp,
      stamp,
    ]
  );

  const [rows] = (await pool.query('SELECT * FROM support_bug_reports WHERE id = ?', [id])) as [
    BugRow[],
    unknown,
  ];
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) {
    const target = getDatabaseTargetInfo();
    const err = new Error(
      `INSERT_FAILED: bug ${id} not readable after insert (db=${target.database} host=${target.host})`
    );
    throw err;
  }
  return rowToDetailDto(row);
}

export function rowToListItemDto(row: BugRow, includeReporterName: boolean): BugReportListItemDto {
  return {
    id: row.id,
    issueTitle: row.issue_title,
    issueType: row.issue_type as BugType,
    module: row.module as ApiBugModule,
    reporterId: row.reporter_id,
    reporterName: includeReporterName ? row.reporter_name : undefined,
    reportedAt: toIsoFromMysql(row.reported_at),
    lastUpdatedAt: toIsoFromMysql(row.last_updated_at),
    suggestedSeverity: row.suggested_severity as ApiBugSeverity,
    severity: row.severity as ApiBugSeverity,
    status: row.status as ApiBugStatus,
    descriptionSummary: row.description.slice(0, 160),
    description: row.description,
    expectedBehaviour: row.expected_behaviour || undefined,
    stepsToReproduce: row.steps_to_reproduce || undefined,
    evidence: parseJson<BugEvidenceDto[]>(row.evidence, []),
    activity: parseJson<BugActivityEventDto[]>(row.activity, []).filter(
      (e) => e.type !== 'internal_note'
    ),
    solvedAt: row.solved_at ? toIsoFromMysql(row.solved_at) : undefined,
  };
}

export function rowToAdminDetailDto(row: BugRow): BugReportAdminDetailDto {
  const base = rowToDetailDto(row, true);
  const internalNotes = parseJson<BugInternalNoteDto[]>(row.internal_notes, []);
  const activity = parseJson<BugActivityEventDto[]>(row.activity, []);
  return {
    ...base,
    internalNotes,
    activity,
    fixReference: row.fix_reference || undefined,
  };
}

export async function listSupportBugReports(options: {
  reporterId?: string;
  includeReporterName: boolean;
}): Promise<BugReportListItemDto[]> {
  await ensureSupportBugReportsTable();
  await applySupportBugAutoResolve();
  const pool = getPool();
  const [rows] = (await pool.query(
    options.reporterId
      ? 'SELECT * FROM support_bug_reports WHERE reporter_id = ? ORDER BY last_updated_at DESC'
      : 'SELECT * FROM support_bug_reports ORDER BY last_updated_at DESC',
    options.reporterId ? [options.reporterId] : []
  )) as [BugRow[], unknown];
  const list = Array.isArray(rows) ? rows : [];
  return list.map((row) => rowToListItemDto(row, options.includeReporterName));
}

export async function getSupportBugReportById(id: string): Promise<BugRow | null> {
  await ensureSupportBugReportsTable();
  await applySupportBugAutoResolve();
  const canonicalId = normalizeBugTicketId(id);
  if (!canonicalId) return null;
  const pool = getPool();
  const [rows] = (await pool.query('SELECT * FROM support_bug_reports WHERE id = ?', [
    canonicalId,
  ])) as [
    BugRow[],
    unknown,
  ];
  const row = Array.isArray(rows) ? rows[0] : null;
  return row || null;
}

export async function supportBugReportExists(id: string): Promise<boolean> {
  const row = await getSupportBugReportById(id);
  return Boolean(row);
}

function uiSeverityToApi(severity: string): ApiBugSeverity {
  const norm = severity.toLowerCase();
  if (norm === 'critical' || norm === 'high' || norm === 'low' || norm === 'medium') {
    return norm as ApiBugSeverity;
  }
  return 'medium';
}

export type SupportBugPatchInput = {
  status?: ApiBugStatus;
  severity?: ApiBugSeverity | string;
  fixReference?: string;
  resolutionSummary?: string;
  duplicateOfId?: string | null;
  superAdminPublicUpdate?: string;
  resolvedAt?: string | null;
  solvedAt?: string | null;
  reopenDeadlineAt?: string | null;
  publicComments?: BugCommentDto[];
  internalNotes?: BugInternalNoteDto[];
  activity?: BugActivityEventDto[];
  evidence?: BugEvidenceDto[];
};

export async function patchSupportBugReport(
  id: string,
  patch: SupportBugPatchInput
): Promise<BugRow> {
  await ensureSupportBugReportsTable();
  const existing = await getSupportBugReportById(id);
  if (!existing) throw new Error('NOT_FOUND');

  const stamp = nowMysqlDatetime();
  const severity =
    patch.severity != null ? uiSeverityToApi(String(patch.severity)) : existing.severity;
  let status = (patch.status ?? existing.status) as ApiBugStatus;
  const fixReference = patch.fixReference ?? existing.fix_reference ?? '';
  const resolutionSummary = patch.resolutionSummary ?? existing.resolution_summary ?? '';
  let duplicateOfId =
    patch.duplicateOfId !== undefined ? patch.duplicateOfId : existing.duplicate_of_id;
  if (duplicateOfId) {
    duplicateOfId = normalizeBugTicketId(String(duplicateOfId));
  }
  const superAdminPublicUpdate =
    patch.superAdminPublicUpdate ?? existing.super_admin_public_update ?? '';
  let resolvedAt = patch.resolvedAt !== undefined ? patch.resolvedAt : existing.resolved_at;
  let solvedAt = patch.solvedAt !== undefined ? patch.solvedAt : existing.solved_at;
  let reopenDeadlineAt =
    patch.reopenDeadlineAt !== undefined
      ? patch.reopenDeadlineAt
      : existing.reopen_deadline_at;

  if (duplicateOfId && duplicateOfId !== id) {
    status = 'Duplicate';
  }

  if (patch.status === 'Solved') {
    if (!resolutionSummary?.trim()) {
      throw new Error('RESOLUTION_REQUIRED');
    }
    const solvedDate = new Date();
    solvedAt = mysqlDatetime(solvedDate);
    reopenDeadlineAt = mysqlDatetime(reopenDeadlineFromSolvedAt(solvedDate));
    resolvedAt = null;
    status = 'Solved';
  }

  if (status === 'Solved' && !solvedAt) {
    const solvedDate = new Date();
    solvedAt = mysqlDatetime(solvedDate);
    reopenDeadlineAt = reopenDeadlineAt || mysqlDatetime(reopenDeadlineFromSolvedAt(solvedDate));
  }

  const publicComments = patch.publicComments
    ? JSON.stringify(patch.publicComments)
    : existing.public_comments;
  const internalNotes = patch.internalNotes
    ? JSON.stringify(patch.internalNotes)
    : existing.internal_notes;
  const activity = patch.activity ? JSON.stringify(patch.activity) : existing.activity;
  const evidence = patch.evidence
    ? JSON.stringify(patch.evidence)
    : typeof existing.evidence === 'string'
      ? existing.evidence
      : JSON.stringify(existing.evidence);

  await getPool().query(
    `UPDATE support_bug_reports SET
      status = ?, severity = ?, fix_reference = ?, resolution_summary = ?,
      duplicate_of_id = ?, super_admin_public_update = ?, resolved_at = ?,
      solved_at = ?, reopen_deadline_at = ?,
      public_comments = ?, internal_notes = ?, activity = ?, evidence = ?, last_updated_at = ?
    WHERE id = ?`,
    [
      status,
      severity,
      fixReference,
      resolutionSummary,
      duplicateOfId,
      superAdminPublicUpdate,
      resolvedAt,
      solvedAt,
      reopenDeadlineAt,
      publicComments,
      internalNotes,
      activity,
      evidence,
      stamp,
      id,
    ]
  );

  const updated = await getSupportBugReportById(id);
  if (!updated) throw new Error('UPDATE_FAILED');
  return updated;
}

export async function reopenSupportBugReport(input: {
  id: string;
  actor: SupportBugActorDto;
  comment?: string;
  newAttachmentIds?: string[];
}): Promise<BugRow> {
  const existing = await getSupportBugReportById(input.id);
  if (!existing) throw new Error('NOT_FOUND');
  if (existing.reporter_id !== reporterIdFromActor(input.actor)) {
    throw new Error('FORBIDDEN');
  }
  if (!canEmployeeReopen(existing.status, existing.reopen_deadline_at)) {
    throw new Error('REOPEN_EXPIRED');
  }

  const stamp = nowMysqlDatetime();
  const atIso = toIsoFromMysql(stamp);
  const reporterName = (input.actor.name || input.actor.email || 'Employee').trim();
  const activity = parseJson<BugActivityEventDto[]>(existing.activity, []);
  activity.push({
    id: randomUUID(),
    type: 'reopened',
    at: atIso,
    actorId: reporterIdFromActor(input.actor),
    actorName: reporterName,
    summary: 'Employee reopened the ticket within the 48-hour window.',
  });

  const publicComments = parseJson<BugCommentDto[]>(existing.public_comments, []);
  if (input.comment?.trim()) {
    publicComments.push({
      id: randomUUID(),
      authorId: reporterIdFromActor(input.actor),
      authorName: reporterName,
      createdAt: atIso,
      body: input.comment.trim(),
    });
    activity.push({
      id: randomUUID(),
      type: 'public_comment',
      at: atIso,
      actorName: reporterName,
      summary: 'Reopen comment added.',
    });
  }

  const evidence = parseJson<BugEvidenceDto[]>(existing.evidence, []);
  if (input.newAttachmentIds?.length) {
    const added = await resolveAttachmentIds(input.newAttachmentIds);
    evidence.push(...added);
    activity.push({
      id: randomUUID(),
      type: 'evidence_added',
      at: atIso,
      actorName: reporterName,
      summary: `${added.length} new screenshot(s) added on reopen.`,
    });
  }

  await getPool().query(
    `UPDATE support_bug_reports SET status = 'Reopened', solved_at = NULL, reopen_deadline_at = NULL,
      resolved_at = NULL, public_comments = ?, activity = ?, evidence = ?, last_updated_at = ?
     WHERE id = ?`,
    [JSON.stringify(publicComments), JSON.stringify(activity), JSON.stringify(evidence), stamp, input.id]
  );

  const updated = await getSupportBugReportById(input.id);
  if (!updated) throw new Error('UPDATE_FAILED');
  return updated;
}

export async function appendPublicComment(input: {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  activity: BugActivityEventDto[];
}): Promise<BugRow> {
  const existing = await getSupportBugReportById(input.id);
  if (!existing) throw new Error('NOT_FOUND');
  const stamp = nowMysqlDatetime();
  const atIso = toIsoFromMysql(stamp);
  const comments = parseJson<BugCommentDto[]>(existing.public_comments, []);
  comments.push({
    id: randomUUID(),
    authorId: input.authorId,
    authorName: input.authorName,
    createdAt: atIso,
    body: input.body,
  });
  const activity = input.activity;
  await getPool().query(
    `UPDATE support_bug_reports SET public_comments = ?, activity = ?, last_updated_at = ? WHERE id = ?`,
    [JSON.stringify(comments), JSON.stringify(activity), stamp, input.id]
  );
  const updated = await getSupportBugReportById(input.id);
  if (!updated) throw new Error('UPDATE_FAILED');
  return updated;
}

export async function appendInternalNote(input: {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  activity: BugActivityEventDto[];
}): Promise<BugRow> {
  const existing = await getSupportBugReportById(input.id);
  if (!existing) throw new Error('NOT_FOUND');
  const stamp = nowMysqlDatetime();
  const atIso = toIsoFromMysql(stamp);
  const notes = parseJson<BugInternalNoteDto[]>(existing.internal_notes, []);
  notes.push({
    id: randomUUID(),
    authorId: input.authorId,
    authorName: input.authorName,
    createdAt: atIso,
    body: input.body,
  });
  await getPool().query(
    `UPDATE support_bug_reports SET internal_notes = ?, activity = ?, last_updated_at = ? WHERE id = ?`,
    [JSON.stringify(notes), JSON.stringify(input.activity), stamp, input.id]
  );
  const updated = await getSupportBugReportById(input.id);
  if (!updated) throw new Error('UPDATE_FAILED');
  return updated;
}