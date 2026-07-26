/** Typed wrappers over the Express API. */

export interface Group {
  id: number;
  tg_group_id: string;
  username: string | null;
  title: string | null;
  member_count: number | null;
  stored_members: number;
  last_scraped_at: string | null;
}

export interface Member {
  id: number;
  tg_user_id: string;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  is_bot: number;
  is_premium: number;
  collected_at: string;
}

export interface Template {
  id: number;
  name: string;
  body: string;
  created_at: string;
}

export interface ScrapeJob {
  id: number;
  group_id: number;
  group_title: string | null;
  status: string;
  last_offset: number;
  total_fetched: number;
  new_members: number;
  error_message: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface Campaign {
  id: number;
  name: string;
  group_id: number;
  template_id: number;
  group_title: string | null;
  template_name: string | null;
  status: 'pending' | 'running' | 'paused' | 'completed' | 'failed';
  total_targets: number;
  sent_count: number;
  failed_count: number;
  skipped_count: number;
  paused_reason: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  is_running: boolean;
}

export type MessageStatus =
  | 'pending'
  | 'processing'
  | 'sent'
  | 'failed'
  | 'floodwait'
  | 'privacy_restricted'
  | 'skipped';

export interface MessageLog {
  id: number;
  status: MessageStatus;
  attempts: number;
  tg_user_id: string;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  error_message: string | null;
  last_attempt_at: string | null;
  sent_at: string | null;
}

export interface SystemLog {
  id: number;
  ts: string;
  level: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  event: string;
  message: string;
  campaign_id: number | null;
}

export interface Stats {
  totals: { members: number; groups: number; campaigns: number; templates: number };
  messages: { sent: number; failed: number; pending: number; skipped: number };
  activeCampaigns: number[];
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }

  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

const post = <T,>(path: string, body?: unknown) =>
  request<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined });

export const api = {
  stats: () => request<Stats>('/stats'),
  me: () =>
    request<{ connected: boolean; account?: { username: string | null; firstName: string | null }; error?: string }>(
      '/me',
    ),

  groups: () => request<{ groups: Group[] }>('/groups'),
  scrape: (identifier: string, restart = false) =>
    post<{ status: string }>('/groups/scrape', { identifier, restart }),
  scrapeJobs: () => request<{ jobs: ScrapeJob[] }>('/scrape-jobs'),

  members: (params: { q?: string; groupId?: number; page?: number }) =>
    request<{ members: Member[]; total: number }>(`/members?${qs(params)}`),

  templates: () => request<{ templates: Template[]; variables: string[] }>('/templates'),
  createTemplate: (name: string, body: string) =>
    post<{ template: Template }>('/templates', { name, body }),
  deleteTemplate: (id: number) => request<void>(`/templates/${id}`, { method: 'DELETE' }),
  preview: (body: string, first_name: string) =>
    post<{ preview: string; validation: { valid: boolean; errors: string[] } }>(
      '/templates/preview',
      { body, first_name },
    ),

  campaigns: () => request<{ campaigns: Campaign[] }>('/campaigns'),
  campaign: (id: number) =>
    request<{ campaign: Campaign; breakdown: Record<MessageStatus, number> }>(`/campaigns/${id}`),
  createCampaign: (input: {
    name: string;
    groupId: number;
    templateId: number;
    excludePreviouslyContacted?: boolean;
  }) => post<{ campaign: Campaign }>('/campaigns', input),
  startCampaign: (id: number) => post<{ status: string }>(`/campaigns/${id}/start`),
  pauseCampaign: (id: number) => post<{ status: string }>(`/campaigns/${id}/pause`),
  retryFailed: (id: number) => post<{ requeued: number }>(`/campaigns/${id}/retry-failed`),
  messages: (id: number, params: { q?: string; status?: string; page?: number }) =>
    request<{ messages: MessageLog[]; total: number }>(`/campaigns/${id}/messages?${qs(params)}`),

  logs: (params: { level?: string; q?: string; campaignId?: number }) =>
    request<{ logs: SystemLog[]; total: number }>(`/logs?${qs(params)}`),
};

function qs(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') search.set(k, String(v));
  }
  return search.toString();
}
