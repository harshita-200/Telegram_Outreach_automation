import { useState } from 'react';
import { api } from '../api';
import { usePolled, useDebounced } from '../hooks';
import { Card, Pill, ProgressMeter, Empty, Banner, displayName, timeAgo } from '../components';

export function Campaigns({
  selected,
  onSelect,
}: {
  selected: number | null;
  onSelect: (id: number | null) => void;
}) {
  return selected === null ? (
    <CampaignList onSelect={onSelect} />
  ) : (
    <CampaignDetail id={selected} onBack={() => onSelect(null)} />
  );
}

function CampaignList({ onSelect }: { onSelect: (id: number) => void }) {
  const { data, refresh } = usePolled(() => api.campaigns(), 2000);
  const { data: groupData } = usePolled(() => api.groups(), 10_000);
  const { data: templateData } = usePolled(() => api.templates(), 10_000);

  const [name, setName] = useState('');
  const [groupId, setGroupId] = useState<number | ''>('');
  const [templateId, setTemplateId] = useState<number | ''>('');
  const [exclude, setExclude] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setError(null);
    try {
      const res = await api.createCampaign({
        name: name.trim(),
        groupId: Number(groupId),
        templateId: Number(templateId),
        excludePreviouslyContacted: exclude,
      });
      setName('');
      refresh();
      onSelect(res.campaign.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const ready = name.trim() && groupId && templateId;

  return (
    <>
      <Card
        title="New campaign"
        description="Creating a campaign builds the full to-do list up front. Nothing is sent until you press Start."
      >
        {error && <Banner kind="error">{error}</Banner>}

        <div className="row">
          <div className="field">
            <label htmlFor="cname">Name</label>
            <input
              id="cname"
              type="text"
              placeholder="Founders outreach — July"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="cgroup">Group</label>
            <select
              id="cgroup"
              value={groupId}
              onChange={(e) => setGroupId(e.target.value ? Number(e.target.value) : '')}
            >
              <option value="">Select…</option>
              {(groupData?.groups ?? []).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title ?? g.tg_group_id} ({g.stored_members})
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="ctemplate">Template</label>
            <select
              id="ctemplate"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value ? Number(e.target.value) : '')}
            >
              <option value="">Select…</option>
              {(templateData?.templates ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <label style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '4px 0 14px' }}>
          <input
            type="checkbox"
            checked={exclude}
            onChange={(e) => setExclude(e.target.checked)}
            style={{ width: 'auto' }}
          />
          Skip anyone already messaged in an earlier campaign
        </label>

        <button className="primary" disabled={!ready} onClick={() => void create()}>
          Create campaign
        </button>
      </Card>

      <Card title="All campaigns">
        {(data?.campaigns ?? []).length === 0 ? (
          <Empty>No campaigns yet.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Status</th>
                  <th className="num">Targets</th>
                  <th className="num">Sent</th>
                  <th>Created</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(data?.campaigns ?? []).map((c) => (
                  <tr key={c.id}>
                    <td>
                      {c.name}
                      <div className="muted">{c.group_title ?? '—'}</div>
                    </td>
                    <td>
                      <Pill status={c.status} />
                    </td>
                    <td className="num">{c.total_targets.toLocaleString()}</td>
                    <td className="num">{c.sent_count.toLocaleString()}</td>
                    <td className="muted">{timeAgo(c.created_at)}</td>
                    <td>
                      <button className="small" onClick={() => onSelect(c.id)}>
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

function CampaignDetail({ id, onBack }: { id: number; onBack: () => void }) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const debouncedQuery = useDebounced(query);

  const { data, refresh } = usePolled(() => api.campaign(id), 2000, [id]);
  const { data: messageData } = usePolled(
    () => api.messages(id, { q: debouncedQuery, status }),
    2000,
    [id, debouncedQuery, status],
  );

  const campaign = data?.campaign;

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  if (!campaign) return <Card>Loading…</Card>;

  return (
    <>
      <button className="small" onClick={onBack} style={{ marginBottom: 14 }}>
        ← All campaigns
      </button>

      {error && <Banner kind="error">{error}</Banner>}

      {campaign.status === 'paused' && campaign.paused_reason?.includes('PEER_FLOOD') && (
        <Banner kind="warn">
          Telegram flagged this account for spam. Leave it idle for several hours before resuming —
          restarting straight away risks a permanent restriction.
        </Banner>
      )}

      <Card
        title={campaign.name}
        description={`${campaign.group_title ?? 'Unknown group'} · template "${campaign.template_name ?? '—'}"`}
        actions={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Pill status={campaign.status} />
            {campaign.status === 'running' ? (
              <button onClick={() => void act(() => api.pauseCampaign(id))}>Pause</button>
            ) : (
              <button
                className="primary"
                disabled={campaign.status === 'completed'}
                onClick={() => void act(() => api.startCampaign(id))}
              >
                {campaign.status === 'paused' ? 'Resume' : 'Start'}
              </button>
            )}
            {campaign.failed_count > 0 && (
              <button onClick={() => void act(() => api.retryFailed(id))}>
                Retry {campaign.failed_count} failed
              </button>
            )}
          </div>
        }
      >
        <ProgressMeter campaign={campaign} />
        {campaign.paused_reason && (
          <p className="muted" style={{ fontSize: 12, marginTop: 10 }}>
            {campaign.paused_reason}
          </p>
        )}
      </Card>

      <Card
        title="Per-person status"
        description="One row per recipient — the same rows the sender works through."
      >
        <div className="toolbar">
          <input
            type="search"
            placeholder="Search name or username…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search recipients"
          />
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="sent">Sent</option>
            <option value="failed">Failed</option>
            <option value="privacy_restricted">Privacy blocked</option>
            <option value="skipped">Skipped</option>
          </select>
          <span className="muted">{(messageData?.total ?? 0).toLocaleString()} rows</span>
        </div>

        {(messageData?.messages ?? []).length === 0 ? (
          <Empty>No recipients match.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Recipient</th>
                  <th>Status</th>
                  <th className="num">Attempts</th>
                  <th>Last attempt</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {(messageData?.messages ?? []).map((m) => (
                  <tr key={m.id}>
                    <td>
                      {displayName(m)}
                      {m.username && <div className="muted">@{m.username}</div>}
                    </td>
                    <td>
                      <Pill status={m.status} />
                    </td>
                    <td className="num">{m.attempts}</td>
                    <td className="muted">{timeAgo(m.sent_at ?? m.last_attempt_at)}</td>
                    <td className="muted">{m.error_message ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
