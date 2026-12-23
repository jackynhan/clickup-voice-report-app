export type TaskPriority = 'urgent' | 'high' | 'normal' | 'low';

export interface ClickUpTask {
  id: string;
  customId?: string;
  name: string;
  description?: string;
  status: string;
  statusColor?: string;
  priority: TaskPriority | null;
  project: string;
  listName: string;
  folderName?: string;
  spaceName?: string;
  clientName: string;
  siteLocation?: string;
  assignees: string[];
  startDate?: string | null;
  dueDate: string | null;
  dateCreated?: string | null;
  dateUpdated?: string | null;
  url?: string;
  tags: string[];
  isMock?: boolean;
}

export interface PublicTechnicianOption {
  key: string;
  name: string;
  configured: boolean;
}

export interface UserProfile {
  id: string;
  name: string;
  clickupUserId: string;
  email?: string;
  clickupApiToken?: string;
  serverConfigured?: boolean;
}

export interface ClickUpDiagnostics {
  clickupHttpStatus: number;
  queryUsed: string;
  rawTasksCount: number;
  postFilteredCount: number;
  pagesFetched: number;
  lastPage: boolean;
  tokenOwnerUserId?: string;
  tokenOwnerUsername?: string;
  configuredTeamIdMatchesTokenTeams?: boolean;
  accessibleTeams?: Array<{ id: string; name: string }>;
}

export interface ClickUpTasksResponse {
  tasks: ClickUpTask[];
  source: 'clickup' | 'mock' | 'unconfigured';
  selectedTechnician: PublicTechnicianOption | null;
  technicians: PublicTechnicianOption[];
  defaultTechnicianKey: string;
  configurationRequired?: boolean;
  totalFetched?: number;
  pagesFetched?: number;
  fetchedAt: string;
  notice?: string;
  diagnostics?: ClickUpDiagnostics;
}

export type AttachmentCategory =
  | 'onsite_photo'
  | 'floor_plan'
  | 'system_schematic';

export interface PhotoAttachment {
  id: string;
  category: AttachmentCategory;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  dataUrl: string;
  caption: string;
  label?: string;
  createdAt: string;
}

export type FollowUpPriority = 'high' | 'medium' | 'low';
export type FollowUpType = 'sales_upgrade' | 'return_visit';

export interface FollowUpItem {
  id: string;
  type?: FollowUpType;
  title: string;
  completed: boolean;
  assignee: string;
  dueDate: string;
  priority: FollowUpPriority;
  notes: string;
  linkedAttachmentIds: string[];
  source?: 'ai' | 'manual';
}

export type QuoteProposalType =
  | 'replacement'
  | 'upgrade'
  | 'consumable'
  | 'labor_followup'
  | 'new_addition';

export type QuoteUrgency = 'immediate' | 'next_visit' | 'optional_upgrade';

export interface QuoteItem {
  id: string;
  equipmentName: string;
  modelOrSku: string;
  quantity: number;
  unit: string;
  proposalType: QuoteProposalType;
  urgency: QuoteUrgency;
  engineeringNotes: string;
  source?: 'ai' | 'manual';
}

export type ServiceStatus =
  | 'completed'
  | 'follow_up_required'
  | 'pending_parts'
  | 'monitoring';

export interface StructuredReportDraft {
  findings: string[];
  actionsTaken: string[];
  testingAndHandover: string;
  equipmentSummary?: string[];
}

export interface SalesTaskCreatedInfo {
  id: string;
  url: string;
  name: string;
  listName?: string;
  linkedOriginalTask?: boolean;
  createdAt: string;
}

export interface ServiceReport {
  id: string;
  taskId: string | null;
  taskCustomId?: string;
  taskUrl?: string;
  taskTitle: string;
  projectName: string;
  listName: string;
  clientName: string;
  siteLocation: string;
  technicianName: string;
  serviceDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm (24h for HTML time input; formatted as 12-hour h:mm AM/PM in reports)
  endTime: string; // HH:mm (24h for HTML time input; formatted as 12-hour h:mm AM/PM in reports)
  workDurationMinutes: number;
  serviceStatus: ServiceStatus;
  summaryNotesMarkdown: string;
  rawTranscript?: string;
  structuredDraft?: StructuredReportDraft;
  speechLang: string;
  photos: PhotoAttachment[];
  followUps: FollowUpItem[];
  /** @deprecated Legacy field retained as optional for backwards compatibility with older IndexedDB records. */
  quoteItems?: QuoteItem[];
  /** @deprecated Legacy field retained as optional for backwards compatibility with older IndexedDB records. */
  quoteHandoffSummary?: string;
  postedToClickUpAt?: string;
  uploadedClickUpAttachmentIds?: string[];
  clickUpStatusUpdatedTo?: string;
  returnVisitCommentPostedAt?: string;
  salesTaskCreated?: SalesTaskCreatedInfo;
  createdAt: string;
  updatedAt: string;
}

export interface FormattedReportOutput {
  markdown: string;
  plainText: string;
  generatedAt: string;
}

export interface VoiceParseRequest {
  transcript: string;
  lang?: string;
  taskContext?: {
    taskTitle?: string;
    clientName?: string;
    projectName?: string;
    siteLocation?: string;
    technicianName?: string;
    serviceDate?: string;
    startTime?: string;
    endTime?: string;
    serviceStatus?: ServiceStatus;
  };
}

export interface ParsedFollowUpItem {
  type?: FollowUpType;
  title: string;
  assignee: string;
  notes: string;
}

export interface VoiceParseResponse {
  provider: 'gemini' | 'openai' | 'heuristic';
  modelUsed?: string;
  serviceDate: string | null;
  startTime: string | null; // 12-hour format e.g. "2:00 PM"
  endTime: string | null; // 12-hour format e.g. "3:30 PM"
  findings: string[];
  actionsTaken: string[];
  testingAndHandover: string;
  equipmentSummary?: string[];
  followUpItems: ParsedFollowUpItem[];
  formattedMarkdown: string;
  suggestedDurationMinutes: number | null;
  notice?: string;
}

export interface HistoryQueryFilter {
  searchQuery?: string;
  clientName?: string;
  technicianName?: string;
  dateFrom?: string; // YYYY-MM-DD
  dateTo?: string; // YYYY-MM-DD
}

export interface ReportHistoryRepository {
  saveReport(report: ServiceReport): Promise<ServiceReport>;
  getReportById(id: string): Promise<ServiceReport | null>;
  listReports(filter?: HistoryQueryFilter): Promise<ServiceReport[]>;
  deleteReport(id: string): Promise<void>;
  listClients(): Promise<string[]>;
  listTechnicians(): Promise<string[]>;
  exportAll(): Promise<ServiceReport[]>;
}

export type OfflineQueueItemStatus = 'queued' | 'syncing' | 'failed';

export interface QueuedClickUpPost {
  id: string;
  reportId: string;
  taskId: string;
  taskTitle: string;
  clientName: string;
  commentText: string;
  returnVisitCommentText?: string | null;
  returnVisitCommentPosted?: boolean;
  targetStatus: 'TO BILL' | 'FOLLOW UP REQUIRED';
  attachments: PhotoAttachment[];
  uploadedAttachmentIds: string[];
  commentPosted: boolean;
  statusUpdated: boolean;
  userProfileId: string;
  queuedAt: string;
  lastAttemptAt?: string;
  attempts: number;
  status: OfflineQueueItemStatus;
  lastError?: string;
  reportSnapshot: ServiceReport;
}
