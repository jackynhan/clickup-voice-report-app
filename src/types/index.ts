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
  dueDate: string | null;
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

export interface FollowUpItem {
  id: string;
  title: string;
  completed: boolean;
  assignee: string;
  dueDate: string;
  priority: FollowUpPriority;
  notes: string;
  linkedAttachmentIds: string[];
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
}

export type ServiceStatus =
  | 'completed'
  | 'follow_up_required'
  | 'pending_parts'
  | 'monitoring';

export interface ServiceReport {
  id: string;
  taskId: string | null;
  taskCustomId?: string;
  taskTitle: string;
  projectName: string;
  listName: string;
  clientName: string;
  siteLocation: string;
  technicianName: string;
  serviceDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  workDurationMinutes: number;
  serviceStatus: ServiceStatus;
  summaryNotesMarkdown: string;
  rawTranscript?: string;
  speechLang: string;
  photos: PhotoAttachment[];
  followUps: FollowUpItem[];
  quoteItems: QuoteItem[];
  quoteHandoffSummary: string;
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

export interface SuggestedFollowUp {
  title: string;
  assignee?: string;
  priority?: FollowUpPriority;
  notes?: string;
}

export interface SuggestedQuoteItem {
  equipmentName: string;
  modelOrSku?: string;
  quantity?: number;
  unit?: string;
  proposalType?: QuoteProposalType;
  urgency?: QuoteUrgency;
  engineeringNotes?: string;
}

export interface ParsedActionItem {
  category: string;
  detail: string;
}

export interface VoiceParseResponse {
  provider: 'gemini' | 'openai' | 'heuristic';
  modelUsed?: string;
  formattedMarkdown: string;
  equipmentSummary?: string[];
  keyFindings?: string[];
  actionsTaken?: ParsedActionItem[];
  testingAndHandover?: string;
  followUpItems?: string[];
  suggestedFollowUps: SuggestedFollowUp[];
  suggestedQuoteItems: SuggestedQuoteItem[];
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
