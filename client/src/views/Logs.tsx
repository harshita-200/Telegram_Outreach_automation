import { useState } from 'react';
import { api } from '../api';
import { usePolled, useDebounced } from '../hooks';
import { Card, Empty, STATUS_COLOR } from '../components';

export function Logs() {
  const [level, setLevel] = useState('');
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounced(query);

  const { data } = usePolled(() => api.logs({ level, q: debouncedQuery }), 2000, [
    level,
    debouncedQuery,
  ]);

  return (
    <Card
      title="Activity log"
      description="The same entries written to data/activity.log, searchable here."
    >
      <div className="toolbar">
        <input
          type="search"
          placeholder="Search events…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search log"
        />
        <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Filter by level">
          <option value="">All levels</option>
          <option value="INFO">Info</option>
          <option value="SUCCESS">Success</option>
          <option value="WARNING">Warning</option>
          <option value="ERROR">Error</option>
        </select>
        <span className="muted">{(data?.total ?? 0).toLocaleString()} entries</span>
      </div>

      {(data?.logs ?? []).length === 0 ? (
        <Empty>Nothing logged yet.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Level</th>
                <th>Event</th>
                <th>Message</th>
              </tr>
            </thead>
            <tbody>
              {(data?.logs ?? []).map((entry) => (
                <tr key={entry.id}>
                  <td className="mono">{entry.ts}</td>
                  <td>
                    <span className="pill">
                      <span
                        className="dot"
                        style={{ background: STATUS_COLOR[entry.level] ?? 'var(--status-idle)' }}
                      />
                      {entry.level}
                    </span>
                  </td>
                  <td className="mono">{entry.event}</td>
                  <td>{entry.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
