import type {
  BugActivityType,
  BugClassification,
  BugIssueType,
  BugReport,
  BugSeverity,
  BugStatus,
} from '../types/bugs';
import { canAccessBugAdmin } from './bugAccess';
import type {
  ApiBugSeverity,
  BugCommentDto,
  BugInternalNoteDto,
  BugReportAdminDetailDto,
  BugReportDetailDto,
  BugReportListItemDto,
  BugType,
  ReportBugApiBody,
  ReportBugResponseDto,
  SupportBugActorDto,
} from '../types/supportBugApi';
import type { ReportBugFormFields } from './employeeBugs';

function issueTypeToClassification(issueType: BugType): BugClassification {
  switch (issueType) {
    case 'functional_bug':
      return 'actual_bug';
    case 'ui_visual_issue':
      return 'minor_issue';
    default:
      return 'how_to';
  }
}

function uiSeverityToApi(severity: BugSeverity): ApiBugSeverity {
  return severity.toLowerCase() as ApiBugSeverity;
}

export function actorQuery(actor: SupportBugActorDto): string {
  return encodeURIComponent(JSON.stringify(actor));
}

function apiSeverityToUi(sev: ApiBugSeverity): BugSeverity {
  const map: Record<ApiBugSeverity, BugSeverity> = {
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    critical: 'Critical',
  };
  return map[sev] || 'Medium';
}

export function buildReportBugApiBody(
  actor: { name?: string; email?: string; role?: string },
  form: ReportBugFormFields,
  attachmentIds: string[]
): ReportBugApiBody {
  return {
    actor: { name: actor.name, email: actor.email, role: actor.role },
    issueTitle: form.title.trim(),
    issueType: form.issueType as BugType,
    suggestedSeverity: uiSeverityToApi(form.suggestedSeverity),
    module: form.module,
    description: form.description.trim(),
    expectedBehaviour: form.expectedBehaviour.trim(),
    stepsToReproduce: form.stepsToReproduce.trim(),
    attachmentIds,
  };
}

function emptyBugShell(): Omit<
  BugReport,
  | 'id'
  | 'title'
  | 'module'
  | 'reporter'
  | 'reportedAt'
  | 'reportedTime'
  | 'lastUpdatedAt'
  | 'classification'
  | 'issueType'
  | 'suggestedSeverity'
  | 'description'
  | 'severity'
  | 'status'
> {
  return {
    whatWentWrong: '',
    expectedBehaviour: '',
    stepsToReproduce: [],
    evidence: [],
    technicalContext: {
      modulePath: 'Hallway',
      browser: 'Not captured',
      operatingSystem: 'Not captured',
      appVersion: 'Hallway',
    },
    publicComments: [],
    internalNotes: [],
    fixReference: '',
    resolutionSummary: '',
    resolvedAt: null,
    solvedAt: null,
    reopenDeadlineAt: null,
    duplicateOf: null,
    superAdminPublicUpdate: '',
    activity: [],
  };
}

function parseSteps(raw?: string): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

function evidenceDtosToUi(evidence: BugReportListItemDto['evidence']): BugReport['evidence'] {
  return (evidence ?? []).map((e) => ({
    id: e.id,
    fileName: e.fileName,
    caption: e.caption || '',
    fileType: e.fileType,
    url: e.url,
    annotations: e.annotations,
    annotationSpace: e.annotationSpace,
  }));
}

export function listItemDtoToBugReport(dto: BugReportListItemDto): BugReport {
  const reported = dto.reportedAt.slice(0, 10);
  const timePart = dto.reportedAt.slice(11, 16) || '00:00';
  const fullDescription = dto.description?.trim() || dto.descriptionSummary || '';
  return {
    ...emptyBugShell(),
    id: dto.id,
    title: dto.issueTitle,
    module: dto.module,
    reporter: dto.reporterName || dto.reporterId,
    reporterId: dto.reporterId,
    managerId: dto.managerId,
    managerName: dto.managerName,
    reportedAt: reported,
    reportedTime: timePart,
    lastUpdatedAt: dto.lastUpdatedAt.replace('T', ' ').slice(0, 16),
    classification: issueTypeToClassification(dto.issueType),
    issueType: dto.issueType as BugIssueType,
    suggestedSeverity: apiSeverityToUi(dto.suggestedSeverity),
    description: fullDescription,
    severity: apiSeverityToUi(dto.severity),
    status: dto.status as BugStatus,
    whatWentWrong: fullDescription,
    expectedBehaviour: dto.expectedBehaviour?.trim() || '',
    stepsToReproduce: parseSteps(dto.stepsToReproduce),
    evidence: evidenceDtosToUi(dto.evidence),
    activity: (dto.activity ?? []).map((e) => ({
      id: e.id,
      type: e.type as BugActivityType,
      at: e.at.replace('T', ' ').slice(0, 16),
      actor: e.actorName,
      summary: e.summary,
    })),
    solvedAt: dto.solvedAt ? dto.solvedAt.replace('T', ' ').slice(0, 16) : null,
  };
}

