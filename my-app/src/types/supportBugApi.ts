/** API contract DTOs — Bug Reporting & Resolution (/api/support/bugs) */

export type BugType =
  | 'functional_bug'
  | 'ui_visual_issue'
  | 'performance_issue'
  | 'data_issue'
  | 'other';

export type ApiBugSeverity = 'low' | 'medium' | 'high' | 'critical';

export type ApiBugStatus =
  | 'Reported'
  | 'Under Review'
  | 'In Progress'
  | 'Solved'
  | 'Resolved'
  | 'Reopened'
  | 'Duplicate';

export type ApiBugModule = 'Hallway' | 'CRM' | 'Design';

export type BugAnnotationType =
  | 'arrow'
  | 'rectangle'
  | 'highlight'
  | 'text'
  | 'blur'
  | 'freehand';

export interface BugAnnotationDto {
  id: string;
  type: BugAnnotationType;
  x: number;
  y: number;
  width?: number;
  height?: number;
  color?: string;
  text?: string;
  points?: { x: number; y: number }[];
}

export interface BugEvidenceAnnotationSpaceDto {
  width: number;
  height: number;
}

export interface BugEvidenceDto {
  id: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  source: 'screen_capture' | 'upload' | 'paste' | 'image_url';
  caption?: string;
  annotations: BugAnnotationDto[];
  annotationSpace?: BugEvidenceAnnotationSpaceDto;
  url?: string;
  createdAt: string;
}

export interface BugCommentDto {
  id: string;
  authorId: string;
  authorName: string;
  createdAt: string;
  body: string;
}

export interface BugInternalNoteDto {
  id: string;
  authorId: string;
  authorName: string;
  createdAt: string;
  body: string;
}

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

export interface BugActivityEventDto {
  id: string;
  type: BugActivityType;
  at: string;
  actorId?: string;
  actorName: string;
  summary: string;
}

export interface BugReportListItemDto {
  id: string;
  issueTitle: string;
  issueType: BugType;
  module: ApiBugModule;
  reporterId: string;
  reporterName?: string;
  managerId?: string;
  managerName?: string;
  reportedAt: string;
  lastUpdatedAt: string;
  suggestedSeverity: ApiBugSeverity;
  severity: ApiBugSeverity;
  status: ApiBugStatus;
  descriptionSummary?: string;
  /** Full description text (list endpoints include this for preview modals). */
  description?: string;
  expectedBehaviour?: string;
  stepsToReproduce?: string;
  evidence?: BugEvidenceDto[];
  /** Public activity events (internal notes excluded on list). */
  activity?: BugActivityEventDto[];
  solvedAt?: string;
}

export interface BugReportDetailDto extends BugReportListItemDto {
  description: string;
  expectedBehaviour?: string;
  stepsToReproduce?: string;
  evidence: BugEvidenceDto[];
  publicComments: BugCommentDto[];
  activity: BugActivityEventDto[];
  superAdminPublicUpdate?: string;
  resolutionSummary?: string;
  resolvedAt?: string;
  solvedAt?: string;
  reopenDeadlineAt?: string;
  duplicateOfId?: string;
}

export interface BugReportAdminDetailDto extends BugReportDetailDto {
  internalNotes: BugInternalNoteDto[];
  activity: BugActivityEventDto[];
  fixReference?: string;
}

export interface ApiErrorDto {
  success: false;
  code: string;
  message: string;
  fieldErrors?: Record<string, string[]>;
}

export interface ReportBugRequestDto {
  issueTitle: string;
  issueType: BugType;
  suggestedSeverity: ApiBugSeverity;
  module: ApiBugModule;
  description: string;
  expectedBehaviour?: string;
  stepsToReproduce: string;
  attachmentIds?: string[];
}

export interface ReportBugResponseDto {
  success: boolean;
  message: string;
  bug: BugReportDetailDto;
}

export interface BugEvidenceUploadMetadataDto {
  source: 'screen_capture' | 'upload' | 'paste' | 'image_url';
  caption?: string;
  annotations?: BugAnnotationDto[];
  annotationSpace?: BugEvidenceAnnotationSpaceDto;
}

export interface SupportBugActorDto {
  name?: string;
  email?: string;
  role?: string;
}

export interface ReportBugApiBody extends ReportBugRequestDto {
  actor: SupportBugActorDto;
}