import { useEffect, useMemo, useState } from "react";
import {
  Search,
  Plus,
  Pencil,
  UserRoundX,
  RefreshCw,
  Users,
  UserCheck,
  UserX,
  Phone,
  X,
  Contact,
  Smartphone,
  CalendarDays,
  ClipboardCheck,
  Clock,
  ChevronDown,
  FileText,
  UserRound,
} from "lucide-react";
import "./LectorManagement.css";

const API_URL = "";
const emptyForm = {
  first_name: "",
  last_name: "",
  phone: "",
};

const MONTHS = [
  "January", "February", "March", "April",
  "May", "June", "July", "August",
  "September", "October", "November", "December",
];

function getList(data) {
  return Array.isArray(data) ? data : data?.items || [];
}

async function getErrorMessage(response, fallback) {
  const data = await response.json().catch(() => ({}));

  if (typeof data.detail === "string") return data.detail;
  if (data.detail?.message) return data.detail.message;

  return fallback;
}

function getInitials(lector) {
  return `${lector.first_name?.[0] || ""}${lector.last_name?.[0] || ""}`.toUpperCase();
}

/* ---------- Monthly form helpers ---------- */

function getFormDate(form) {
  if (!form) return null;

  const titleMatch = String(form.title || "").match(/([A-Za-z]+)\s+(\d{4})/);
  const rawMonth = form.month ?? form.month_number ?? form.month_name;
  let monthIndex = -1;

  if (typeof rawMonth === "number" || /^\d+$/.test(String(rawMonth ?? ""))) {
    const numericMonth = Number(rawMonth);
    if (numericMonth >= 1 && numericMonth <= 12) monthIndex = numericMonth - 1;
  } else if (rawMonth) {
    const normalized = String(rawMonth).trim().toLowerCase();
    monthIndex = MONTHS.findIndex(
      (month) =>
        month.toLowerCase() === normalized ||
        month.toLowerCase().startsWith(normalized)
    );
  }

  if (monthIndex < 0 && titleMatch) {
    monthIndex = MONTHS.findIndex(
      (month) => month.toLowerCase() === titleMatch[1].toLowerCase()
    );
  }

  const year = Number(form.year ?? titleMatch?.[2] ?? 0);

  if (!year || monthIndex < 0 || monthIndex > 11) return null;

  return { year, monthIndex, value: year * 12 + monthIndex };
}

function sortMonthlyForms(forms) {
  return [...forms].sort((a, b) => {
    const dateA = getFormDate(a)?.value ?? -Infinity;
    const dateB = getFormDate(b)?.value ?? -Infinity;
    return dateB - dateA;
  });
}

function getDefaultForm(forms) {
  if (!forms.length) return null;

  const now = new Date();
  const currentValue = now.getFullYear() * 12 + now.getMonth();

  const currentMonthForm = forms.find(
    (form) => getFormDate(form)?.value === currentValue
  );
  if (currentMonthForm) return currentMonthForm;

  const latestPastForm = forms.find(
    (form) => (getFormDate(form)?.value ?? Infinity) <= currentValue
  );

  return latestPastForm || forms[0];
}

function getSubmissionName(submission) {
  const lector = submission.lector;
  const id = submission.lector_id;

  if (!lector) return `Lector #${id}`;

  const firstName = lector.first_name || lector.firstname || "";
  const lastName = lector.last_name || lector.lastname || "";
  const combined = `${firstName} ${lastName}`.trim();

  return combined || lector.full_name || lector.name || `Lector #${id}`;
}

/* ---------- Submission details ---------- */

