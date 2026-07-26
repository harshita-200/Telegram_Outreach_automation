import { api } from '../api';
import { usePolled } from '../hooks';
import { Card, StatTile, ProgressMeter, Pill, Empty, timeAgo } from '../components';

export function Overview({ onOpenCampaign }: { onOpenCampaign: (id: number) => void }) {
  const { data: stats } = usePolled(() => api.stats());
  const { data: campaignData } = usePolled(() => api.campaigns());

  const campaigns = campaignData?.campaigns ?? [];
  const active = campaigns.filter((c) => c.status === 'running' || c.status === 'paused');
  const messages = stats?.messages;

  return (
    <>
      <div className="kpi-row">
        <StatTile label="Members collected" value={stats?.totals.members ?? 0} sub={`${stats?.totals.groups ?? 0} groups`} />
        <StatTile label="Messages sent" value={messages?.sent ?? 0} color="var(--status-good)" />
        <StatTile label="Pending" value={messages?.pending ?? 0} color="var(--status-idle)" />
        <StatTile label="Skipped" value={messages?.skipped ?? 0} color="var(--status-serious)" sub="privacy or unreachable" />
        <StatTile label="Failed" value={messages?.failed ?? 0} color="var(--status-critical)" />
      </div>

      <Card
        title="Active runs"
        description="Live progress for anything currently running or paused."
      >
        {active.length === 0 ? (
          <Empty>Nothing is running right now.</Empty>
        ) : (
          active.map((c) => (
            <div key={c.id} style={{ marginBottom: 20 }}>
              <div className="card-head" style={{ marginBottom: 8 }}>
                <div>
                  <strong>{c.name}</strong>{' '}
                  <span className="muted">· {c.group_title ?? `group ${c.group_id}`}</span>
                </div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <Pill status={c.status} />
                  <button className="small" onClick={() => onOpenCampaign(c.id)}>
                    Open
                  </button>
                </div>
              </div>
              <ProgressMeter campaign={c} />
              {c.paused_reason && (
                <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                  Paused: {c.paused_reason}
                </p>
              )}
            </div>
          ))
        )}
      </Card>

      <Card title="Recent runs" description="History of every messaging campaign.">
        {campaigns.length === 0 ? (
          <Empty>No campaigns yet.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Group</th>
                  <th>Status</th>
                  <th className="num">Targets</th>
                  <th className="num">Sent</th>
                  <th className="num">Failed</th>
                  <th className="num">Skipped</th>
                  <th>Started</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {campaigns.slice(0, 12).map((c) => (
                  <tr key={c.id}>
                    <td>{c.name}</td>
                    <td className="muted">{c.group_title ?? '—'}</td>
                    <td>
                      <Pill status={c.status} />
                    </td>
                    <td className="num">{c.total_targets.toLocaleString()}</td>
                    <td className="num">{c.sent_count.toLocaleString()}</td>
                    <td className="num">{c.failed_count.toLocaleString()}</td>
                    <td className="num">{c.skipped_count.toLocaleString()}</td>
                    <td className="muted">{timeAgo(c.started_at)}</td>
                    <td>
                      <button className="small" onClick={() => onOpenCampaign(c.id)}>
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
