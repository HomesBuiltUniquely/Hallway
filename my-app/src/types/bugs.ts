export const BUG_STATUSES = [
  'Reported',
  'Under Review',
  'In Progress',
  'Solved',
  'Resolved',
  'Reopened',
  'Duplicate',
] as const;

export const BUG_ISSUE_TYPES = [
  'functional_bug',
  'ui_visual_issue',
  'performance_issue',
  'data_issue',
  'other',
] as const;

export type BugIssueType = (typeof BUG_ISSUE_TYPES)[number];

export const BUG_ISSUE_TYPE_LABELS: Record<BugIssueType, string> = {
  functional_bug: 'Functional Bug',
  ui_visual_issue: 'UI / Visual Issue',
  performance_issue: 'Performance Issue',
  data_issue: 'Data Issue',
  other: 'Other',
};

export const BUG_SEVERITIES = ['Critical', 'High', 'Medium', 'Low'] as const;

export const BUG_MODULES = ['Hallway', 'CRM', 'Design'] as const;

export type BugStatus = (typeof BUG_STATUSES)[number];
export type BugSeverity = (typeof BUG_SEVERITIES)[number];
export type BugModule = (typeof BUG_MODULES)[number];

export type BugActivityType =
  | 'submitted'
  | 'severity_changed'
  | 'status_changed'
  | 'public_comment'
  | 'internal_note'
  | 'fix_reference'
  | 'marked_solved'
  | 'reopened'
  | 'marked_duplicate'
  | 'evidence_added'
  | 'auto_resolved'
  | 'resolution_updated';

export interface BugComment {
  id: string;
  author: string;
  createdAt: string;
  body: string;
}

export interface BugInternalNote {
  id: string;
  author: string;
  createdAt: string;
  body: string;
}

export interface BugEvidenceAnnotation {
  id: string;
  type: 'arrow' | 'rectangle' | 'highlight' | 'text' | 'blur' | 'freehand';
  x: number;
  y: number;
  width?: number;
  height?: number;
  color?: string;
  text?: string;
  points?: { x: number; y: number }[];
}

export interface BugEvidenceAnnotationSpace {
  width: number;
  height: number;
}

export interface BugEvidence {
  id: string;
  fileName: string;
  caption: string;
  fileType?: string;
  url?: string;
  annotations?: BugEvidenceAnnotation[];
  /** Canvas size used when annotations were authored (video overlay / editor). */
  annotationSpace?: BugEvidenceAnnotationSpace;
}

export interface BugTechnicalContext {
  modulePath: string;
  browser: string;
  operatingSystem: string;
  appVersion: string;
}

export interface BugActivityEvent {
  id: string;
  type: BugActivityType;
  at: string;
  actor: string;
  summary: string;
}

export interface BugReport {
  id: string;
  title: string;
  module: BugModule;
  reporter: string;
  reporterId?: string;
  managerId?: string;
  managerName?: string;
  reportedAt: string;
  reportedTime: string;
  lastUpdatedAt: string;
  classification: BugClassification;
  issueType: BugIssueType;
  suggestedSeverity: BugSeverity;
  description: string;
  severity: BugSeverity;
  status: BugStatus;
  whatWentWrong: string;
  expectedBehaviour: string;
  stepsToReproduce: string[];
  evidence: BugEvidence[];
  solvedAt: string | null;
  reopenDeadlineAt: string | null;
  technicalContext: BugTechnicalContext;
  publicComments: BugComment[];
  internalNotes: BugInternalNote[];
  fixReference: string;
  resolutionSummary: string;
  resolvedAt: string | null;
  duplicateOf: string | null;
  superAdminPublicUpdate: string;
  activity: BugActivityEvent[];
}

export type BugDetailOrigin = 'center' | 'all';

export const BUG_CLASSIFICATIONS = [
  'actual_bug',
  'how_to',
  'improvement',
  'minor_issue',
] as const;

export type BugClassification = (typeof BUG_CLASSIFICATIONS)[number];

export const BUG_CLASSIFICATION_LABELS: Record<BugClassification, string> = {
  actual_bug: 'Actual Bug',
  how_to: 'How-to / Support Question',
  improvement: 'Improvement Suggestion',
  minor_issue: 'Minor Issue',
};

/** Employee summary buckets (UI-only grouping). */
export type EmployeeBugSummaryKey = 'open' | 'in_progress' | 'solved' | 'reopened';

export interface EmployeeBugDraftAttachment {
  id: string;
  fileName: string;
  previewUrl: string;
}
