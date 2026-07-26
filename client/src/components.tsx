import type { ReactNode } from 'react';
import type { Campaign, MessageStatus } from './api';

/** Status is always rendered as colour + label, never colour alone. */
export const STATUS_COLOR: Record<string, string> = {
  sent: 'var(--status-good)',
  completed: 'var(--status-good)',
  running: 'var(--accent)',
  processing: 'var(--accent)',
  pending: 'var(--status-idle)',
  paused: 'var(--status-warning)',
  floodwait: 'var(--status-warning)',
  skipped: 'var(--status-serious)',
  privacy_restricted: 'var(--status-serious)',
  failed: 'var(--status-critical)',
  INFO: 'var(--status-idle)',
  SUCCESS: 'var(--status-good)',
  WARNING: 'var(--status-warning)',
  ERROR: 'var(--status-critical)',
};

const STATUS_LABEL: Record<string, string> = {
  privacy_restricted: 'privacy blocked',
  floodwait: 'rate limited',
};

export function Pill({ status }: { status: string }) {
  return (
    <span className="pill">
      <span className="dot" style={{ background: STATUS_COLOR[status] ?? 'var(--status-idle)' }} />
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

export function StatTile({
  label,
  value,
  sub,
  color,
}: {
  label: string;
  value: number | string;
  sub?: string;
  color?: string;
}) {
  return (
    <div className="stat-tile">
      <div className="label">
        {color && <span className="swatch" style={{ background: color }} />}
        {label}
      </div>
      <div className="value">{typeof value === 'number' ? value.toLocaleString() : value}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
  );
}

/**
 * Campaign progress as one part-to-whole bar. The legend repeats every number,
 * so the bar sits on top of readable values rather than replacing them.
 */
export function ProgressMeter({ campaign }: { campaign: Campaign }) {
  const total = Math.max(campaign.total_targets, 1);
  const remaining = Math.max(
    campaign.total_targets - campaign.sent_count - campaign.failed_count - campaign.skipped_count,
    0,
  );

  const segments = [
    { key: 'sent', label: 'Sent', count: campaign.sent_count, color: 'var(--status-good)' },
    { key: 'skipped', label: 'Skipped', count: campaign.skipped_count, color: 'var(--status-serious)' },
    { key: 'failed', label: 'Failed', count: campaign.failed_count, color: 'var(--status-critical)' },
  ];

  const done = campaign.sent_count + campaign.failed_count + campaign.skipped_count;
  const percent = Math.round((done / total) * 100);

  return (
    <div>
      <div
        className="meter"
        role="img"
        aria-label={`${percent}% processed: ${campaign.sent_count} sent, ${campaign.skipped_count} skipped, ${campaign.failed_count} failed, ${remaining} pending`}
      >
        {segments
          .filter((s) => s.count > 0)
          .map((s) => (
            <span
              key={s.key}
              style={{ width: `${(s.count / total) * 100}%`, background: s.color }}
            />
          ))}
      </div>

      <div className="meter-legend">
        {segments.map((s) => (
          <span key={s.key}>
            <span className="swatch" style={{ background: s.color }} />
            {s.label} <b>{s.count.toLocaleString()}</b>
          </span>
        ))}
        <span>
          <span className="swatch" style={{ background: 'var(--status-idle)' }} />
          Pending <b>{remaining.toLocaleString()}</b>
        </span>
        <span className="muted">
          {percent}% of {campaign.total_targets.toLocaleString()}
        </span>
      </div>
    </div>
  );
}

export function Card({
  title,
  description,
  actions,
  children,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="card">
      {(title || actions) && (
        <div className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Banner({ kind, children }: { kind: 'error' | 'warn'; children: ReactNode }) {
  return (
    <div className={`banner ${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <strong>{kind === 'error' ? 'Error' : 'Note'}</strong>
      <span>{children}</span>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function displayName(m: {
  username: string | null;
  first_name: string | null;
  last_name: string | null;
}): string {
  const full = [m.first_name, m.last_name].filter(Boolean).join(' ');
  return full || (m.username ? `@${m.username}` : '(no name)');
}

export function timeAgo(iso: string | null): string {
  if (!iso) return '—';
  // SQLite's datetime('now') returns UTC with no zone marker, hence the Z.
  const then = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`).getTime();
  const seconds = Math.round((Date.now() - then) / 1000);

  if (!Number.isFinite(seconds)) return '—';
  if (seconds < 60) return `${Math.max(seconds, 0)}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

export type { MessageStatus };
