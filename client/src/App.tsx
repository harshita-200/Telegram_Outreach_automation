import { useState } from 'react';
import { api } from './api';
import { usePolled } from './hooks';
import { Banner } from './components';
import { Overview } from './views/Overview';
import { Groups } from './views/Groups';
import { Templates } from './views/Templates';
import { Campaigns } from './views/Campaigns';
import { Logs } from './views/Logs';

type Tab = 'overview' | 'groups' | 'templates' | 'campaigns' | 'logs';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'groups', label: 'Groups & members' },
  { id: 'templates', label: 'Templates' },
  { id: 'campaigns', label: 'Campaigns' },
  { id: 'logs', label: 'Activity log' },
];

export default function App() {
  const [tab, setTab] = useState<Tab>('overview');
  const [selectedCampaign, setSelectedCampaign] = useState<number | null>(null);

  const { data: me } = usePolled(() => api.me(), 30_000);

  function openCampaign(id: number) {
    setSelectedCampaign(id);
    setTab('campaigns');
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <h1>Telegram Outreach</h1>
          <small>
            {me?.connected
              ? `connected as ${me.account?.username ? `@${me.account.username}` : (me.account?.firstName ?? 'account')}`
              : 'not connected'}
          </small>
        </div>
      </header>

      {me && !me.connected && (
        <Banner kind="warn">
          No Telegram session yet. Run <code>npm run login</code> in the project folder to complete
          the one-time OTP flow, then reload this page.
        </Banner>
      )}

      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            className="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id);
              if (t.id === 'campaigns') setSelectedCampaign(null);
            }}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main>
        {tab === 'overview' && <Overview onOpenCampaign={openCampaign} />}
        {tab === 'groups' && <Groups />}
        {tab === 'templates' && <Templates />}
        {tab === 'campaigns' && (
          <Campaigns selected={selectedCampaign} onSelect={setSelectedCampaign} />
        )}
        {tab === 'logs' && <Logs />}
      </main>
    </div>
  );
}
