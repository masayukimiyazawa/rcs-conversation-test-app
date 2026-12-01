import React, { useCallback, useEffect, useState } from 'react';

const POLL_INTERVAL_MS = 2000;

function formatTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleTimeString('ja-JP', { hour12: false });
}

export default function App() {
  const [config, setConfig] = useState(null);
  const [messages, setMessages] = useState([]);
  const [events, setEvents] = useState([]);
  const [draft, setDraft] = useState('');
  const [simulationDraft, setSimulationDraft] = useState('');
  const [customerDraft, setCustomerDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/messages');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      setMessages(data.messages || []);
      setEvents(data.events || []);
    } catch (err) {
      setError(`Failed to load messages: ${err.message}`);
    }
  }, []);

  useEffect(() => {
    fetch('/api/config')
      .then((response) => response.json())
      .then((data) => {
        setConfig(data);
        setCustomerDraft(data.customerNumber || '');
      })
      .catch((err) => setError(`Failed to load config: ${err.message}`));

    refresh();
    const timer = setInterval(refresh, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  async function sendMessage(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;

    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      setDraft('');
      await refresh();
    } catch (err) {
      setError(`Send failed: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function saveCustomerNumber(event) {
    event.preventDefault();
    const value = customerDraft.trim();
    if (!value || busy) return;

    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/customer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ customerNumber: value }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      setConfig((prev) => ({ ...prev, customerNumber: data.customerNumber }));
    } catch (err) {
      setError(`Failed to save customer number: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  async function simulateInbound(event) {
    event.preventDefault();
    const text = simulationDraft.trim();
    if (!text || busy) return;

    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/simulate-inbound', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      setSimulationDraft('');
      await refresh();
    } catch (err) {
      setError(`Simulation failed: ${err.message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="layout">
      <header className="header">
        <div>
          <h1>RCS Test Console</h1>
          <p className="subtitle">Vonage Messages API · Phase 1 (Agent side)</p>
        </div>
        <div className="badges">
          <span className={config?.privateKeyConfigured ? 'badge ok' : 'badge warn'}>
            Private key {config?.privateKeyConfigured ? 'ready' : 'missing'}
          </span>
          <span className="badge info">{config?.autoReply ? 'Auto reply ON' : 'Auto reply OFF'}</span>
        </div>
      </header>

      {error && <div className="error-banner">{error}</div>}

      <main className="columns">
        <section className="panel chat-panel">
          <div className="panel-header">
            <h2>Conversation</h2>
            <span className="muted">
              {config?.rcsSenderId || 'Agent'} → {config?.customerNumber || 'Customer'}
            </span>
          </div>

          <div className="messages">
            {messages.length === 0 && (
              <div className="empty">No messages yet. Send a test message or simulate an inbound one.</div>
            )}
            {messages.map((message) => (
              <article key={message.id} className={`message ${message.direction}`}>
                <div className="message-meta">
                  <strong>{message.direction === 'outbound' ? 'Agent' : 'Customer'}</strong>
                  <span>{formatTime(message.createdAt || message.timestamp)}</span>
                  <span className="type-tag">{message.type || 'text'}</span>
                  {message.simulated && <span className="type-tag sim">simulated</span>}
                  {message.direction === 'outbound' && (
                    <span className={`status-tag ${message.status}`}>{message.status}</span>
                  )}
                </div>
                <div className="message-body">{message.text}</div>
                {message.messageUuid && (
                  <div className="uuid">{message.messageUuid}</div>
                )}
              </article>
            ))}
          </div>

          <form className="composer" onSubmit={sendMessage}>
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Type a message to the customer (RCS text)"
              rows={3}
              maxLength={3072}
              disabled={busy}
            />
            <button className="primary" type="submit" disabled={busy || !draft.trim()}>
              Send RCS
            </button>
          </form>
        </section>

        <aside className="side">
          <section className="panel">
            <div className="panel-header"><h2>Webhook setup</h2></div>
            <dl className="settings">
              <dt>Inbound URL</dt>
              <dd><code>{config?.webhooks?.inbound || '—'}</code></dd>
              <dt>Status URL</dt>
              <dd><code>{config?.webhooks?.status || '—'}</code></dd>
              <dt>Public base</dt>
              <dd><code>{config?.publicBaseUrl || 'not set'}</code></dd>
            </dl>
            <p className="hint">
              Start <code>cloudflared tunnel --url http://localhost:3000</code>, then set the two URLs above
              in your Vonage application's Messages capability.
            </p>
          </section>

          <section className="panel">
            <div className="panel-header"><h2>Customer number</h2></div>
            <form className="simulator" onSubmit={saveCustomerNumber}>
              <input
                value={customerDraft}
                onChange={(event) => setCustomerDraft(event.target.value)}
                placeholder="Customer number in E.164 (e.g. 819012345678)"
                disabled={busy}
              />
              <button type="submit" disabled={busy || !customerDraft.trim()}>Save</button>
              <p className="hint">Set the destination number for RCS sending. No leading + or 00.</p>
            </form>
          </section>

          {config?.simulationEnabled && (
            <section className="panel">
              <div className="panel-header"><h2>Simulate inbound</h2></div>
              <form className="simulator" onSubmit={simulateInbound}>
                <input
                  value={simulationDraft}
                  onChange={(event) => setSimulationDraft(event.target.value)}
                  placeholder="Customer reply (local test only)"
                  disabled={busy}
                />
                <button type="submit" disabled={busy || !simulationDraft.trim()}>Inject</button>
              </form>
            </section>
          )}

          <section className="panel events-panel">
            <div className="panel-header"><h2>Webhook log</h2><span className="muted">latest {events.length}</span></div>
            <div className="events">
              {events.length === 0 && <div className="empty">No webhook events received.</div>}
              {events.map((event) => (
                <details key={event.id}>
                  <summary>
                    <span className={`event-kind ${event.kind}`}>{event.kind}</span>
                    <span>{formatTime(event.createdAt)}</span>
                  </summary>
                  <pre>{JSON.stringify(event.payload, null, 2)}</pre>
                </details>
              ))}
            </div>
          </section>
        </aside>
      </main>
    </div>
  );
}
