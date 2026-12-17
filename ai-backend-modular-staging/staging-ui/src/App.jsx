import { useEffect, useState } from "react";

const monthNames = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

export default function App() {
  const [token, setToken] = useState(sessionStorage.getItem("admin_token") || "");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [forms, setForms] = useState([]);
  const [formId, setFormId] = useState("");
  const [message, setMessage] = useState("");
  const [file, setFile] = useState(null);
  const [messages, setMessages] = useState([]);
  const [result, setResult] = useState(null);
  const [monthlyPreview, setMonthlyPreview] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function login(event) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      const response = await fetch("/auth/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Login failed.");
      sessionStorage.setItem("admin_token", data.access_token);
      setToken(data.access_token);
      setPassword("");
    } catch (err) {
      setError(err.message || "Unable to sign in.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!token) return;
    async function loadForms() {
      try {
        const response = await fetch("/monthly-forms/", {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || "Could not load monthly forms.");
        const list = Array.isArray(data) ? data : data.items || data.monthly_forms || [];
        setForms(list);
        if (list.length) {
          const december2026 = list.find(
            item => Number(item.month) === 12 && Number(item.year) === 2026
          );
          setFormId(String((december2026 || list[0]).id));
        }
      } catch (err) {
        setError(err.message);
      }
    }
    loadForms();
  }, [token]);

  async function sendMessage(event) {
    event.preventDefault();
    if ((!message.trim() && !file) || !formId || loading) return;

    const text = message.trim();
    const attachedFile = file;

    // Send the preceding conversation so the chatbot can resolve follow-ups.
    const history = messages.slice(-6).map(item => ({
      role: item.role === "admin" ? "user" : "assistant",
      content: String(item.text || "")
    })).filter(item => item.content.trim());

    setMessages(previous => [
      ...previous,
      {
        id: Date.now(),
        role: "admin",
        text,
        fileName: attachedFile?.name || ""
      }
    ]);
    setMessage("");
    setFile(null);
    setError("");
    setLoading(true);

    try {
      if (attachedFile) {
        setMonthlyPreview(null);

        const body = new FormData();
        body.append("monthlyFormId", formId);
        body.append("file", attachedFile);

        const response = await fetch("/api/availability/extract", {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || data.detail || "File extraction failed.");

        setResult(data);
        setMessages(previous => [
          ...previous,
          {
            id: Date.now() + 2,
            role: "system",
            text: `File extraction completed. ${data.parsedEntries?.length || 0} lector records were found. Please review the results in the panel. This is a preview only.`
          }
        ]);
      } else {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            message: text,
            monthlyFormId: Number(formId),
            history
          })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || data.detail || "Chat request failed.");

        if (data.monthlyInputPreview) {
          setMonthlyPreview(data.monthlyInputPreview);
          setResult(null);
        }

        setMessages(previous => [
          ...previous,
          {
            id: Date.now() + 2,
            role: "system",
            text: data.reply || "ChurchBuddy received your message."
          }
        ]);
      }
    } catch (err) {
      setError(err.message || "Unable to process your message.");
    } finally {
      setLoading(false);
    }
  }

  function logout() {
    sessionStorage.removeItem("admin_token");
    setToken("");
    setForms([]);
    setResult(null);
    setMonthlyPreview(null);
    setMessages([]);
    setFile(null);
  }

  if (!token) {
    return (
      <main className="login-screen">
        <form className="login-card" onSubmit={login}>
          <div className="flower">✿</div>
          <p className="eyebrow">CHURCHBUDDY · STAGING</p>
          <h1>Welcome back</h1>
          <p className="muted">Sign in to the administrator workspace.</p>
          <label htmlFor="username">Admin ID</label>
          <input id="username" value={username}
            onChange={event => setUsername(event.target.value)}
            autoComplete="username" required />
          <label htmlFor="password">Password</label>
          <input id="password" type="password" value={password}
            onChange={event => setPassword(event.target.value)}
            autoComplete="current-password" required />
          {error && <p className="error">{error}</p>}
          <button className="primary" disabled={loading}>
            {loading ? "Signing in…" : "Sign in"}
          </button>
          <p className="small muted login-footer">Staging environment · No availability is submitted.</p>
        </form>
      </main>
    );
  }

  const selectedForm = forms.find(item => String(item.id) === formId);
  const monthLabel = selectedForm
    ? `${monthNames[Number(selectedForm.month) - 1]} ${selectedForm.year}`
    : "Choose a monthly form";

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">✿</span>
          <div>
            <strong>ChurchBuddy</strong>
            <span>ADMIN · STAGING</span>
          </div>
        </div>
        <button className="quiet-button" onClick={logout}>Sign out</button>
      </header>

      <main className="workspace chat-workspace">
        <section className="page-heading">
          <p className="eyebrow">MONTHLY WORKFLOW · AI ASSISTANT</p>
          <h1>Let's prepare the monthly assignments.</h1>
          <p className="muted">
            Share lector availability and Special Masses in a conversation.
            ChurchBuddy will help organise the information for your review.
          </p>
        </section>

        <section className="panel month-panel">
          <div>
            <p className="step">MONTHLY FORM</p>
            <label htmlFor="monthly-form">Month and year</label>
            <select id="monthly-form" value={formId}
              onChange={event => {
                setFormId(event.target.value);
                setResult(null);
                setMessages([]);
              }}>
              <option value="">Choose a monthly form</option>
              {forms.map(item => (
                <option key={item.id} value={item.id}>
                  {monthNames[Number(item.month) - 1] || item.month} {item.year}
                  {item.is_open === false ? " · Closed" : ""}
                </option>
              ))}
            </select>
          </div>
          <div className="month-summary">
            <span className="small muted">Working month</span>
            <strong>{monthLabel}</strong>
            <span className="status-pill">Staging · Preview only</span>
          </div>
        </section>

        <div className="chat-layout">
          <section className="panel chat-panel">
            <div className="chat-heading">
              <div>
                <p className="step">CHURCHBUDDY ASSISTANT</p>
                <h2>Monthly planning conversation</h2>
              </div>
              <span className="online-dot">Staging</span>
            </div>

            <div className="conversation">
              <div className="chat-message assistant-message">
                <span className="avatar">✿</span>
                <div className="bubble">
                  <strong>Hello! Let's prepare {monthLabel}.</strong>
                  <p>You can paste lector availability, list Special Masses and Community Services, or attach an availability file.</p>
                  <p>You can send the information in one message or several messages. We will keep everything together for review.</p>
                  <span className="small muted">AI conversation integration is being built in staging.</span>
                </div>
              </div>

              {messages.map(item => (
                <div className={`chat-message ${item.role === "admin" ? "admin-message" : "assistant-message"}`} key={item.id}>
                  {item.role !== "admin" && <span className="avatar">✿</span>}
                  <div className="bubble">
                    {item.text && <p>{item.text}</p>}
                    {item.fileName && <div className="attachment-chip">📎 {item.fileName}</div>}
                  </div>
                </div>
              ))}

              {loading && (
                <div className="chat-message assistant-message">
                  <span className="avatar">✿</span>
                  <div className="bubble muted">ChurchBuddy is reviewing your information…</div>
                </div>
              )}
            </div>

            {error && <div className="error-banner">{error}</div>}

            <form className="composer" onSubmit={sendMessage}>
              {file && (
                <div className="selected-file">
                  <span>📎 {file.name}</span>
                  <button type="button" className="remove-file"
                    onClick={() => setFile(null)} aria-label="Remove attachment">×</button>
                </div>
              )}
              <textarea
                value={message}
                onChange={event => setMessage(event.target.value)}
                placeholder={`Message ChurchBuddy about ${monthLabel}…\n\nPaste lector availability or Special Masses here.`}
                rows={5}
                disabled={!formId || loading}
              />
              <div className="composer-actions">
                <label className="attach-button">
                  <span>＋ Attach file</span>
                  <input type="file"
                    accept="image/jpeg,image/png,image/webp,image/tiff,application/pdf,.xlsx"
                    onChange={event => setFile(event.target.files?.[0] || null)}
                    disabled={loading} />
                </label>
                <span className="small muted">Image · PDF · Excel · Max 10 MB</span>
                <button className="send-button" type="submit"
                  disabled={(!message.trim() && !file) || !formId || loading}>
                  {loading ? "Working…" : "Send ↑"}
                </button>
              </div>
            </form>
            <p className="small muted privacy-note">
              Staging only. Messages are held in this browser session. No availability or assignments are saved to the database.
            </p>
          </section>

          <aside className="panel review-panel">
            <p className="step">WORKSPACE</p>
            <h2>Review &amp; progress</h2>
            <p className="muted small">Information extracted from attachments will appear here.</p>

            <div className="progress-item">
              <span className="progress-icon">1</span>
              <div><strong>Lector availability</strong><p className="small muted">Upload or paste the monthly roster.</p></div>
            </div>
            <div className="progress-item">
              <span className="progress-icon">2</span>
              <div><strong>Special Services</strong><p className="small muted">Include community Masses and frozen Sunday slots.</p></div>
            </div>
            <div className="progress-item">
              <span className="progress-icon">3</span>
              <div><strong>Clarifications</strong><p className="small muted">Resolve missing duties, dates and Mass timings.</p></div>
            </div>
            <div className="progress-item">
              <span className="progress-icon">4</span>
              <div><strong>Admin approval</strong><p className="small muted">Nothing proceeds without your approval.</p></div>
            </div>

            {monthlyPreview && (
              <div className="extraction-summary">
                <h3>Monthly planning preview</h3>
                <div className="mini-stat">
                  <strong>{monthlyPreview.special_services?.length || 0}</strong>
                  <span>Special services</span>
                </div>
                <div className="mini-stat">
                  <strong>{monthlyPreview.lector_availability?.length || 0}</strong>
                  <span>Lector records</span>
                </div>
                <div className="mini-stat">
                  <strong>{monthlyPreview.warnings?.length || 0}</strong>
                  <span>Warnings</span>
                </div>
                <span className="status-pill">Preview only · Not saved</span>
              </div>
            )}

            {result && (
              <div className="extraction-summary">
                <h3>Latest extraction</h3>
                <div className="mini-stat"><strong>{result.parsedEntries?.length || 0}</strong><span>Records found</span></div>
                <div className="mini-stat"><strong>{result.parsedEntries?.filter(item => item.lector_id).length || 0}</strong><span>Names matched</span></div>
                <div className="mini-stat"><strong>{result.parsedEntries?.filter(item => item.requires_manual_review).length || 0}</strong><span>Need review</span></div>
                <span className="status-pill">Preview only</span>
              </div>
            )}
          </aside>
        </div>

        {monthlyPreview && (
          <section className="panel results">
            <div className="section-heading">
              <div>
                <p className="step">MONTHLY PLANNING · PREVIEW</p>
                <h2>Parsed monthly information</h2>
                <p className="muted">{monthLabel}</p>
              </div>
              <span className="status-pill">Not saved</span>
            </div>

            <div className="notice">
              Review every date, service, lector match and warning. No availability or assignments have been saved.
              {monthlyPreview.requires_manual_review ? " Manual review is required." : ""}
            </div>

            <h3>Special Masses and Community Services</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Date</th><th>Time</th><th>Service</th><th>Sunday slot</th></tr>
                </thead>
                <tbody>
                  {(monthlyPreview.special_services || []).map((item, index) => (
                    <tr key={`service-${index}`}>
                      <td>{item.date || "—"}</td>
                      <td>{item.time || "—"}</td>
                      <td>{item.service_name || item.name || "—"}</td>
                      <td>{item.is_frozen_sunday_slot ? "Frozen Sunday slot" : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {(monthlyPreview.frozen_time_slots || []).length > 0 && (
      <>
        <h3>Frozen Mass slots</h3>
        <p className="muted">
          These slots are reserved and must not receive AI assignments.
          Blank service names are intentional.
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Time</th>
                <th>Service</th>
                <th>Freeze reason</th>
              </tr>
            </thead>
            <tbody>
              {monthlyPreview.frozen_time_slots.map((slot, index) => (
                <tr key={`frozen-${slot.date}-${slot.time}-${index}`}>
                  <td>{slot.date || "—"}</td>
                  <td>{slot.time || "—"}</td>
                  <td>{slot.service_name || "—"}</td>
                  <td>
                    {slot.freeze_reason === "default_sunday_slot"
                      ? "Default Sunday freeze"
                      : "Special service"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    )}

    {(monthlyPreview.whole_day_frozen_dates || []).length > 0 && (
      <>
        <h3>Whole-day frozen dates</h3>
        <p className="warning">
          No AI assignments will be made on these dates. The entire date
          requires manual freeze configuration in the dashboard.
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Special service time</th>
                <th>Service</th>
                <th>Required action</th>
              </tr>
            </thead>
            <tbody>
              {monthlyPreview.whole_day_frozen_dates.map((date, index) => {
                const services = (monthlyPreview.manual_special_services || [])
                  .filter((item) => item.date === date);

                return (
                  <tr key={`whole-day-${date}-${index}`}>
                    <td>{date}</td>
                    <td>
                      {services.length
                        ? services.map((item) => item.time || "—").join(", ")
                        : "—"}
                    </td>
                    <td>
                      {services.length
                        ? services.map((item) => item.service_name || "—").join(", ")
                        : "—"}
                    </td>
                    <td>Freeze the entire date manually in the dashboard</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </>
    )}

    <p className="muted">
      Preview only: freeze details are shown for review and are not yet
      persisted to, or enforced by, the assignment database.
    </p>

    <h3>Lector availability</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>#</th><th>Submitted name</th><th>Matched lector</th><th>Availability</th><th>Mass</th><th>Responsibilities</th><th>Review notes</th></tr>
                </thead>
                <tbody>
                  {(monthlyPreview.lector_availability || []).map((entry, index) => (
                    <tr key={`lector-${index}`}>
                      <td>{entry.source_number ?? index + 1}</td>
                      <td>{entry.source_name || "—"}</td>
                      <td>{entry.matched_name || "No match"}</td>
                      <td>{entry.day_availability || "—"}{entry.available_days?.length ? `: ${entry.available_days.join(", ")}` : ""}</td>
                      <td>{entry.mass_preference || "Review"}</td>
                      <td>{entry.responsibilities?.join(", ") || "Confirm"}</td>
                      <td>{entry.warnings?.join(" ") || (entry.requires_manual_review ? "Manual review required" : "—")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h3>Generated lector assignments</h3>
            <p className="muted">
              Proposed schedule using the existing assignment rules.
              Frozen dates and times are excluded. No assignments have been saved.
            </p>
            {(monthlyPreview.assignment_preview || []).length > 0 ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Time</th>
                      <th>Mass</th>
                      <th>Responsibility</th>
                      <th>Position</th>
                      <th>Assigned lector</th>
                      <th>Special text</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthlyPreview.assignment_preview.map((item, index) => (
                      <tr key={`assignment-${item.assignment_id ?? index}`}>
                        <td>{item.date || "—"}</td>
                        <td>{item.mass_time || "—"}</td>
                        <td>{item.mass_type || "—"}</td>
                        <td>{item.responsibility || "—"}</td>
                        <td>{item.position_number ?? "—"}</td>
                        <td>{item.lector_name || "Unassigned"}</td>
                        <td>{item.special_text || "—"}</td>
                        <td>
                          {item.is_frozen
                            ? "Frozen"
                            : item.lector_name
                              ? "Proposed"
                              : "Unassigned"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">
                No assignment positions were returned. Check that the selected
                staging monthly form has generated positions.
              </p>
            )}

            {(monthlyPreview.assignment_unfilled_positions || []).length > 0 && (
              <>
                <h3>Positions needing manual review</h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>Date</th><th>Time</th><th>Responsibility</th><th>Position</th></tr>
                    </thead>
                    <tbody>
                      {monthlyPreview.assignment_unfilled_positions.map((item, index) => (
                        <tr key={`unfilled-${index}`}>
                          <td>{item.date || item.assignment_date || "—"}</td>
                          <td>{item.mass_time || item.time || "—"}</td>
                          <td>{item.responsibility || "—"}</td>
                          <td>{item.position_number ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {monthlyPreview.assignment_distribution &&
              Object.keys(monthlyPreview.assignment_distribution).length > 0 && (
                <>
                  <h3>Assignment distribution</h3>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Lector</th><th>Assignments</th></tr></thead>
                      <tbody>
                        {Object.entries(monthlyPreview.assignment_distribution).map(
                          ([lector, count]) => (
                            <tr key={`distribution-${lector}`}>
                              <td>{lector}</td>
                              <td>{typeof count === "object"
                                ? count.total ?? count.assignment_count ?? "—"
                                : count}</td>
                            </tr>
                          )
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

            <p className="muted">
              Assignment preview is read-only. Review the complete schedule before
              any separate approval and save process.
            </p>

            {monthlyPreview.warnings?.length > 0 && (
              <>
                <h3>Monthly planning warnings</h3>
                <ul>
                  {monthlyPreview.warnings.map((warning, index) => (
                    <li key={`warning-${index}`}>{typeof warning === "string" ? warning : JSON.stringify(warning)}</li>
                  ))}
                </ul>
              </>
            )}
            <p className="small muted">Preview only. No database submission is enabled.</p>
          </section>
        )}

        {result && (
          <section className="panel results">
            <div className="section-heading">
              <div>
                <p className="step">EXTRACTION RESULT</p>
                <h2>Parsed lector records</h2>
                <p className="muted">{result.monthlyForm?.title || monthLabel}</p>
              </div>
              <span className="status-pill">Preview only</span>
            </div>

            <div className="notice">
              {result.parsedEntries?.length || 0} records extracted. No availability has been submitted.
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>#</th><th>Submitted name</th><th>Matched lector</th><th>Days</th><th>Mass</th><th>Responsibilities</th><th>Review notes</th></tr>
                </thead>
                <tbody>
                  {(result.parsedEntries || []).map(entry => (
                    <tr key={`${entry.source_number}-${entry.source_name}`}>
                      <td>{entry.source_number}</td>
                      <td>{entry.source_name}</td>
                      <td>{entry.matched_name || "No match"}</td>
                      <td>{entry.day_availability || "—"}{entry.available_days?.length ? `: ${entry.available_days.join(", ")}` : ""}</td>
                      <td>{entry.mass_preference || "Review"}</td>
                      <td>{entry.responsibilities?.join(", ") || "Confirm"}</td>
                      <td>{entry.warnings?.join(" ") || (entry.requires_manual_review ? "Manual review required" : "—")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <details className="raw-text">
              <summary>View extracted source text</summary>
              <pre>{result.extractedText}</pre>
            </details>
            <p className="small muted">Review only. Database submission is not enabled.</p>
          </section>
        )}
      </main>
    </div>
  );
}