export function detailDtoToBugReport(dto: BugReportDetailDto): BugReport {
  const reported = dto.reportedAt.slice(0, 10);
  const timePart = dto.reportedAt.includes('T') ? dto.reportedAt.slice(11, 16) : '00:00';
  return {
    ...emptyBugShell(),
    id: dto.id,
    title: dto.issueTitle,
    module: dto.module,
    reporter: dto.reporterName || dto.reporterId,
    reporterId: dto.reporterId,
    managerId: dto.managerId,
    managerName: dto.managerName,
    reportedAt: reported,
    reportedTime: timePart,
    lastUpdatedAt: dto.lastUpdatedAt.replace('T', ' ').slice(0, 16),
    classification: issueTypeToClassification(dto.issueType),
    issueType: dto.issueType as BugIssueType,
    suggestedSeverity: apiSeverityToUi(dto.suggestedSeverity),
    description: dto.description,
    severity: apiSeverityToUi(dto.severity),
    status: dto.status,
    whatWentWrong: dto.description,
    expectedBehaviour: dto.expectedBehaviour || '',
    stepsToReproduce: parseSteps(dto.stepsToReproduce),
    evidence: dto.evidence.map((e) => ({
      id: e.id,
      fileName: e.fileName,
      caption: e.caption || '',
      fileType: e.fileType,
      url: e.url,
      annotations: e.annotations,
      annotationSpace: e.annotationSpace,
    })),
    publicComments: dto.publicComments.map((c) => ({
      id: c.id,
      author: c.authorName,
      createdAt: c.createdAt,
      body: c.body,
    })),
    resolutionSummary: dto.resolutionSummary || '',
    resolvedAt: dto.resolvedAt ? dto.resolvedAt.replace('T', ' ').slice(0, 16) : null,
    solvedAt: dto.solvedAt ? dto.solvedAt.replace('T', ' ').slice(0, 16) : null,
    reopenDeadlineAt: dto.reopenDeadlineAt
      ? dto.reopenDeadlineAt.replace('T', ' ').slice(0, 16)
      : null,
    duplicateOf: dto.duplicateOfId || null,
    superAdminPublicUpdate: dto.superAdminPublicUpdate || '',
    activity: dto.activity.map((e) => ({
      id: e.id,
      type: e.type,
      at: e.at.replace('T', ' ').slice(0, 16),
      actor: e.actorName,
      summary: e.summary,
    })),
  };
}

export async function reportBugViaApi(
  actor: { name?: string; email?: string; role?: string },
  form: ReportBugFormFields,
  attachmentIds: string[]
): Promise<ReportBugResponseDto> {
  const body = buildReportBugApiBody(actor, form, attachmentIds);
  const res = await fetch('/api/support/bugs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as ReportBugResponseDto & {
    code?: string;
    message?: string;
    fieldErrors?: Record<string, string[]>;
  };
  if (!res.ok) {
    const msg =
      data.message ||
      (data.fieldErrors
        ? Object.values(data.fieldErrors).flat().join(' ')
        : 'Could not submit bug report.');
    throw new Error(msg);
  }
  return data;
}

export function adminDetailDtoToBugReport(dto: BugReportAdminDetailDto): BugReport {
  const base = detailDtoToBugReport(dto);
  return {
    ...base,
    fixReference: dto.fixReference || '',
    internalNotes: dto.internalNotes.map((n) => ({
      id: n.id,
      author: n.authorName,
      createdAt: n.createdAt,
      body: n.body,
    })),
    activity: dto.activity.map((e) => ({
      id: e.id,
      type: e.type,
      at: e.at.replace('T', ' ').slice(0, 16),
      actor: e.actorName,
      summary: e.summary,
    })),
  };
}

export async function fetchSupportBugList(actor: SupportBugActorDto): Promise<{
  items: BugReportListItemDto[];
  total: number;
}> {
  const path = canAccessBugAdmin(actor) ? '/api/support/bugs' : '/api/support/bugs/my';
  const res = await fetch(`${path}?actor=${actorQuery(actor)}`);
  const data = (await res.json()) as {
    success?: boolean;
    items?: BugReportListItemDto[];
    total?: number;
    message?: string;
  };
  if (!res.ok) throw new Error(data.message || 'Failed to load bug reports.');
  return { items: data.items || [], total: data.total ?? 0 };
}

