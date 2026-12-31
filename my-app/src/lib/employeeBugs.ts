import type {
  BugEvidenceAnnotation,
  BugEvidenceAnnotationSpace,
  BugIssueType,
  BugModule,
  BugSeverity,
} from '../types/bugs';

export interface EvidenceDraft {
  id: string;
  fileName: string;
  previewUrl: string;
  blob: Blob;
  caption: string;
  source: 'screen_capture' | 'upload' | 'paste' | 'image_url';
  annotations: BugEvidenceAnnotation[];
  annotationSpace?: BugEvidenceAnnotationSpace;
}

export interface ReportBugFormFields {
  module: BugModule;
  title: string;
  issueType: BugIssueType;
  suggestedSeverity: BugSeverity;
  description: string;
  expectedBehaviour: string;
  stepsToReproduce: string;
  evidenceDrafts: EvidenceDraft[];
}

export function validateReportBugForm(form: ReportBugFormFields): string {
  if (!form.title.trim()) return 'Issue title is required.';
  if (!form.module) return 'Module is required.';
  if (!form.issueType) return 'Issue type is required.';
  if (!form.suggestedSeverity) return 'Suggested severity is required.';
  if (!form.description.trim()) return 'Description / what went wrong is required.';
  if (!form.stepsToReproduce.trim()) return 'Steps to reproduce are required.';
  return '';
}