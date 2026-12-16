import React, { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import "./AIChat.css";

const API_URL = "";

export default function AIChat() {
  const [messages, setMessages] = useState([]);
  const [activeTab, setActiveTab] = useState("chat");
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [forms, setForms] = useState([]);
  const [selectedFormId, setSelectedFormId] = useState("");
  const [formsLoading, setFormsLoading] = useState(true);
  const [availabilityPreview, setAvailabilityPreview] = useState([]);
  const [selectedEntries, setSelectedEntries] = useState([]);
  const [submissionArmed, setSubmissionArmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [submissionMessage, setSubmissionMessage] = useState("");
  const [extractedText, setExtractedText] = useState("");
  const conversationEndRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    async function loadForms() {
      const token = sessionStorage.getItem("admin_token");
      if (!token) {
        setFormsLoading(false);
        return;
      }

      try {
        const response = await fetch(`${API_URL}/monthly-forms/`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.detail || data.error || "Could not load monthly forms.");
        }

        const formList = Array.isArray(data)
          ? data
          : data?.items || data?.monthly_forms || [];
        setForms(formList);

        if (formList.length) {
          const december2026 = formList.find(
            item => Number(item.month) === 12 && Number(item.year) === 2026
          );
          setSelectedFormId(String((december2026 || formList[0]).id));
        }
      } catch (err) {
        setError(err.message || "Could not load monthly forms.");
      } finally {
        setFormsLoading(false);
      }
    }

    loadForms();
  }, []);

  useEffect(() => {
    conversationEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, loading, availabilityPreview, extractedText]);

  const selectedForm = forms.find(item => String(item.id) === selectedFormId);
  const monthLabel = selectedForm
    ? selectedForm.title || `${selectedForm.month}/${selectedForm.year}`
    : "Choose a monthly form";

  function addAssistantMessage(content) {
    setMessages(previous => [...previous, { id: Date.now(), role: "assistant", content }]);
  }

  async function extractAvailability(fileToExtract = uploadFile) {
    const token = sessionStorage.getItem("admin_token");
    if (!token) {
      setError("Please log in to ChurchBuddy Admin first.");
      return;
    }
    if (!selectedFormId || !fileToExtract) {
      setError("Select a monthly form and an availability file first.");
      return;
    }

    setError("");
    setSubmissionMessage("");
    setAvailabilityPreview([]);
    setSelectedEntries([]);
    setSubmissionArmed(false);
    setExtractedText("");
    setLoading(true);

    setMessages(previous => [
      ...previous,
      { id: Date.now(), role: "user", content: `Please extract this monthly availability file: ${fileToExtract.name}`, fileName: fileToExtract.name }
    ]);
    setUploadFile(null);

    try {
      const body = new FormData();
      body.append("file", fileToExtract);
      body.append("monthlyFormId", selectedFormId);

      const response = await fetch(`${API_URL}/api/availability/extract`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body
      });
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || data.detail || "Could not extract availability.");
      }

      const entries = Array.isArray(data.preview) ? data.preview : [];
      setAvailabilityPreview(entries);
      setExtractedText(data.extractedText || data.extracted_text || "");
      const note = entries.length
        ? `I've extracted ${entries.length} availability entries for ${monthLabel}. Review the entries below. Nothing has been submitted yet.`
        : (data.extractedText || data.extracted_text)
          ? "I've read the document. It doesn't contain numbered lector availability entries, but you can now ask me questions about its contents without uploading it again."
          : "The file was processed, but no readable text was returned.";
      addAssistantMessage(note);
    } catch (err) {
      setError(err.message || "Could not extract availability.");
      addAssistantMessage("I couldn't extract that file. Please check the file format and try again.");
    } finally {
      setLoading(false);
    }
  }

  function toggleEntry(index, checked) {
    setSelectedEntries(current =>
      checked ? [...current, index] : current.filter(item => item !== index)
    );
    setSubmissionArmed(false);
  }

  async function submitAvailability() {
    if (!submissionArmed) {
      setSubmissionArmed(true);
      return;
    }

    const token = sessionStorage.getItem("admin_token");
    if (!token) {
      setError("Please log in to ChurchBuddy Admin first.");
      return;
    }

    const submissions = selectedEntries
      .map(index => availabilityPreview[index])
      .filter(entry => entry?.ready_for_submission === true)
      .map(entry => entry.submission_payload);

    if (!submissions.length || submissions.length !== selectedEntries.length) {
      setError("Select only entries marked ready for submission.");
      return;
    }

    setError("");
    setSubmissionMessage("");
    setSubmitting(true);

    try {
      const response = await fetch(`${API_URL}/api/availability/submit`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          confirm: true,
          monthlyFormId: Number(selectedFormId),
          submissions
        })
      });
      const data = await response.json();

      if (!response.ok || data.saved !== true) {
        throw new Error(data.error || data.detail || "Availability was not saved.");
      }

      const success = `Successfully submitted ${data.submitted_count ?? submissions.length} availability records.`;
      setSubmissionMessage(success);
      addAssistantMessage(success);
      setSelectedEntries([]);
      setSubmissionArmed(false);
      setAvailabilityPreview([]);
      setExtractedText("");
    } catch (err) {
      setError(err.message || "Availability was not saved.");
      setSubmissionArmed(false);
    } finally {
      setSubmitting(false);
    }
  }

  async function sendMessage(event) {
    event.preventDefault();

    if (uploadFile) {
      await extractAvailability(uploadFile);
      return;
    }

    const message = question.trim();
    if (!message || loading) return;

    const token = sessionStorage.getItem("admin_token");
    if (!token) {
      setError("Please log in to ChurchBuddy Admin first.");
      return;
    }

    setError("");
    setQuestion("");

    const previousHistory = messages
      .filter(item => item.role === "user" || item.role === "assistant")
      .slice(-10)
      .map(item => ({ role: item.role, content: item.content }));

    setMessages(previous => [...previous, { id: Date.now(), role: "user", content: message }]);
    setLoading(true);

    try {
      const response = await fetch(`${API_URL}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          message,
          history: previousHistory,
          documentContext: extractedText,
          monthlyFormId: selectedFormId ? Number(selectedFormId) : null
        })
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || data.detail || "Something went wrong.");
      }

      setMessages(previous => [
        ...previous,
        {
          id: Date.now(),
          role: "assistant",
          content: data.reply || "No reply received.",
          downloads: Array.isArray(data.downloads) ? data.downloads : []
        }
      ]);
      if (data.monthlyInputPreview) {
        setMessages(previous => [
          ...previous,
          {
            id: Date.now() + 1,
            role: "assistant",
            content: "Monthly planning information was prepared as a preview below."
          }
        ]);
        setAvailabilityPreview([]);
      }
    } catch (err) {
      setError(err.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  async function downloadExport(download) {
    const token = sessionStorage.getItem("admin_token");

    if (!token) {
      setError("Please log in to ChurchBuddy Admin first.");
      return;
    }

    try {
      setError("");

      const response = await fetch(`${API_URL}${download.url}`, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || data.detail || "Unable to download schedule.");
      }

      const blob = await response.blob();
      const objectUrl = window.URL.createObjectURL(blob);
      const anchor = document.createElement("a");

      anchor.href = objectUrl;
      anchor.download = `lector-schedule-${download.formId}${download.page ? `-page-${download.page}` : ""}.${download.format === "xlsx" ? "xlsx" : download.format === "png" ? "png" : "pdf"}`;

      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();

      window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);
    } catch (err) {
      setError(err.message || "Unable to download schedule.");
    }
  }

  function handleFileChange(event) {
    const file = event.target.files?.[0] || null;
    setUploadFile(file);
    setError("");
    setSubmissionArmed(false);
    event.target.value = "";
  }

  return (
    <div className="cb-app">
      <header className="cb-topbar">
        <a className="cb-brand" href="/admin">
          <span className="cb-brand-flower">✿</span>
          <span className="cb-brand-copy">
            <strong>ChurchBuddy</strong>
            <small>ADMINISTRATION</small>
          </span>
        </a>
        <span className="cb-topbar-status"><i /> WORKSPACE</span>
      </header>

      <main className="cb-workspace">
        <section className="cb-page-heading">
          <div>
            <p className="cb-eyebrow">MONTHLY WORKFLOW · AI ASSISTANT</p>
            <h1>Planning, <em>made simpler.</em></h1>
            <p className="cb-subtitle">
              Chat about lector availability, monthly assignments and special services.
              Attach a file whenever you need ChurchBuddy to extract information.
            </p>
          </div>
          <div className="cb-month-picker">
            <label htmlFor="cb-month">WORKING MONTH</label>
            <select
              id="cb-month"
              value={selectedFormId}
              onChange={event => {
                setSelectedFormId(event.target.value);
                setAvailabilityPreview([]);
                setSelectedEntries([]);
                setExtractedText("");
                setMessages([]);
                setError("");
              }}
              disabled={formsLoading || forms.length === 0 || loading || submitting}
            >
              {forms.length === 0 && (
                <option value="">
                  {formsLoading ? "Loading months…" : "No monthly forms available"}
                </option>
              )}
              {forms.map(form => (
                <option key={form.id} value={String(form.id)}>
                  {form.title || `${form.month}/${form.year}`}
                </option>
              ))}
            </select>
          </div>
        </section>

        <section className="cb-chat-card">
          <div className="cb-chat-header">
            <div className="cb-assistant-identity">
              <span className="cb-assistant-avatar">✿</span>
              <div>
                <strong>ChurchBuddy AI</strong>
                <small>Your monthly planning assistant</small>
              </div>
            </div>
            <span className="cb-preview-pill">Preview mode</span>
          </div>

          <div className="cb-chat-tabs" role="tablist" aria-label="AI workspace">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "chat"}
              className={activeTab === "chat" ? "active" : ""}
              onClick={() => setActiveTab("chat")}
            >
              AI Conversation
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "review"}
              className={activeTab === "review" ? "active" : ""}
              onClick={() => setActiveTab("review")}
            >
              Extraction Review
              {availabilityPreview.length > 0 && (
                <span className="cb-tab-count">{availabilityPreview.length}</span>
              )}
            </button>
          </div>

          {activeTab === "chat" && (
          <div className="cb-conversation" aria-live="polite">
            {messages.length === 0 && (
              <div className="cb-welcome">
                <span className="cb-welcome-flower">✿</span>
                <p className="cb-eyebrow">A LITTLE HELP, RIGHT HERE</p>
                <h2>How can I help you today?</h2>
                <p>Ask about lector records, paste availability, or attach your monthly roster.</p>
                <div className="cb-suggestions">
                  <button type="button" onClick={() => setQuestion("Show me the lector availability for this month.")}>
                    Show lector availability <span>↗</span>
                  </button>
                  <button type="button" onClick={() => setQuestion("Help me organise the special Masses for this month.")}>
                    Organise special Masses <span>↗</span>
                  </button>
                </div>
              </div>
            )}

            {messages.map(item => (
              <div className={`cb-message-row ${item.role === "user" ? "is-user" : "is-assistant"}`} key={item.id}>
                {item.role === "assistant" && <span className="cb-message-avatar">✿</span>}
                <div className="cb-message-content">
                  <div className="cb-message-author">{item.role === "user" ? "You" : "ChurchBuddy"}</div>
                  <div className="cb-bubble">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        table: ({ children }) => (
                          <div className="cb-markdown-table-wrap">
                            <table>{children}</table>
                          </div>
                        )
                      }}
                    >
                      {item.content
                        .replace(/\\\\\|/g, "|")
                        .replace(/^\s*\\\s*$/gm, "")}
                    </ReactMarkdown>

                    {Array.isArray(item.downloads) && item.downloads.map((download, index) => (
                      <button
                        key={`${download.formId}-${download.format}-${index}`}
                        type="button"
                        className="cb-download-button"
                        onClick={() => downloadExport(download)}
                      >
                        ↓ Download {String(download.format || "pdf").toUpperCase()}{download.page ? ` – Page ${download.page}` : ""}
                      </button>
                    ))}

                    {item.fileName && (
                      <div className="cb-file-inline">📎 {item.fileName}</div>
                    )}
                  </div>
                </div>
              </div>
            ))}

            {loading && (
              <div className="cb-message-row is-assistant">
                <span className="cb-message-avatar">✿</span>
                <div className="cb-message-content">
                  <div className="cb-message-author">ChurchBuddy</div>
                  <div className="cb-bubble cb-thinking"><span /><span /><span /> Thinking through it…</div>
                </div>
              </div>
            )}


            <div ref={conversationEndRef} />
          </div>
          )}

          {activeTab === "review" && (
            <div className="cb-review-panel">
              {extractedText || availabilityPreview.length > 0 ? (
                <>
            {extractedText && (
              <details className="cb-extracted-text">
                <summary>View extracted source text</summary>
                <pre>{extractedText}</pre>
              </details>
            )}

            {availabilityPreview.length > 0 && (
              <section className="cb-inline-preview">
                <div className="cb-preview-heading">
                  <div>
                    <p className="cb-eyebrow">EXTRACTION PREVIEW</p>
                    <h3>Review availability entries</h3>
                    <p>Choose only entries marked ready. Nothing is saved until you confirm.</p>
                  </div>
                  <span className="cb-count">{availabilityPreview.length} found</span>
                </div>

                <div className="cb-entry-list">
                  {availabilityPreview.map((entry, index) => (
                    <article className="cb-entry-card" key={`${entry.source_number ?? index}-${index}`}>
                      <label className="cb-entry-top">
                        <input
                          type="checkbox"
                          checked={selectedEntries.includes(index)}
                          disabled={!entry.ready_for_submission || submitting}
                          onChange={event => toggleEntry(index, event.target.checked)}
                        />
                        <span className="cb-entry-name">
                          {entry.matched_name || entry.source_name || `Entry ${index + 1}`}
                        </span>
                        <span className={`cb-entry-status ${entry.ready_for_submission ? "ready" : "review"}`}>
                          {entry.ready_for_submission ? "Ready" : "Needs review"}
                        </span>
                      </label>
                      <div className="cb-entry-details">
                        <span><b>Submitted name</b>{entry.source_name || "—"}</span>
                        <span><b>Availability</b>{entry.day_availability || entry.available_days?.join(", ") || "—"}</span>
                        <span><b>Mass preference</b>{entry.mass_preference || "Review"}</span>
                        <span><b>Responsibilities</b>{entry.responsibilities?.join(", ") || "Confirm"}</span>
                      </div>
                      {entry.warnings?.length > 0 && (
                        <ul className="cb-entry-warnings">
                          {entry.warnings.map((warning, warningIndex) => <li key={warningIndex}>{warning}</li>)}
                        </ul>
                      )}
                      {entry.submission_payload && (
                        <details className="cb-payload-details">
                          <summary>View submission data</summary>
                          <pre>{JSON.stringify(entry.submission_payload, null, 2)}</pre>
                        </details>
                      )}
                    </article>
                  ))}
                </div>

                <div className="cb-submit-row">
                  <span>{selectedEntries.length} ready entr{selectedEntries.length === 1 ? "y" : "ies"} selected</span>
                  <button
                    type="button"
                    className="cb-submit-button"
                    onClick={submitAvailability}
                    disabled={submitting || selectedEntries.length === 0}
                  >
                    {submitting
                      ? "Submitting…"
                      : submissionArmed
                        ? `Confirm submission of ${selectedEntries.length}`
                        : `Review ${selectedEntries.length} for submission`}
                  </button>
                </div>
                {submissionArmed && (
                  <p className="cb-confirm-note">
                    Click confirm again to permanently submit these selected records.
                  </p>
                )}
              </section>
            )}

                  {availabilityPreview.length === 0 && (
                    <p className="cb-review-empty">
                      The document was read, but no availability entries were detected.
                      You can still ask ChurchBuddy questions about it in AI Conversation.
                    </p>
                  )}
                </>
              ) : (
                <div className="cb-review-empty">
                  <h3>No document extracted yet</h3>
                  <p>Attach a PDF, Excel file or image in AI Conversation to see its extracted text and availability review here.</p>
                  <button type="button" onClick={() => setActiveTab("chat")}>
                    Go to AI Conversation
                  </button>
                </div>
              )}
            </div>
          )}

          {error && <div className="cb-error" role="alert">{error}</div>}
          {submissionMessage && <div className="cb-success">{submissionMessage}</div>}

          {activeTab === "chat" && (
          <>
          <form className="cb-composer" onSubmit={sendMessage}>
            {uploadFile && (
              <div className="cb-selected-file">
                <span>📎 {uploadFile.name}</span>
                <button type="button" onClick={() => setUploadFile(null)} aria-label="Remove file">×</button>
              </div>
            )}
            <textarea
              value={question}
              onChange={event => setQuestion(event.target.value)}
              placeholder={`Message ChurchBuddy about ${monthLabel}…`}
              rows={2}
              disabled={loading || submitting}
              onKeyDown={event => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form.requestSubmit();
                }
              }}
            />
            <div className="cb-composer-footer">
              <div className="cb-composer-tools">
                <input
                  ref={fileInputRef}
                  className="cb-hidden-file"
                  type="file"
                  accept=".pdf,.xlsx,.jpg,.jpeg,.png,.webp,.tif,.tiff"
                  onChange={handleFileChange}
                  disabled={loading || submitting}
                />
                <button
                  type="button"
                  className="cb-attach-button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={loading || submitting}
                >
                  <span>＋</span> Attach file
                </button>
                <span className="cb-composer-hint">
                  {uploadFile ? "File ready · press Extract" : "PDF, Excel or image · Shift + Enter for a new line"}
                </span>
              </div>
              <button
                className="cb-send-button"
                type="submit"
                disabled={loading || submitting || (!question.trim() && !uploadFile)}
              >
                {loading ? "Working…" : uploadFile ? "Extract ↗" : "Send ↗"}
              </button>
            </div>
          </form>
          <p className="cb-privacy-note">
            <span>✧</span> Still Underdevelopment
          </p>
          </>
          )}
        </section>

     
      </main>
    </div>
  );
}