function SubmissionDetails({ submission }) {
  return (
    <div className="lector-sub-details">
      <div className="lector-sub-info-grid">
        <div className="lector-sub-info-item">
          <span>Submission ID</span>
          <strong>{submission.submission_id ?? "—"}</strong>
        </div>
        <div className="lector-sub-info-item">
          <span>Lector ID</span>
          <strong>{submission.lector_id ?? "—"}</strong>
        </div>
        <div className="lector-sub-info-item">
          <span>Day availability</span>
          <strong>{submission.day_availability || "Not specified"}</strong>
        </div>
        <div className="lector-sub-info-item">
          <span>Mass preference</span>
          <strong>{submission.mass_preference || "Not specified"}</strong>
        </div>
      </div>

      <div className="lector-sub-section">
        <h4><CalendarDays size={16} /> Available days</h4>
        {submission.available_days?.length ? (
          <div className="lector-sub-tags">
            {submission.available_days.map((day, index) => (
              <span key={`${day}-${index}`}>{day}</span>
            ))}
          </div>
        ) : <p>Not specified</p>}
      </div>

      <div className="lector-sub-section">
        <h4><ClipboardCheck size={16} /> Responsibilities</h4>
        {submission.responsibilities?.length ? (
          <div className="lector-sub-tags">
            {submission.responsibilities.map((item, index) => (
              <span key={`${item}-${index}`}>{item}</span>
            ))}
          </div>
        ) : <p>None selected</p>}
      </div>

      <div className="lector-sub-section">
        <h4><Clock size={16} /> Unavailable dates</h4>
        {submission.unavailable_dates?.length ? (
          <div className="lector-sub-dates">
            {submission.unavailable_dates.map((date, index) => (
              <div className="lector-sub-date-item" key={`${date.start_date}-${index}`}>
                <CalendarDays size={16} />
                <div>
                  <strong>{date.start_date} to {date.end_date}</strong>
                  {date.reason && <span>{date.reason}</span>}
                </div>
              </div>
            ))}
          </div>
        ) : <p>No unavailable dates submitted.</p>}
      </div>

      <div className="lector-sub-section">
        <h4>Additional requests</h4>
        <p className="lector-sub-requests">
          {submission.additional_requests || "None"}
        </p>
      </div>
    </div>
  );
}

