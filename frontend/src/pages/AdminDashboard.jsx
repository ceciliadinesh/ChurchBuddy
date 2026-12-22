import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  UsersRound,
  CalendarDays,
  ClipboardCheck,
  CircleAlert,
  ArrowRight,
  RefreshCw,
  ChevronDown,
  CalendarCheck,
  MessageCircle,
  Sparkles,
  ChartColumn,
  ListChecks,
} from "lucide-react";

import "./AdminDashboard.css";

const API_URL = "";

const MONTHS = [
  "January", "February", "March", "April",
  "May", "June", "July", "August",
  "September", "October", "November", "December",
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function getList(data) {
  return Array.isArray(data) ? data : data?.items || [];
}

function normalizeDate(value) {
  return value ? String(value).slice(0, 10) : "";
}

function formatFrozenDate(value) {
  const date = normalizeDate(value);
  if (!date) return "Date unavailable";
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function isAssignmentFrozen(assignment, frozenDates) {
  const date = normalizeDate(assignment.assignment_date);
  const time = String(assignment.mass_time || "").trim().toUpperCase();

  return frozenDates.some((frozen) => {
    if (normalizeDate(frozen.frozen_date) !== date) return false;
    const frozenTime = String(frozen.frozen_time || "").trim().toUpperCase();
    return frozenTime === "ALL DAY" || frozenTime === time;
  });
}

/**
 * Handles common API formats:
 * month: 1, "1", "January", "jan"
 * title: "January 2027"
 */
function getFormDate(form) {
  if (!form) return null;

  const titleMatch = String(form.title || "").match(
    /([A-Za-z]+)\s+(\d{4})/
  );

  const rawMonth = form.month ?? form.month_number ?? form.month_name;
  let monthIndex = -1;

  if (typeof rawMonth === "number" || /^\d+$/.test(String(rawMonth ?? ""))) {
    const numericMonth = Number(rawMonth);
    if (numericMonth >= 1 && numericMonth <= 12) {
      monthIndex = numericMonth - 1;
    }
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

  if (!year || monthIndex < 0 || monthIndex > 11) {
    return null;
  }

  return {
    year,
    monthIndex,
    value: year * 12 + monthIndex,
  };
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

async function apiGet(path) {
  const token = sessionStorage.getItem("admin_token");

  const response = await fetch(`${API_URL}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const detail =
      typeof data.detail === "string"
        ? data.detail
        : data.detail?.message;

    throw new Error(detail || `Could not load ${path}.`);
  }

  return data;
}

/* ---------- Small components ---------- */

function StatCard({ label, value, note, icon: Icon, color }) {
  return (
    <article className="dashboard-stat-card">
      <div className="dashboard-stat-top">
        <div className={`dashboard-stat-icon ${color}`}>
          <Icon size={21} strokeWidth={1.9} />
        </div>
        <span className="dashboard-stat-note">{note}</span>
      </div>
      <div className="dashboard-stat-value">{value}</div>
      <div className="dashboard-stat-label">{label}</div>
    </article>
  );
}

function MiniCalendar({ form }) {
  const today = new Date();
  const selectedDate = getFormDate(form);

  const year = selectedDate?.year ?? today.getFullYear();
  const month = selectedDate?.monthIndex ?? today.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const cells = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];

  while (cells.length % 7 !== 0) cells.push(null);

  return (
    <section className="dashboard-mini-calendar" aria-label="Monthly calendar">
      <div className="mini-calendar-header">
        <div>
          <span className="mini-calendar-eyebrow">MONTH AT A GLANCE</span>
          <h2>{MONTHS[month]} {year}</h2>
          <p>Calendar overview</p>
        </div>
        <div className="mini-calendar-icon">
          <CalendarDays size={21} />
        </div>
      </div>

      <div className="mini-calendar-grid">
        {["S", "M", "T", "W", "T", "F", "S"].map((day, index) => (
          <span className="mini-calendar-weekday" key={`${day}-${index}`}>
            {day}
          </span>
        ))}

        {cells.map((date, index) => {
          const isToday =
            date !== null &&
            year === today.getFullYear() &&
            month === today.getMonth() &&
            date === today.getDate();

          return (
            <span
              key={`date-${index}`}
              className={[
                "mini-calendar-date",
                date === null ? "empty-date" : "",
                isToday ? "today-date" : "",
              ].filter(Boolean).join(" ")}
              aria-current={isToday ? "date" : undefined}
            >
              {date ?? ""}
            </span>
          );
        })}
      </div>

      <div className="mini-calendar-footer">
        <span className="mini-calendar-today-dot" />
        <span>Today</span>
      </div>
    </section>
  );
}

function EmptyState({ icon: Icon, children }) {
  return (
    <div className="dashboard-empty-state">
      <Icon size={28} />
      <p>{children}</p>
    </div>
  );
}

/* ---------- Chart components (pure SVG / CSS, no extra library) ---------- */

function RingChart({ value, total, centerLabel, color = "#805a68", track = "#eee5e8" }) {
  const size = 150;
  const stroke = 16;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const ratio = total > 0 ? Math.min(value / total, 1) : 0;

  return (
    <div className="chart-ring">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={`${Math.round(ratio * 100)} percent ${centerLabel}`}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={track}
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${circumference * ratio} ${circumference}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="chart-ring-arc"
        />
      </svg>
      <div className="chart-ring-center">
        <strong>{Math.round(ratio * 100)}%</strong>
        <span>{centerLabel}</span>
      </div>
    </div>
  );
}

function ColumnChart({ data }) {
  const max = Math.max(...data.map((item) => item.value), 1);

  return (
    <div className="chart-columns" role="img" aria-label="Availability by day of week">
      {data.map((item) => (
        <div className="chart-column" key={item.label}>
          <span className="chart-column-value">{item.value}</span>
          <div className="chart-column-track">
            <div
              className="chart-column-fill"
              style={{ height: `${(item.value / max) * 100}%` }}
            />
          </div>
          <span className="chart-column-label">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

function BarList({ items }) {
  const max = Math.max(...items.map((item) => item.value), 1);

  return (
    <div className="chart-bar-list">
      {items.map((item) => (
        <div className="chart-bar-row" key={item.label}>
          <div className="chart-bar-meta">
            <span title={item.label}>{item.label}</span>
            <strong>{item.value}</strong>
          </div>
          <div className="chart-bar-track">
            <div
              className="chart-bar-fill"
              style={{ width: `${(item.value / max) * 100}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function ChartCard({ title, description, icon: Icon, className = "", children }) {
  return (
    <section className={`dashboard-panel dashboard-chart-card ${className}`}>
      <div className="dashboard-chart-heading">
        <div className="dashboard-chart-icon">
          <Icon size={17} />
        </div>
        <div>
          <h3>{title}</h3>
          <p>{description}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

/* ---------- Page ---------- */

export default function AdminDashboard() {
  const [lectors, setLectors] = useState([]);
  const [forms, setForms] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [submissions, setSubmissions] = useState([]);
  const [frozenDates, setFrozenDates] = useState([]);

  const [selectedForm, setSelectedForm] = useState("");

  const [loading, setLoading] = useState(true);
  const [monthLoading, setMonthLoading] = useState(false);
  const [error, setError] = useState("");

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const [lectorData, formData] = await Promise.all([
        apiGet("/lectors/"),
        apiGet("/monthly-forms/"),
      ]);

      const lectorList = getList(lectorData);
      const formList = sortMonthlyForms(getList(formData));

      setLectors(lectorList);
      setForms(formList);

      if (!formList.length) {
        setSelectedForm("");
        setAssignments([]);
        setSubmissions([]);
        setFrozenDates([]);
        return;
      }

      const selectedStillExists = formList.some(
        (form) => String(form.id) === String(selectedForm)
      );

      const defaultForm = getDefaultForm(formList);
      const formId = selectedStillExists
        ? String(selectedForm)
        : String(defaultForm.id);

      setSelectedForm(formId);

      const [assignmentData, submissionData, frozenData] = await Promise.all([
        apiGet(`/assignments/${formId}`),
        apiGet(`/availability/monthly-form/${formId}`),
        apiGet(`/frozen-dates/${formId}`),
      ]);

      setAssignments(getList(assignmentData));
      setSubmissions(getList(submissionData));
      setFrozenDates(getList(frozenData));
    } catch (err) {
      setError(err.message || "Could not load the dashboard.");
    } finally {
      setLoading(false);
    }
  }, [selectedForm]);

  useEffect(() => {
    loadDashboard();
  }, []); // Load once on page entry.

  async function changeForm(formId) {
    setSelectedForm(formId);
    setError("");

    if (!formId) {
      setAssignments([]);
      setSubmissions([]);
      setFrozenDates([]);
      return;
    }

    setMonthLoading(true);

    try {
      const [assignmentData, submissionData, frozenData] = await Promise.all([
        apiGet(`/assignments/${formId}`),
        apiGet(`/availability/monthly-form/${formId}`),
        apiGet(`/frozen-dates/${formId}`),
      ]);

      setAssignments(getList(assignmentData));
      setSubmissions(getList(submissionData));
      setFrozenDates(getList(frozenData));
    } catch (err) {
      setError(err.message || "Could not load this month's information.");
    } finally {
      setMonthLoading(false);
    }
  }

  const activeLectors = useMemo(
    () => new Set(
      submissions
        .map((submission) => Number(submission.lector_id))
        .filter((id) => Number.isFinite(id) && id > 0)
    ).size,
    [submissions]
  );

  const eligibleAssignments = useMemo(
    () => assignments.filter((item) => !isAssignmentFrozen(item, frozenDates)),
    [assignments, frozenDates]
  );

  const assignedPositions = useMemo(
    () => eligibleAssignments.filter((item) => item.lector_id !== null && item.lector_id !== undefined).length,
    [eligibleAssignments]
  );

  const unfilledPositions = useMemo(
    () => eligibleAssignments.filter((item) => item.lector_id === null || item.lector_id === undefined).length,
    [eligibleAssignments]
  );

  const progress = eligibleAssignments.length
    ? (assignedPositions / eligibleAssignments.length) * 100
    : 0;

  const frozenDateGroups = useMemo(() => {
    const grouped = new Map();

    frozenDates.forEach((item) => {
      const date = normalizeDate(item.frozen_date);
      if (!date) return;

      if (!grouped.has(date)) {
        grouped.set(date, { date, times: new Set(), missingNote: false });
      }

      const group = grouped.get(date);
      const time = String(item.frozen_time || "").trim();
      if (time) group.times.add(time);

      if (!String(item.reason || "").trim()) {
        group.missingNote = true;
      }
    });

    return [...grouped.values()]
      .map((group) => ({ ...group, times: [...group.times] }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [frozenDates]);

  const frozenDatesMissingNotes = frozenDateGroups.filter(
    (group) => group.missingNote
  );

  const frozenWeekdayData = useMemo(() => {
    const labels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const counts = Array(7).fill(0);

    frozenDateGroups.forEach((group) => {
      const day = new Date(`${group.date}T00:00:00Z`).getUTCDay();
      counts[day] += 1;
    });

    return labels.map((label, index) => ({
      label,
      value: counts[index],
    }));
  }, [frozenDateGroups]);

  // Chart data: how many submissions list each weekday as available
  const dayData = useMemo(() => {
    const counts = Array(7).fill(0);

    submissions.forEach((submission) => {
      (submission.available_days || []).forEach((day) => {
        const index = WEEKDAYS.findIndex(
          (name) => name.toLowerCase() === String(day).trim().slice(0, 3).toLowerCase()
        );
        if (index >= 0) counts[index] += 1;
      });
    });

    return WEEKDAYS.map((label, index) => ({ label, value: counts[index] }));
  }, [submissions]);

  // Chart data: most chosen responsibilities
  const responsibilityData = useMemo(() => {
    const counts = new Map();

    submissions.forEach((submission) => {
      (submission.responsibilities || []).forEach((item) => {
        const key = String(item).trim();
        if (key) counts.set(key, (counts.get(key) || 0) + 1);
      });
    });

    return [...counts.entries()]
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 5);
  }, [submissions]);

  const hasDayData = dayData.some((item) => item.value > 0);

  const selectedFormObject = forms.find(
    (form) => String(form.id) === String(selectedForm)
  );

  const stats = [
    {
      label: "Active Lectors",
      value: activeLectors,
      icon: UsersRound,
      color: "rose",
      note: "Submitted availability for this month",
    },
    {
      label: "Monthly Forms",
      value: forms.length,
      icon: CalendarDays,
      color: "sage",
      note: "Created monthly forms",
    },
    {
      label: "Assigned Positions",
      value: assignedPositions,
      icon: ClipboardCheck,
      color: "lavender",
      note: "For the selected month",
    },
    {
      label: "Unfilled Positions",
      value: unfilledPositions,
      icon: CircleAlert,
      color: "peach",
      note: "Still need a lector",
    },
  ];

  return (
    <main className="admin-dashboard">
      <header className="dashboard-header">
        <div className="dashboard-heading-content">
          <p className="dashboard-eyebrow">YOUR CHURCH AT A GLANCE</p>
          <h1 className="dashboard-title">Admin Dashboard</h1>
          <p className="dashboard-description">
            An overview of your lector community and monthly service schedule.
          </p>
        </div>

        <button
          type="button"
          className="dashboard-refresh-button"
          onClick={loadDashboard}
          disabled={loading}
        >
          <RefreshCw
            size={16}
            className={loading ? "refresh-spinning" : ""}
          />
          <span>Refresh</span>
        </button>
      </header>

      {error && (
        <div className="dashboard-error" role="alert">
          <CircleAlert size={18} />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="dashboard-loading">
          <RefreshCw size={23} className="refresh-spinning" />
          <p>Loading your dashboard...</p>
        </div>
      ) : (
        <>
          <section className="dashboard-stats-grid" aria-label="Dashboard statistics">
            {stats.map((stat) => (
              <StatCard key={stat.label} {...stat} />
            ))}
          </section>

          <div className="dashboard-overview-grid">
            <MiniCalendar form={selectedFormObject} />

            <section className="dashboard-panel dashboard-assignments-panel">
              <div className="dashboard-panel-header">
                <div>
                  <div className="dashboard-section-title">
                    <CalendarCheck size={19} />
                    <h2>Monthly Assignments</h2>
                  </div>
                  <p className="dashboard-section-description">
                    Monitor assignment progress for each monthly form.
                  </p>
                </div>

                <label className="dashboard-select-wrapper">
                  <CalendarDays size={17} />
                  <select
                    value={selectedForm}
                    onChange={(event) => changeForm(event.target.value)}
                    className="dashboard-form-select"
                    disabled={!forms.length || monthLoading}
                    aria-label="Select monthly form"
                  >
                    {forms.map((form) => (
                      <option key={form.id} value={form.id}>
                        {form.title || `${form.month}/${form.year}`}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={15} />
                </label>
              </div>

              {!forms.length ? (
                <EmptyState icon={CalendarDays}>
                  No monthly forms have been created yet.
                </EmptyState>
              ) : assignments.length === 0 ? (
                <EmptyState icon={ClipboardCheck}>
                  No assignment positions found for this monthly form yet.
                </EmptyState>
              ) : eligibleAssignments.length === 0 ? (
                <EmptyState icon={CalendarCheck}>
                  All assignment positions are on frozen dates for this month.
                </EmptyState>
              ) : (
                <div className="dashboard-progress-content">
                  <div className="dashboard-progress-summary">
                    <div>
                      <span className="dashboard-progress-caption">
                        Assignment completion
                      </span>
                      <div className="dashboard-progress-percentage">
                        {Math.round(progress)}%
                        <span> completed</span>
                      </div>
                    </div>

                    <div className="dashboard-progress-count">
                      <strong>
                        {assignedPositions}
                        <span> / {eligibleAssignments.length}</span>
                      </strong>
                      <small>Filled positions</small>
                    </div>
                  </div>

                  <div
                    className="dashboard-progress-track"
                    role="progressbar"
                    aria-label="Assignment completion"
                    aria-valuenow={Math.round(progress)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="dashboard-progress-fill"
                      style={{ width: `${progress}%` }}
                    />
                  </div>

                  <div className="dashboard-progress-footer">
                    <span>
                      <span className="progress-dot filled-dot" />
                      {assignedPositions} Assigned
                    </span>
                    <span>
                      <span className="progress-dot empty-dot" />
                      {unfilledPositions} Unfilled
                    </span>
                    <span>{eligibleAssignments.length} Eligible positions</span>
                  </div>
                </div>
              )}
            </section>
          </div>

          <div className="dashboard-charts-grid dashboard-frozen-overview">
            <ChartCard
              title="Frozen dates by weekday"
              description={`${frozenDateGroups.length} unique frozen dates this month`}
              icon={CalendarCheck}
            >
              {frozenDateGroups.length ? (
                <ColumnChart data={frozenWeekdayData} />
              ) : (
                <p className="chart-empty">No frozen dates recorded for this month.</p>
              )}
            </ChartCard>

            <ChartCard
              title="Frozen date details"
              description="Dates and frozen Mass times"
              icon={CalendarCheck}
            >
              <div className="dashboard-frozen-summary">
                <strong>{frozenDateGroups.length}</strong>
                <span>Total unique dates</span>
              </div>
              {frozenDateGroups.length ? (
                <ul className="dashboard-frozen-list">
                  {frozenDateGroups.map((group) => (
                    <li key={group.date}>
                      <strong>{formatFrozenDate(group.date)}</strong>
                      <p>{group.times.length ? group.times.join(" · ") : "Time not specified"}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="dashboard-frozen-empty">No frozen dates recorded.</p>
              )}
              {frozenDatesMissingNotes.length > 0 && (
                <div className="dashboard-frozen-warning" role="alert">
                  <strong>Notes needed</strong>
                  <span>{frozenDatesMissingNotes.map((group) => formatFrozenDate(group.date)).join(" · ")}</span>
                </div>
              )}
            </ChartCard>
          </div>

          {/* Charts */}
          <div className={`dashboard-charts-grid ${monthLoading ? "is-refreshing" : ""}`}>
            <ChartCard
              title="Position status"
              description={selectedFormObject?.title || "Selected month"}
              icon={ClipboardCheck}
              className="chart-card-ring"
            >
              {eligibleAssignments.length === 0 ? (
                <p className="chart-empty">
                  {assignments.length ? "All positions are frozen for this month." : "No positions to chart yet."}
                </p>
              ) : (
                <div className="chart-ring-layout">
                  <RingChart
                    value={assignedPositions}
                    total={eligibleAssignments.length}
                    centerLabel="filled"
                    color="#829b88"
                  />
                  <ul className="chart-legend">
                    <li>
                      <span className="progress-dot filled-dot" />
                      Assigned <strong>{assignedPositions}</strong>
                    </li>
                    <li>
                      <span className="progress-dot empty-dot" />
                      Unfilled <strong>{unfilledPositions}</strong>
                    </li>
                  </ul>
                </div>
              )}
            </ChartCard>

            <ChartCard
              title="Availability by day"
              description="Lectors available on each weekday"
              icon={ChartColumn}
            >
              {hasDayData ? (
                <ColumnChart data={dayData} />
              ) : (
                <p className="chart-empty">No availability submitted for this month.</p>
              )}
            </ChartCard>

            <ChartCard
              title="Submission response"
              description="Monthly submissions compared with the full lector list"
              icon={UsersRound}
              className="chart-card-ring"
            >
              {lectors.length === 0 ? (
                <p className="chart-empty">No lectors have been added yet.</p>
              ) : (
                <div className="chart-ring-layout">
                  <RingChart
                    value={activeLectors}
                    total={lectors.length}
                    centerLabel="replied"
                    color="#8d80a9"
                  />
                  <ul className="chart-legend">
                    <li>
                      <span className="progress-dot lavender-dot" />
                      Submitted <strong>{activeLectors}</strong>
                    </li>
                    <li>
                      <span className="progress-dot empty-dot" />
                      Total lectors <strong>{lectors.length}</strong>
                    </li>
                  </ul>
                </div>
              )}
            </ChartCard>

            <ChartCard
              title="Top responsibilities"
              description="Most chosen duties this month"
              icon={ListChecks}
            >
              {responsibilityData.length ? (
                <BarList items={responsibilityData} />
              ) : (
                <p className="chart-empty">No responsibilities selected yet.</p>
              )}
            </ChartCard>
          </div>

          <section className="dashboard-quick-actions-section">
            <div className="dashboard-quick-heading">
              <div>
                <p className="dashboard-eyebrow">WORKSPACE</p>
                <h2>Quick Actions</h2>
                <p>Jump straight to the tools you use most.</p>
              </div>
              <Sparkles size={23} />
            </div>

            <div className="dashboard-quick-actions-grid">
              <Link to="/admin/lectors" className="dashboard-action-card">
                <div className="dashboard-action-icon action-rose">
                  <UsersRound size={22} />
                </div>
                <div className="dashboard-action-content">
                  <h3>Manage Lectors</h3>
                  <p>Add, edit lectors and view monthly availability submissions.</p>
                </div>
                <ArrowRight size={19} className="dashboard-action-arrow" />
              </Link>

              <Link to="/admin/scheduling" className="dashboard-action-card">
                <div className="dashboard-action-icon action-sage">
                  <CalendarDays size={22} />
                </div>
                <div className="dashboard-action-content">
                  <h3>Manage Schedule</h3>
                  <p>Close forms, freeze dates and assign duties.</p>
                </div>
                <ArrowRight size={19} className="dashboard-action-arrow" />
              </Link>

              {/* Confirm this path matches the AI Chat route in your router. */}
              <Link to="/admin/ai-chat" className="dashboard-action-card">
                <div className="dashboard-action-icon action-lavender">
                  <MessageCircle size={22} />
                </div>
                <div className="dashboard-action-content">
                  <h3>AI Church Assistant</h3>
                  <p>Open ChurchBuddy AI Chat for help with administration.</p>
                </div>
                <ArrowRight size={19} className="dashboard-action-arrow" />
              </Link>
            </div>
          </section>

          <footer className="dashboard-footer">
            <Sparkles size={13} />
            <span>Made with care for your church community</span>
          </footer>
        </>
      )}
    </main>
  );
}