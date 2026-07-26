/** Row shapes as they come back from SQLite (0/1 for booleans, TEXT dates). */

export type ScrapeJobStatus = 'pending' | 'running' | 'completed' | 'failed';
export type CampaignStatus = 'pending' | 'running' | 'paused' | 'completed' | 'failed';
export type MessageStatus =
  | 'pending'
  | 'processing'
  | 'sent'
  | 'failed'
  | 'floodwait'
  | 'privacy_restricted'
  | 'skipped';
export type LogLevel = 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';

export interface GroupRow {
  id: number;
  tg_group_id: string;
  username: string | null;
  title: string | null;
  access_hash: string | null;
  member_count: number | null;
  last_scraped_at: string | null;
  created_at: string;
}

export interface MemberRow {
  id: number;
  tg_user_id: string;
  access_hash: string | null;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  is_bot: number;
  is_premium: number;
  collected_at: string;
  updated_at: string;
}

export interface TemplateRow {
  id: number;
  name: string;
  body: string;
  created_at: string;
}

export interface ScrapeJobRow {
  id: number;
  group_id: number;
  status: ScrapeJobStatus;
  last_offset: number;
  total_fetched: number;
  new_members: number;
  error_message: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
}

export interface CampaignRow {
  id: number;
  name: string;
  group_id: number;
  template_id: number;
  status: CampaignStatus;
  total_targets: number;
  sent_count: number;
  failed_count: number;
  skipped_count: number;
  min_delay_ms: number;
  max_delay_ms: number;
  max_attempts: number;
  paused_reason: string | null;
  error_message: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
}

export interface MessageLogRow {
  id: number;
  campaign_id: number;
  member_id: number;
  status: MessageStatus;
  attempts: number;
  rendered_message: string | null;
  error_message: string | null;
  last_attempt_at: string | null;
  sent_at: string | null;
  retry_after: string | null;
}

export interface SystemLogRow {
  id: number;
  ts: string;
  level: LogLevel;
  event: string;
  message: string;
  campaign_id: number | null;
  scrape_job_id: number | null;
  member_id: number | null;
  meta: string | null;
}

/** message_logs joined with the member it targets - what the dashboard shows. */
export interface MessageLogWithMember extends MessageLogRow {
  tg_user_id: string;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
}