export default function LectorManagement() {
  const [lectors, setLectors] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  // Monthly availability submissions
  const [monthlyForms, setMonthlyForms] = useState([]);
  const [selectedMonthlyForm, setSelectedMonthlyForm] = useState("");
  const [submissions, setSubmissions] = useState([]);
  const [submissionSearch, setSubmissionSearch] = useState("");
  const [submissionsLoading, setSubmissionsLoading] = useState(true);
  const [submissionsError, setSubmissionsError] = useState("");

  function headers() {
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${sessionStorage.getItem("admin_token")}`,
    };
  }

  async function loadLectors() {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(`${API_URL}/lectors/`, {
        headers: headers(),
      });

      if (!response.ok) {
        throw new Error(
          await getErrorMessage(response, "Unable to load lectors.")
        );
      }

      setLectors(getList(await response.json()));
    } catch (err) {
      setError(err.message || "Unable to load lectors.");
    } finally {
      setLoading(false);
    }
  }

  async function loadSubmissionsFor(formId) {
    setSubmissionsLoading(true);
    setSubmissionsError("");

    try {
      const response = await fetch(
        `${API_URL}/availability/monthly-form/${formId}`,
        { headers: headers() }
      );

      if (!response.ok) {
        throw new Error(
          await getErrorMessage(response, "Unable to load submissions.")
        );
      }

      setSubmissions(getList(await response.json()));
    } catch (err) {
      setSubmissions([]);
      setSubmissionsError(err.message || "Unable to load submissions.");
    } finally {
      setSubmissionsLoading(false);
    }
  }

  async function loadMonthlyForms() {
    setSubmissionsLoading(true);
    setSubmissionsError("");

    try {
      const response = await fetch(`${API_URL}/monthly-forms/`, {
        headers: headers(),
      });

      if (!response.ok) {
        throw new Error(
          await getErrorMessage(response, "Unable to load monthly forms.")
        );
      }

      const formList = sortMonthlyForms(getList(await response.json()));
      setMonthlyForms(formList);

      if (!formList.length) {
        setSelectedMonthlyForm("");
        setSubmissions([]);
        setSubmissionsLoading(false);
        return;
      }

      const formId = String(getDefaultForm(formList).id);
      setSelectedMonthlyForm(formId);
      await loadSubmissionsFor(formId);
    } catch (err) {
      setSubmissionsError(err.message || "Unable to load monthly forms.");
      setSubmissionsLoading(false);
    }
  }

  async function changeMonthlyForm(formId) {
    setSelectedMonthlyForm(formId);
    setSubmissionSearch("");

    if (!formId) {
      setSubmissions([]);
      return;
    }

    await loadSubmissionsFor(formId);
  }

  useEffect(() => {
    loadLectors();
    loadMonthlyForms();
  }, []);

  const activeCount = lectors.filter((lector) => lector.is_active).length;
  const inactiveCount = lectors.length - activeCount;

  const filteredLectors = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return lectors;

    return lectors.filter((lector) => {
      const fullName =
        `${lector.first_name || ""} ${lector.last_name || ""}`.toLowerCase();
      const phone = (lector.phone || "").toLowerCase();

      return fullName.includes(query) || phone.includes(query);
    });
  }, [lectors, search]);

  const filteredSubmissions = useMemo(() => {
    const query = submissionSearch.trim().toLowerCase();

    return submissions.filter((submission) =>
      getSubmissionName(submission).toLowerCase().includes(query)
    );
  }, [submissions, submissionSearch]);

  function startAdd() {
    setEditingId(null);
    setForm({ ...emptyForm });
    setShowForm(true);
    setError("");
    setMessage("");
  }

  function startEdit(lector) {
    setEditingId(lector.id);
    setForm({
      first_name: lector.first_name || "",
      last_name: lector.last_name || "",
      phone: lector.phone || "",
    });
    setShowForm(true);
    setError("");
    setMessage("");
  }

  function closeForm() {
    setShowForm(false);
    setEditingId(null);
    setForm({ ...emptyForm });
  }

  function updateField(event) {
    const { name, value } = event.target;

    setForm((current) => ({
      ...current,
      [name]: value,
    }));
  }

  async function saveLector(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    setSaving(true);

    const url = editingId
      ? `${API_URL}/lectors/${editingId}`
      : `${API_URL}/lectors/`;

    try {
      const response = await fetch(url, {
        method: editingId ? "PUT" : "POST",
        headers: headers(),
        body: JSON.stringify(form),
      });

      if (!response.ok) {
        throw new Error(
          await getErrorMessage(response, "Unable to save lector.")
        );
      }

      setMessage(
        editingId
          ? "Lector details updated successfully."
          : "New lector added successfully."
      );

      closeForm();
      await loadLectors();
    } catch (err) {
      setError(err.message || "Unable to save lector.");
    } finally {
      setSaving(false);
    }
  }

  async function deactivateLector(lector) {
    const confirmed = window.confirm(
      `Are you sure you want to deactivate ${lector.first_name} ${lector.last_name}?`
    );

    if (!confirmed) return;

    setError("");
    setMessage("");

    try {
      const response = await fetch(`${API_URL}/lectors/${lector.id}`, {
        method: "DELETE",
        headers: headers(),
      });

      if (!response.ok) {
        throw new Error(
          await getErrorMessage(response, "Unable to deactivate lector.")
        );
      }

      setMessage("Lector deactivated successfully.");
      await loadLectors();
    } catch (err) {
      setError(err.message || "Unable to deactivate lector.");
    }
  }

  return (
    <main className="lector-page">
      <header className="lector-page-header">
        <div>
          <div className="lector-eyebrow">
            <span className="lector-eyebrow-dot" />
            CHURCH ADMINISTRATION
          </div>

          <h1 className="lector-page-title">Lector Management</h1>

          <p className="lector-page-description">
            Manage your church lectors and keep their contact details up to date.
          </p>
        </div>

        <button className="lector-primary-button" onClick={startAdd}>
          <Plus size={19} strokeWidth={2.5} />
          <span>Add Lector</span>
        </button>
      </header>

      {error && (
        <div className="lector-alert lector-alert-error" role="alert">
          <span>{error}</span>
          <button onClick={() => setError("")} aria-label="Dismiss error">
            <X size={17} />
          </button>
        </div>
      )}

      {message && (
        <div className="lector-alert lector-alert-success" role="status">
          <span>{message}</span>
          <button onClick={() => setMessage("")} aria-label="Dismiss message">
            <X size={17} />
          </button>
        </div>
      )}

      <section className="lector-stats-grid">
        <article className="lector-stat-card">
          <div className="lector-stat-icon lector-stat-icon-total">
            <Users size={21} />
          </div>
          <div className="lector-stat-content">
            <span className="lector-stat-label">Total lectors</span>
            <strong>{lectors.length}</strong>
            <span className="lector-stat-note">Registered records</span>
          </div>
        </article>

        <article className="lector-stat-card">
          <div className="lector-stat-icon lector-stat-icon-active">
            <UserCheck size={21} />
          </div>
          <div className="lector-stat-content">
            <span className="lector-stat-label">Active lectors</span>
            <strong>{activeCount}</strong>
            <span className="lector-stat-note">Currently available</span>
          </div>
        </article>

        <article className="lector-stat-card">
          <div className="lector-stat-icon lector-stat-icon-inactive">
            <UserX size={21} />
          </div>
          <div className="lector-stat-content">
            <span className="lector-stat-label">Inactive lectors</span>
            <strong>{inactiveCount}</strong>
            <span className="lector-stat-note">Deactivated records</span>
          </div>
        </article>
      </section>

      <section className="lector-panel">
        <div className="lector-panel-header">
          <div>
            <div className="lector-panel-title-row">
              <h2>Registered lectors</h2>
              <span className="lector-count-badge">{lectors.length}</span>
            </div>
            <p>View and manage your lector directory.</p>
          </div>

          <button
            className="lector-refresh-button"
            onClick={loadLectors}
            disabled={loading}
            title="Refresh lectors"
            aria-label="Refresh lectors"
          >
            <RefreshCw size={17} className={loading ? "lector-spinning" : ""} />
          </button>
        </div>

        <div className="lector-toolbar">
          <div className="lector-search">
            <Search size={18} />
            <input
              type="search"
              placeholder="Search by name or mobile number..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Search lectors"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Clear search"
              >
                <X size={16} />
              </button>
            )}
          </div>

          <span className="lector-results-label">
            {filteredLectors.length}{" "}
            {filteredLectors.length === 1 ? "result" : "results"}
          </span>
        </div>

        {loading ? (
          <div className="lector-empty-state">
            <div className="lector-empty-icon">
              <RefreshCw size={25} className="lector-spinning" />
            </div>
            <h3>Loading lectors</h3>
            <p>Please wait while we fetch your lector records.</p>
          </div>
        ) : filteredLectors.length === 0 ? (
          <div className="lector-empty-state">
            <div className="lector-empty-icon">
              <Contact size={27} />
            </div>
            <h3>{search ? "No matching lectors" : "No lectors yet"}</h3>
            <p>
              {search
                ? "Try another name or mobile number."
                : "Add your first lector to start building your directory."}
            </p>
            {!search && (
              <button className="lector-primary-button" onClick={startAdd}>
                <Plus size={18} />
                Add your first lector
              </button>
            )}
          </div>
        ) : (
          <div className="lector-table-wrap">
            <table className="lector-table">
              <thead>
                <tr>
                  <th>LECTOR</th>
                  <th>MOBILE NUMBER</th>
                  <th>STATUS</th>
                  <th className="lector-actions-heading">ACTIONS</th>
                </tr>
              </thead>

              <tbody>
                {filteredLectors.map((lector) => (
                  <tr key={lector.id}>
                    <td>
                      <div className="lector-person">
                        <div className="lector-avatar">
                          {getInitials(lector) || <Users size={18} />}
                        </div>
                        <div className="lector-person-details">
                          <strong>
                            {lector.first_name} {lector.last_name}
                          </strong>
                          <span>Lector</span>
                        </div>
                      </div>
                    </td>

                    <td>
                      <div className="lector-phone">
                        <span className="lector-phone-icon">
                          <Phone size={15} />
                        </span>
                        {lector.phone || "Not provided"}
                      </div>
                    </td>

                    <td>
                      <span
                        className={`lector-status ${
                          lector.is_active
                            ? "lector-status-active"
                            : "lector-status-inactive"
                        }`}
                      >
                        <span />
                        {lector.is_active ? "Active" : "Inactive"}
                      </span>
                    </td>

                    <td>
                      <div className="lector-row-actions">
                        <button
                          className="lector-action-button"
                          onClick={() => startEdit(lector)}
                          title="Edit lector"
                          aria-label={`Edit ${lector.first_name} ${lector.last_name}`}
                        >
                          <Pencil size={16} />
                          <span>Edit</span>
                        </button>

                        {lector.is_active && (
                          <button
                            className="lector-action-button lector-action-danger"
                            onClick={() => deactivateLector(lector)}
                            title="Deactivate lector"
                            aria-label={`Deactivate ${lector.first_name} ${lector.last_name}`}
                          >
                            <UserRoundX size={16} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && filteredLectors.length > 0 && (
          <div className="lector-panel-footer">
            Showing <strong>{filteredLectors.length}</strong> of{" "}
            <strong>{lectors.length}</strong> lectors
          </div>
        )}
      </section>

      {/* Monthly availability submissions */}
      <section className="lector-panel lector-sub-panel">
        <div className="lector-panel-header">
          <div>
            <div className="lector-panel-title-row">
              <h2>Monthly availability submissions</h2>
              <span className="lector-count-badge">{submissions.length}</span>
            </div>
            <p>Choose a month and search for a lector to see what they submitted.</p>
          </div>

          <label className="lector-sub-select">
            <CalendarDays size={17} />
            <select
              value={selectedMonthlyForm}
              onChange={(event) => changeMonthlyForm(event.target.value)}
              disabled={!monthlyForms.length || submissionsLoading}
              aria-label="Select month"
            >
              {!monthlyForms.length && <option value="">No monthly forms</option>}
              {monthlyForms.map((monthlyForm) => (
                <option key={monthlyForm.id} value={monthlyForm.id}>
                  {monthlyForm.title || `${monthlyForm.month}/${monthlyForm.year}`}
                </option>
              ))}
            </select>
            <ChevronDown size={15} />
          </label>
        </div>

        <div className="lector-toolbar">
          <div className="lector-search">
            <Search size={18} />
            <input
              type="search"
              placeholder="Search submissions by lector name..."
              value={submissionSearch}
              onChange={(event) => setSubmissionSearch(event.target.value)}
              aria-label="Search submissions by lector name"
            />
            {submissionSearch && (
              <button
                type="button"
                onClick={() => setSubmissionSearch("")}
                aria-label="Clear submission search"
              >
                <X size={16} />
              </button>
            )}
          </div>

          <span className="lector-results-label">
            Showing {filteredSubmissions.length} of {submissions.length}
          </span>
        </div>

        <div className="lector-sub-body">
          {submissionsError && (
            <div className="lector-alert lector-alert-error" role="alert">
              <span>{submissionsError}</span>
              <button onClick={() => setSubmissionsError("")} aria-label="Dismiss error">
                <X size={17} />
              </button>
            </div>
          )}

          {submissionsLoading ? (
            <div className="lector-empty-state lector-sub-empty">
              <div className="lector-empty-icon">
                <RefreshCw size={25} className="lector-spinning" />
              </div>
              <h3>Loading submissions</h3>
              <p>Fetching this month's availability.</p>
            </div>
          ) : filteredSubmissions.length === 0 ? (
            <div className="lector-empty-state lector-sub-empty">
              <div className="lector-empty-icon">
                <FileText size={27} />
              </div>
              <h3>
                {submissionSearch
                  ? "No matching submissions"
                  : monthlyForms.length
                    ? "No submissions yet"
                    : "No monthly forms yet"}
              </h3>
              <p>
                {submissionSearch
                  ? "Try another lector name."
                  : monthlyForms.length
                    ? "No lector has submitted availability for this month."
                    : "Create a monthly form to start collecting availability."}
              </p>
            </div>
          ) : (
            <div className="lector-sub-list">
              {filteredSubmissions.map((submission) => (
                <details
                  key={submission.submission_id}
                  className="lector-sub-card"
                >
                  <summary className="lector-sub-summary">
                    <div className="lector-sub-avatar">
                      <UserRound size={20} />
                    </div>
                    <div className="lector-sub-who">
                      <strong>{getSubmissionName(submission)}</strong>
                      <span>Lector ID: {submission.lector_id}</span>
                    </div>
                    <span className="lector-sub-view">View submission</span>
                    <ChevronDown size={18} className="lector-sub-chevron" />
                  </summary>
                  <SubmissionDetails submission={submission} />
                </details>
              ))}
            </div>
          )}
        </div>
      </section>

      {showForm && (
        <div
          className="lector-modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeForm();
          }}
        >
          <section
            className="lector-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="lector-modal-title"
          >
            <div className="lector-modal-header">
              <div className="lector-modal-heading">
                <div className="lector-modal-icon">
                  {editingId ? <Pencil size={21} /> : <UserPlusIcon />}
                </div>
                <div>
                  <h2 id="lector-modal-title">
                    {editingId ? "Edit lector" : "Add a new lector"}
                  </h2>
                  <p>
                    {editingId
                      ? "Update this lector's contact information."
                      : "Enter the details of your new lector."}
                  </p>
                </div>
              </div>

              <button
                className="lector-modal-close"
                onClick={closeForm}
                type="button"
                aria-label="Close form"
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={saveLector}>
              <div className="lector-modal-body">
                <div className="lector-form-section-label">
                  PERSONAL INFORMATION
                </div>

                <div className="lector-form-grid">
                  <div className="lector-field">
                    <label htmlFor="lector-first-name">First name</label>
                    <input
                      id="lector-first-name"
                      name="first_name"
                      value={form.first_name}
                      onChange={updateField}
                      placeholder="e.g. John"
                      autoFocus
                      required
                    />
                  </div>

                  <div className="lector-field">
                    <label htmlFor="lector-last-name">Last name</label>
                    <input
                      id="lector-last-name"
                      name="last_name"
                      value={form.last_name}
                      onChange={updateField}
                      placeholder="e.g. D'Souza"
                      required
                    />
                  </div>
                </div>

                <div className="lector-field lector-phone-field">
                  <label htmlFor="lector-phone">Mobile number</label>
                  <div className="lector-input-with-icon">
                    <Smartphone size={18} />
                    <input
                      id="lector-phone"
                      name="phone"
                      type="tel"
                      value={form.phone}
                      onChange={updateField}
                      placeholder="Enter mobile number"
                    />
                  </div>
                  <span className="lector-field-hint">
                    Include the country code if needed.
                  </span>
                </div>
              </div>

              <div className="lector-modal-footer">
                <button
                  type="button"
                  className="lector-secondary-button"
                  onClick={closeForm}
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="lector-primary-button"
                  disabled={saving}
                >
                  {saving ? (
                    <>
                      <RefreshCw size={17} className="lector-spinning" />
                      Saving...
                    </>
                  ) : (
                    <>
                      {editingId ? <Pencil size={17} /> : <Plus size={18} />}
                      {editingId ? "Save Changes" : "Add Lector"}
                    </>
                  )}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}

function UserPlusIcon() {
  return <Plus size={22} />;
}