export async function fetchSupportBugById(
  actor: SupportBugActorDto,
  id: string
): Promise<BugReport> {
  const res = await fetch(`/api/support/bugs/${encodeURIComponent(id)}?actor=${actorQuery(actor)}`);
  const data = (await res.json()) as {
    success?: boolean;
    bug?: BugReportDetailDto | BugReportAdminDetailDto;
    message?: string;
  };
  if (!res.ok) throw new Error(data.message || 'Bug report not found.');
  if (!data.bug) throw new Error('Bug report not found.');
  if ('internalNotes' in data.bug) {
    return adminDetailDtoToBugReport(data.bug as BugReportAdminDetailDto);
  }
  return detailDtoToBugReport(data.bug);
}

export function bugReportToPatchBody(bug: BugReport) {
  const publicComments: BugCommentDto[] = bug.publicComments.map((c) => ({
    id: c.id,
    authorId: c.author,
    authorName: c.author,
    createdAt: c.createdAt,
    body: c.body,
  }));
  const internalNotes: BugInternalNoteDto[] = bug.internalNotes.map((n) => ({
    id: n.id,
    authorId: n.author,
    authorName: n.author,
    createdAt: n.createdAt,
    body: n.body,
  }));
  const activity = bug.activity.map((e) => ({
    id: e.id,
    type: e.type,
    at: e.at,
    actorName: e.actor,
    summary: e.summary,
  }));
  return {
    status: bug.status,
    severity: bug.severity.toLowerCase(),
    fixReference: bug.fixReference,
    resolutionSummary: bug.resolutionSummary,
    duplicateOfId: bug.duplicateOf,
    superAdminPublicUpdate: bug.superAdminPublicUpdate,
    resolvedAt: bug.resolvedAt,
    publicComments,
    internalNotes,
    activity,
    evidence: bug.evidence.map((e) => ({
      id: e.id,
      fileName: e.fileName,
      fileType: e.fileType || 'image/png',
      fileSize: 0,
      source: 'upload' as const,
      caption: e.caption || undefined,
      annotations: e.annotations || [],
      annotationSpace: e.annotationSpace,
      url: e.url || '',
      createdAt: new Date().toISOString(),
    })),
  };
}

export async function patchSupportBugViaApi(
  actor: SupportBugActorDto,
  id: string,
  bug: BugReport
): Promise<BugReport> {
  const res = await fetch(`/api/support/bugs/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ actor, ...bugReportToPatchBody(bug) }),
  });
  const data = (await res.json()) as {
    success?: boolean;
    bug?: BugReportAdminDetailDto;
    message?: string;
  };
  if (!res.ok) throw new Error(data.message || 'Failed to update bug report.');
  if (!data.bug) throw new Error('Update failed.');
  return adminDetailDtoToBugReport(data.bug);
}

export async function postPublicCommentViaApi(
  actor: SupportBugActorDto,
  id: string,
  body: string
): Promise<BugReport> {
  const res = await fetch(`/api/support/bugs/${encodeURIComponent(id)}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ actor, body }),
  });
  const data = (await res.json()) as { bug?: BugReportDetailDto | BugReportAdminDetailDto; message?: string };
  if (!res.ok) throw new Error(data.message || 'Failed to add comment.');
  if (!data.bug) throw new Error('Failed to add comment.');
  if ('internalNotes' in data.bug) return adminDetailDtoToBugReport(data.bug);
  return detailDtoToBugReport(data.bug);
}

export async function postInternalNoteViaApi(
  actor: SupportBugActorDto,
  id: string,
  body: string
): Promise<BugReport> {
  const res = await fetch(`/api/support/bugs/${encodeURIComponent(id)}/internal-notes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ actor, body }),
  });
  const data = (await res.json()) as { bug?: BugReportAdminDetailDto; message?: string };
  if (!res.ok) throw new Error(data.message || 'Failed to add note.');
  if (!data.bug) throw new Error('Failed to add note.');
  return adminDetailDtoToBugReport(data.bug);
}

export async function reopenBugViaApi(
  actor: SupportBugActorDto,
  id: string,
  input: { comment?: string; attachmentIds?: string[] }
): Promise<BugReport> {
  const res = await fetch(`/api/support/bugs/${encodeURIComponent(id)}/reopen`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ actor, ...input }),
  });
  const data = (await res.json()) as { bug?: BugReportDetailDto; message?: string };
  if (!res.ok) throw new Error(data.message || 'Failed to reopen ticket.');
  if (!data.bug) throw new Error('Failed to reopen ticket.');
  return detailDtoToBugReport(data.bug);
}