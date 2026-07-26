import { useEffect, useState } from 'react';
import { api } from '../api';
import { usePolled, useDebounced } from '../hooks';
import { Card, Empty, Banner } from '../components';

const STARTER = 'Hi {{first_name}}, I help founders with X — want to chat?';

export function Templates() {
  const [name, setName] = useState('');
  const [body, setBody] = useState(STARTER);
  const [sampleName, setSampleName] = useState('Rohan');
  const [error, setError] = useState<string | null>(null);

  const [preview, setPreview] = useState('');
  const [issues, setIssues] = useState<string[]>([]);

  const { data, refresh } = usePolled(() => api.templates(), 5000);
  const debouncedBody = useDebounced(body);
  const debouncedSample = useDebounced(sampleName);

  useEffect(() => {
    let cancelled = false;
    api
      .preview(debouncedBody, debouncedSample)
      .then((res) => {
        if (cancelled) return;
        setPreview(res.preview);
        setIssues(res.validation.errors);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [debouncedBody, debouncedSample]);

  async function save() {
    setError(null);
    try {
      await api.createTemplate(name.trim(), body);
      setName('');
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <>
      <div className="grid-2">
        <Card title="New template" description="Placeholders are filled in per recipient at send time.">
          {error && <Banner kind="error">{error}</Banner>}

          <div className="field">
            <label htmlFor="tname">Name</label>
            <input
              id="tname"
              type="text"
              placeholder="Founder intro"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="tbody">Message</label>
            <textarea id="tbody" value={body} onChange={(e) => setBody(e.target.value)} />
          </div>

          <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>
            Available: {(data?.variables ?? []).map((v) => `{{${v}}}`).join(' · ')}
          </p>

          {issues.length > 0 && <Banner kind="warn">{issues.join(' ')}</Banner>}

          <button
            className="primary"
            disabled={!name.trim() || !body.trim() || issues.length > 0}
            onClick={() => void save()}
          >
            Save template
          </button>
        </Card>

        <Card title="Preview" description="Exactly what the recipient receives.">
          <div className="field">
            <label htmlFor="sample">Preview as</label>
            <input
              id="sample"
              type="text"
              value={sampleName}
              onChange={(e) => setSampleName(e.target.value)}
              placeholder="Leave blank to see the fallback"
            />
          </div>
          <div className="preview">{preview}</div>
          {!sampleName.trim() && (
            <p className="muted" style={{ fontSize: 12 }}>
              With no first name stored, the fallback keeps the sentence readable.
            </p>
          )}
        </Card>
      </div>

      <Card title="Saved templates">
        {(data?.templates ?? []).length === 0 ? (
          <Empty>No templates yet.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Body</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(data?.templates ?? []).map((t) => (
                  <tr key={t.id}>
                    <td>{t.name}</td>
                    <td className="muted">{t.body}</td>
                    <td>
                      <button
                        className="small danger"
                        onClick={() => void api.deleteTemplate(t.id).then(refresh)}
                      >
                        Delete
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
