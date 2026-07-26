import { useState } from 'react';
import { api } from '../api';
import { usePolled, useDebounced } from '../hooks';
import { Card, Pill, Empty, Banner, displayName, timeAgo } from '../components';

export function Groups() {
  const [identifier, setIdentifier] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState<number | ''>('');
  const debouncedQuery = useDebounced(query);

  const { data: groupData, refresh } = usePolled(() => api.groups(), 3000);
  const { data: jobData } = usePolled(() => api.scrapeJobs(), 2000);
  const { data: memberData } = usePolled(
    () => api.members({ q: debouncedQuery, groupId: groupFilter || undefined }),
    4000,
    [debouncedQuery, groupFilter],
  );

  const groups = groupData?.groups ?? [];

  async function startScrape() {
    setBusy(true);
    setError(null);
    try {
      await api.scrape(identifier.trim());
      setIdentifier('');
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Card
        title="Collect members"
        description="Paste a group @username, a t.me link, or a numeric id. Collection runs in the background and checkpoints after every page."
      >
        {error && <Banner kind="error">{error}</Banner>}
        <div className="row">
          <div className="field">
            <label htmlFor="identifier">Group</label>
            <input
              id="identifier"
              type="text"
              placeholder="@startupfoundersindia"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && identifier.trim() && void startScrape()}
            />
          </div>
          <div className="shrink">
            <button
              className="primary"
              disabled={busy || !identifier.trim()}
              onClick={() => void startScrape()}
            >
              {busy ? 'Starting…' : 'Start scrape'}
            </button>
          </div>
        </div>
      </Card>

      <div className="grid-2">
        <Card title="Groups">
          {groups.length === 0 ? (
            <Empty>No groups scraped yet.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Title</th>
                    <th className="num">Stored</th>
                    <th>Last scraped</th>
                  </tr>
                </thead>
                <tbody>
                  {groups.map((g) => (
                    <tr key={g.id}>
                      <td>
                        {g.title ?? g.tg_group_id}
                        {g.username && <div className="muted">@{g.username}</div>}
                      </td>
                      <td className="num">{g.stored_members.toLocaleString()}</td>
                      <td className="muted">{timeAgo(g.last_scraped_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Collection runs" description="Checkpointed progress per run.">
          {(jobData?.jobs ?? []).length === 0 ? (
            <Empty>No collection runs yet.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Group</th>
                    <th>Status</th>
                    <th className="num">Offset</th>
                    <th className="num">Fetched</th>
                  </tr>
                </thead>
                <tbody>
                  {(jobData?.jobs ?? []).slice(0, 10).map((j) => (
                    <tr key={j.id}>
                      <td>{j.group_title ?? `#${j.group_id}`}</td>
                      <td>
                        <Pill status={j.status} />
                        {j.error_message && <div className="muted">{j.error_message}</div>}
                      </td>
                      <td className="num">{j.last_offset.toLocaleString()}</td>
                      <td className="num">{j.total_fetched.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card title="Members" description={`${(memberData?.total ?? 0).toLocaleString()} people collected.`}>
        <div className="toolbar">
          <input
            type="search"
            placeholder="Search name or username…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search members"
          />
          <select
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value ? Number(e.target.value) : '')}
            aria-label="Filter by group"
          >
            <option value="">All groups</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.title ?? g.tg_group_id}
              </option>
            ))}
          </select>
        </div>

        {(memberData?.members ?? []).length === 0 ? (
          <Empty>No members match.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Username</th>
                  <th>Telegram ID</th>
                  <th>Flags</th>
                  <th>Collected</th>
                </tr>
              </thead>
              <tbody>
                {(memberData?.members ?? []).map((m) => (
                  <tr key={m.id}>
                    <td>{displayName(m)}</td>
                    <td className="muted">{m.username ? `@${m.username}` : '—'}</td>
                    <td className="mono">{m.tg_user_id}</td>
                    <td className="muted">
                      {[m.is_bot ? 'bot' : null, m.is_premium ? 'premium' : null]
                        .filter(Boolean)
                        .join(', ') || '—'}
                    </td>
                    <td className="muted">{timeAgo(m.collected_at)}</td>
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
