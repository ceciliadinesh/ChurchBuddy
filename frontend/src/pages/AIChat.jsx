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
  const [uploadFile, setUploadFile] = useState(null);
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
          const today = new Date();
          const currentKey = today.getFullYear() * 100 + today.getMonth() + 1;
          const formKey = item => Number(item.year) * 100 + Number(item.month);
          const orderedForms = [...formList].sort(
            (a, b) => formKey(a) - formKey(b)
          );
          const defaultMonthlyForm =
            orderedForms.find(item => formKey(item) === currentKey) ||
            orderedForms.find(item => formKey(item) > currentKey) ||
            orderedForms[orderedForms.length - 1];

          setSelectedFormId(String(defaultMonthlyForm.id));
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
  }, [messages, loading, extractedText]);

  const selectedForm = forms.find(item => String(item.id) === selectedFormId);
  const monthLabel = selectedForm
    ? selectedForm.title || `${selectedForm.month}/${selectedForm.year}`
    : "Choose a monthly form";

  function addAssistantMessage(content) {
    setMessages(previous => [...previous, { id: Date.now(), role: "assistant", content }]);
  }

  async function extractSpecialServices(fileToExtract = uploadFile) {
    const token = sessionStorage.getItem("admin_token");
    if (!token) {
      setError("Please log in to ChurchBuddy Admin first.");
      return;
    }
    if (!selectedFormId || !fileToExtract) {
      setError("Select a month and a document first.");
      return;
    }

    setError("");
    setExtractedText("");
    setLoading(true);

    setMessages(previous => [
      ...previous,
      { id: Date.now(), role: "user", content: `Please read this monthly Special Mass and Community Service document: ${fileToExtract.name}`, fileName: fileToExtract.name }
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

      setExtractedText(data.extractedText || data.extracted_text || "");
      const specialSaved = Number(data.specialServicesSaved || 0);
      const specialFound = Number(data.specialServicesFound || 0);
      const specialNote = specialSaved
        ? ` Saved ${specialSaved} Special Mass/Community Service entries to the ${monthLabel} schedule as frozen dates.`
        : specialFound
          ? ` Found ${specialFound} Special Mass/Community Service entries, but none were newly saved (they may already exist).`
          : "";

      const readableText = data.extractedText || data.extracted_text;
      const note = specialSaved
        ? `I've read the document and saved ${specialSaved} Special Mass/Community Service entries to the ${monthLabel} schedule as frozen dates.`
        : specialFound
          ? `I've read the document and found ${specialFound} Special Mass/Community Service entries. They were already saved in the ${monthLabel} schedule.`
          : readableText
            ? `I've read the document, but found no Special Mass or Community Service entries for ${monthLabel}. You can still ask me questions about its contents.`
            : `The file was processed, but no readable text was returned.`;
      addAssistantMessage(note);
    } catch (err) {
      setError(err.message || "Could not read the Special Mass document.");
      addAssistantMessage("I couldn't extract that file. Please check the file format and try again.");
    } finally {
      setLoading(false);
    }
  }

  async function sendMessage(event) {
    event.preventDefault();

    if (uploadFile) {
      await extractSpecialServices(uploadFile);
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
              Chat with ChurchBuddy and upload monthly documents to extract Special Masses and Community Services.
            </p>
          </div>
          <div className="cb-month-picker">
            <label htmlFor="cb-month">WORKING MONTH</label>
            <select
              id="cb-month"
              value={selectedFormId}
              onChange={event => {
                setSelectedFormId(event.target.value);
                setExtractedText("");
                setMessages([]);
                setError("");
              }}
              disabled={formsLoading || forms.length === 0 || loading}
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
          </div>

          {activeTab === "chat" && (
          <div className="cb-conversation" aria-live="polite">
            {messages.length === 0 && (
              <div className="cb-welcome">
                <span className="cb-welcome-flower">✿</span>
                <p className="cb-eyebrow">A LITTLE HELP, RIGHT HERE</p>
                <h2>How can I help you today?</h2>
                <p>Ask a question or attach your monthly Special Mass and Community Service document.</p>
                <div className="cb-suggestions">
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

          {error && <div className="cb-error" role="alert">{error}</div>}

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
              disabled={loading}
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
                  disabled={loading}
                />
                <button
                  type="button"
                  className="cb-attach-button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={loading}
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
                disabled={loading || (!question.trim() && !uploadFile)}
              >
                {loading ? "Working…" : uploadFile ? "Extract Special Masses ↗" : "Send ↗"}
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
