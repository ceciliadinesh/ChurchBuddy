import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
    CalendarDays,
    WandSparkles,
    RefreshCw,
    Lock,
    LockOpen,
    Plus,
    X,
    Download,
    FileText,
    Pencil,
    Trash2,
    UsersRound,
    CheckCircle2,
    CircleAlert,
    Copy,
} from "lucide-react";
import "./MonthlyScheduling.css";

import {
    ROSTER_SLOTS,
    WEEKDAYS,
    SUNDAY_SPECIAL_TIMES,
    getList,
    getLectorName,
    getAssignmentName,
    getMassTime,
    formatMassTime,
    getReadingLabel,
    getDateOnly,
    getFrozenTime,
    getFrozenForDate,
    isSlotFrozen,
    getSundaySlotDate,
    getSundaySlotTime,
    isSundaySlot,
    copyText,
    buildCalendarWeeks,
} from "./schedulingHelpers";
import { downloadRosterFile } from "./rosterDocument";

const API_URL = "";

export default function MonthlyScheduling() {
    const [forms, setForms] = useState([]);
    const [lectors, setLectors] = useState([]);
    const [selectedId, setSelectedId] = useState("");
    const [assignments, setAssignments] = useState([]);

    // Sunday special Mass notes
    const [sundaySlots, setSundaySlots] = useState([]);
    const [selectedSundaySlot, setSelectedSundaySlot] = useState(null);
    const [sundayNoteDraft, setSundayNoteDraft] = useState("");
    const [editingSundayNote, setEditingSundayNote] = useState(false);

    const [selectedDay, setSelectedDay] = useState(null);
    const [editingAssignmentId, setEditingAssignmentId] = useState(null);
    const [manualLectorId, setManualLectorId] = useState("");
    const [overrideAvailability, setOverrideAvailability] = useState(false);
    const [assignmentMode, setAssignmentMode] = useState("lector");
    const [specialText, setSpecialText] = useState("");

    // Frozen dates (add form)
    const [frozenDates, setFrozenDates] = useState([]);
    const [dateInput, setDateInput] = useState("");
    const [freezeDone, setFreezeDone] = useState(false);
    const [freezeTimeInput, setFreezeTimeInput] = useState("7:00 AM");
    const [freezeNoteInput, setFreezeNoteInput] = useState("");

    // Frozen date note editor (day popup)
    const [editingFrozenId, setEditingFrozenId] = useState(null);
    const [frozenNoteDraft, setFrozenNoteDraft] = useState("");
    const [frozenTimeDraft, setFrozenTimeDraft] = useState("7:00 AM");

    const [loading, setLoading] = useState(true);
    const [working, setWorking] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");

    const [newMonth, setNewMonth] = useState(
        String(new Date().getMonth() + 1)
    );
    const [newYear, setNewYear] = useState(
        String(Math.max(2026, new Date().getFullYear()))
    );
    const [creatingMonth, setCreatingMonth] = useState(false);

    // ---------------- API ----------------

    function headers() {
        return {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionStorage.getItem("admin_token")}`,
        };
    }

    async function request(path, options = {}) {
        const response = await fetch(`${API_URL}${path}`, {
            ...options,
            headers: { ...headers(), ...options.headers },
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            let detail = "";

            if (typeof data.detail === "string") {
                detail = data.detail;
            } else if (data.detail?.message) {
                detail = data.detail.message;

                if (Array.isArray(data.detail.warnings)) {
                    detail += ` ${data.detail.warnings.join(" ")}`;
                }
            } else if (Array.isArray(data.detail)) {
                detail = data.detail
                    .map((d) => d.msg || JSON.stringify(d))
                    .join(" ");
            }

            const requestError = new Error(
                detail || `Request failed (${response.status}).`
            );

            requestError.detail = data.detail;
            throw requestError;
        }

        return data;
    }

    // ---------------- LOAD ----------------

    async function loadAssignments(id) {
        if (!id) {
            setAssignments([]);
            return;
        }

        setAssignments(getList(await request(`/assignments/${id}`)));
    }

    async function loadFrozenDates(id) {
        if (!id) {
            setFrozenDates([]);
            return;
        }

        setFrozenDates(getList(await request(`/frozen-dates/${id}`)));
    }

    async function loadSundaySlots(id) {
        if (!id) {
            setSundaySlots([]);
            return;
        }

        setSundaySlots(getList(await request(`/sunday-slots/${id}`)));
    }

    // ---------------- SUNDAY NOTE EDITING ----------------

    function startEditingSundayNote(slot) {
        setSelectedSundaySlot(slot);
        setSundayNoteDraft(slot.note || "");
        setEditingSundayNote(true);
        setError("");
        setMessage("");
    }

    function cancelEditingSundayNote() {
        setSelectedSundaySlot(null);
        setSundayNoteDraft("");
        setEditingSundayNote(false);
    }

    async function saveSundayNote() {
        if (!selectedSundaySlot || !selectedId) return;

        const slotDate = getSundaySlotDate(selectedSundaySlot);
        const massSlotId = selectedSundaySlot.mass_slot_id;

        if (!slotDate || !massSlotId) {
            setError(
                "The Sunday Mass slot is missing its date or Mass slot ID. Check the Sunday slots API response."
            );
            return;
        }

        setWorking(true);
        setError("");
        setMessage("");

        try {
            await request(`/sunday-slots/${selectedId}`, {
                method: "PUT",
                body: JSON.stringify({
                    slot_date: slotDate,
                    mass_slot_id: massSlotId,
                    note: sundayNoteDraft.trim() || null,
                }),
            });

            await loadSundaySlots(selectedId);

            setEditingSundayNote(false);
            setSelectedSundaySlot(null);
            setSundayNoteDraft("");
            setMessage(
                `${getSundaySlotTime(selectedSundaySlot)} note saved successfully.`
            );
        } catch (err) {
            setError(err.message || "Could not save Sunday Mass note.");
        } finally {
            setWorking(false);
        }
    }

    // ---------------- FROZEN DATE NOTE EDITING ----------------

    function startEditingFrozenNote(item) {
        setEditingFrozenId(item.id);
        setFrozenNoteDraft(item.reason || "");
        setFrozenTimeDraft(getFrozenTime(item));
        setError("");
        setMessage("");
    }

    function cancelEditingFrozenNote() {
        setEditingFrozenId(null);
        setFrozenNoteDraft("");
        setFrozenTimeDraft("7:00 AM");
    }

    async function saveFrozenNote() {
        const frozenDate = frozenDates.find(
            (item) => item.id === editingFrozenId
        );

        if (!frozenDate) {
            setError("Could not find this frozen date.");
            return;
        }

        if (frozenNoteDraft.length > 100) {
            setError("Frozen date note cannot exceed 100 characters.");
            return;
        }

        // Changing the time must not collide with another frozen time
        // on the same date.
        const clash = frozenDates.some(
            (item) =>
                item.id !== frozenDate.id &&
                getDateOnly(item.frozen_date) ===
                getDateOnly(frozenDate.frozen_date) &&
                getFrozenTime(item) === formatMassTime(frozenTimeDraft)
        );

        if (clash) {
            setError("That date and time has already been frozen.");
            return;
        }

        setWorking(true);
        setError("");
        setMessage("");

        try {
            const result = await request(`/frozen-dates/${frozenDate.id}`, {
                method: "PATCH",
                body: JSON.stringify({
                    reason: frozenNoteDraft.trim() || null,
                    frozen_time: frozenTimeDraft,
                }),
            });

            setFrozenDates((prev) =>
                prev.map((item) =>
                    item.id === frozenDate.id
                        ? {
                            ...item,
                            reason:
                                result.reason ??
                                (frozenNoteDraft.trim() || null),
                            frozen_time:
                                result.frozen_time ?? frozenTimeDraft,
                        }
                        : item
                )
            );

            cancelEditingFrozenNote();
            setMessage("Frozen date note saved successfully.");
        } catch (err) {
            setError(err.message || "Could not save frozen date note.");
        } finally {
            setWorking(false);
        }
    }

    // ---------------- LOAD FORMS ----------------

    async function loadForms() {
        setLoading(true);
        setError("");
        setMessage("");

        try {
            const [formData, lectorData] = await Promise.all([
                request("/monthly-forms/"),
                request("/lectors/"),
            ]);

            const formList = getList(formData);

            setForms(formList);
            setLectors(getList(lectorData));

            if (formList.length === 0) {
                setSelectedId("");
                setAssignments([]);
                setFrozenDates([]);
                setSundaySlots([]);
                setSelectedDay(null);
                cancelEditingFrozenNote();
                cancelEditingSundayNote();
                return;
            }

            const existing = formList.find(
                (f) => String(f.id) === String(selectedId)
            );

            const nextId = existing
                ? String(existing.id)
                : String(formList[0].id);

            setSelectedId(nextId);

            await Promise.all([
                loadAssignments(nextId),
                loadFrozenDates(nextId),
                loadSundaySlots(nextId),
            ]);
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadForms();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Refresh frozen dates when returning to the schedule or browser tab.
    useEffect(() => {
        if (!selectedId) return undefined;

        const refreshFrozenDates = () => {
            if (document.visibilityState === "visible") {
                loadFrozenDates(selectedId).catch((err) =>
                    console.error("Could not refresh frozen dates:", err)
                );
            }
        };

        window.addEventListener("focus", refreshFrozenDates);
        document.addEventListener("visibilitychange", refreshFrozenDates);

        return () => {
            window.removeEventListener("focus", refreshFrozenDates);
            document.removeEventListener("visibilitychange", refreshFrozenDates);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedId]);

    // Remember "Done Freezing" per monthly form
    useEffect(() => {
        if (!selectedId) {
            setFreezeDone(false);
            return;
        }

        try {
            setFreezeDone(
                localStorage.getItem(`freeze_done_${selectedId}`) === "1"
            );
        } catch {
            setFreezeDone(false);
        }
    }, [selectedId]);

    function persistFreezeDone(value) {
        setFreezeDone(value);

        try {
            if (value) {
                localStorage.setItem(`freeze_done_${selectedId}`, "1");
            } else {
                localStorage.removeItem(`freeze_done_${selectedId}`);
            }
        } catch {
            // Ignore local storage errors.
        }
    }

    function cancelEditing() {
        setEditingAssignmentId(null);
        setManualLectorId("");
        setOverrideAvailability(false);
        setAssignmentMode("lector");
        setSpecialText("");
    }

    // Close the day popup and reset every editor inside it
    function closeDayPanel() {
        setSelectedDay(null);
        cancelEditing();
        cancelEditingFrozenNote();
        cancelEditingSundayNote();
    }

    // Open the day popup for a date with clean editors
    function openDayPanel(dateStr) {
        setSelectedDay(dateStr);
        cancelEditing();
        cancelEditingFrozenNote();
        cancelEditingSundayNote();
    }

    // Popup: close on Escape and stop the page scrolling behind it
    useEffect(() => {
        if (!selectedDay) return undefined;

        const onKeyDown = (e) => {
            if (e.key === "Escape") closeDayPanel();
        };

        document.addEventListener("keydown", onKeyDown);

        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";

        return () => {
            document.removeEventListener("keydown", onKeyDown);
            document.body.style.overflow = previousOverflow;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedDay]);

    async function selectForm(id) {
        setSelectedId(id);
        setMessage("");
        setError("");
        setDateInput("");
        setFreezeNoteInput("");
        closeDayPanel();

        try {
            await Promise.all([
                loadAssignments(id),
                loadFrozenDates(id),
                loadSundaySlots(id),
            ]);
        } catch (err) {
            setError(err.message);
        }
    }

    // ---------------- GOOGLE FORM ----------------

    async function createGoogleFormFor(id) {
        const result = await request(`/google-forms/${id}/create`, {
            method: "POST",
        });

        if (!result.form_url) {
            throw new Error(
                "Google Form was created, but no form URL was returned."
            );
        }

        setForms((prev) =>
            prev.map((f) =>
                String(f.id) === String(id)
                    ? {
                        ...f,
                        google_form_id: result.google_form_id,
                        google_form_url: result.form_url,
                        google_form_edit_url: result.edit_url,
                    }
                    : f
            )
        );

        return result;
    }

    async function retryCreateGoogleForm() {
        if (!selectedId) {
            setError("Please select a monthly form first.");
            return;
        }

        setWorking(true);
        setError("");
        setMessage("");

        try {
            await createGoogleFormFor(selectedId);
            setMessage("Google Form created. You can now copy the link.");
        } catch (err) {
            setError(err.message || "Could not create the Google Form.");
        } finally {
            setWorking(false);
        }
    }

    // ---------------- ADD MONTH ----------------

    async function createMonth() {
        const month = Number(newMonth);
        const year = Number(newYear);

        if (!Number.isInteger(month) || month < 1 || month > 12) {
            setError("Please select a valid month.");
            return;
        }

        if (!Number.isInteger(year) || year < 2026) {
            setError("Year must be 2026 or later.");
            return;
        }

        const title = new Date(year, month - 1, 1).toLocaleDateString(
            "en-US",
            { month: "long", year: "numeric" }
        );

        setCreatingMonth(true);
        setError("");
        setMessage("");

        try {
            const result = await request("/monthly-forms/", {
                method: "POST",
                body: JSON.stringify({
                    month,
                    year,
                    title,
                    is_open: true,
                }),
            });

            const nextId = String(result.id);

            setForms((prev) =>
                [...prev, result].sort(
                    (a, b) => b.year - a.year || b.month - a.month
                )
            );

            setSelectedId(nextId);
            setAssignments([]);
            setFrozenDates([]);
            setSundaySlots([]);
            setDateInput("");
            setFreezeNoteInput("");
            closeDayPanel();

            try {
                await createGoogleFormFor(nextId);

                setMessage(
                    `${title} created and its Google Form is ready. Use “Copy Form Link”.`
                );
            } catch (formErr) {
                setMessage(`${title} monthly form created.`);
                setError(
                    `Google Form could not be created: ${formErr.message} Use “Create Google Form” to retry.`
                );
            }

            await loadSundaySlots(nextId);
        } catch (err) {
            setError(err.message);
        } finally {
            setCreatingMonth(false);
        }
    }

    // ---------------- SELECTED FORM ----------------

    const selectedForm = forms.find(
        (f) => String(f.id) === String(selectedId)
    );

    const googleFormUrl = selectedForm?.google_form_url || "";

    async function copyGoogleFormLink() {
        if (!googleFormUrl) return;

        await copyText(googleFormUrl);

        setError("");
        setMessage(
            "Google Form link copied! You can now share it with lectors."
        );
    }

    const isClosed = Boolean(selectedForm) && !selectedForm.is_open;
    const showScheduling = Boolean(selectedForm) && isClosed;
    const scheduleUnlocked = showScheduling && freezeDone;

    const isFrozenAssignment = (item) => {
        const date = getDateOnly(
            item.assignment_date || item.slot_date || item.date ||
            item.mass_slot?.slot_date || item.mass_slot?.date
        );
        return Boolean(date && isSlotFrozen(
            frozenDates, date, formatMassTime(getMassTime(item))
        ));
    };

    const frozenPositions = assignments.filter(isFrozenAssignment).length;
    const filled = assignments.filter(
        item => !isFrozenAssignment(item) &&
            (item.lector_id != null || Boolean(item.special_text))
    ).length;
    const unfilled = assignments.filter(
        item => !isFrozenAssignment(item) &&
            item.lector_id == null && !item.special_text
    ).length;

    const totalPositions = assignments.length;
    const requiredPositions = Math.max(0, totalPositions - frozenPositions);
    const progress = requiredPositions > 0
        ? Math.round(filled / requiredPositions * 100)
        : 100;

    const calendarWeeks = useMemo(
        () =>
            buildCalendarWeeks(
                selectedForm?.month,
                selectedForm?.year,
                assignments,
                sundaySlots
            ),
        [selectedForm?.month, selectedForm?.year, assignments, sundaySlots]
    );

    const activeLectors = lectors.filter((lector) => lector.is_active);

    // Today's date (local) so the calendar can highlight it
    const todayStr = (() => {
        const d = new Date();
        const p = (n) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    })();

    const selectedDayCell = useMemo(() => {
        if (!selectedDay) return null;

        for (const week of calendarWeeks) {
            for (const cell of week) {
                if (cell && cell.dateStr === selectedDay) return cell;
            }
        }

        return null;
    }, [selectedDay, calendarWeeks]);

    const selectedDayItems = selectedDayCell?.items || [];

    // Do not display normal lector positions during frozen times.
    const visibleSelectedDayItems = useMemo(
        () => selectedDayItems.filter(item => {
            const itemTime = formatMassTime(getMassTime(item));
            return !isSlotFrozen(frozenDates, selectedDay, itemTime);
        }),
        [selectedDayItems, frozenDates, selectedDay]
    );
    const selectedDaySundaySlots = selectedDayCell?.sundaySlots || [];

    // A date can have several frozen times
    const selectedFrozenDates = useMemo(
        () => (selectedDay ? getFrozenForDate(frozenDates, selectedDay) : []),
        [selectedDay, frozenDates]
    );

    // ---------------- CLOSE / REOPEN ----------------

    async function toggleForm(action) {
        if (!selectedId) return;

        const text =
            action === "close"
                ? "Close this monthly form? Scheduling tools will open after this."
                : "Reopen this monthly form? Scheduling tools will be hidden until it is closed again.";

        if (!window.confirm(text)) return;

        setWorking(true);
        setError("");
        setMessage("");

        try {
            const result = await request(
                `/monthly-forms/${selectedId}/${action}`,
                { method: "PATCH" }
            );

            await loadForms();

            setMessage(
                result.message ||
                (action === "close"
                    ? "Monthly form closed. You can now freeze dates."
                    : "Monthly form reopened.")
            );
        } catch (err) {
            setError(err.message);
        } finally {
            setWorking(false);
        }
    }

    // ---------------- FROZEN DATES ----------------

    async function addFrozenDate() {
        if (!selectedId || !selectedForm) {
            setError("Select a monthly form first.");
            return;
        }

        if (!dateInput) {
            setError("Choose a date to freeze first.");
            return;
        }

        const date = new Date(`${dateInput}T12:00:00`);

        if (
            date.getMonth() + 1 !== Number(selectedForm.month) ||
            date.getFullYear() !== Number(selectedForm.year)
        ) {
            setError("Choose a date within the selected monthly form.");
            return;
        }

        // Same date is allowed with a different time
        if (isSlotFrozen(frozenDates, dateInput, freezeTimeInput)) {
            setError("That date and time has already been frozen.");
            return;
        }

        if (freezeNoteInput.length > 100) {
            setError("Frozen date note cannot exceed 100 characters.");
            return;
        }

        setWorking(true);
        setError("");
        setMessage("");

        try {
            await request("/frozen-dates/", {
                method: "POST",
                body: JSON.stringify({
                    monthly_form_id: Number(selectedId),
                    frozen_date: dateInput,
                    frozen_time: freezeTimeInput,
                    reason: freezeNoteInput.trim() || null,
                }),
            });

            await loadFrozenDates(selectedId);

            setDateInput("");
            setFreezeNoteInput("");
            setMessage("Frozen date saved successfully.");
        } catch (err) {
            console.error("Add frozen date failed:", err);
            setError(err.message);
        } finally {
            setWorking(false);
        }
    }

    async function removeFrozenDate(id) {
        if (!window.confirm("Remove this frozen date?")) return;

        setWorking(true);
        setError("");
        setMessage("");

        try {
            const result = await request(`/frozen-dates/${id}`, {
                method: "DELETE",
            });

            await loadFrozenDates(selectedId);

            if (editingFrozenId === id) {
                cancelEditingFrozenNote();
            }

            setMessage(result.message || "Frozen date removed successfully.");
        } catch (err) {
            setError(err.message);
        } finally {
            setWorking(false);
        }
    }

    // ---------------- GENERATE / AUTO ASSIGN ----------------

    async function runAction(action) {
        if (!scheduleUnlocked) {
            setError("Close the form and finish freezing dates first.");
            return;
        }

        const labels = {
            generate: "Generate schedule positions",
            auto: "Run automatic assignments",
        };

        if (!window.confirm(`${labels[action]} for this monthly form?`)) {
            return;
        }

        setWorking(true);
        setError("");
        setMessage("");

        try {
            const path =
                action === "generate"
                    ? `/assignments/generate/${selectedId}`
                    : `/assignments/auto-assign/${selectedId}`;

            const result = await request(path, { method: "POST" });

            if (action === "auto") {
                const eligible = Number(
                    result.eligible_lectors ?? result.lectors_with_availability ?? 0
                );
                const unfilled = Number(result.positions_left_unfilled ?? 0);
                const summary =
                    `${result.message} Eligible lectors: ${eligible}. ` +
                    `Assigned: ${result.assignments_created ?? 0}. ` +
                    `Left unfilled: ${unfilled}. ` +
                    `Frozen positions skipped: ${result.frozen_positions_skipped ?? 0}.`;

                if (eligible === 0) {
                    setError(summary);
                } else if (unfilled > 0) {
                    setError(summary);
                } else {
                    setMessage(summary);
                }
            } else {
                setMessage(
                    `${result.message} Created: ${result.positions_created}. Already existed: ${result.existing_positions_skipped}.`
                );
            }

            await loadAssignments(selectedId);
        } catch (err) {
            setError(err.message);
        } finally {
            setWorking(false);
        }
    }

    async function deleteAllAssignments() {
        if (!scheduleUnlocked || assignments.length === 0) return;

        if (
            !window.confirm(
                `Delete ALL ${assignments.length} assignment positions for this month, including manual assignments? Frozen dates and notes are kept. You can generate positions again afterwards.`
            )
        ) {
            return;
        }

        setWorking(true);
        setError("");
        setMessage("");

        try {
            const result = await request(
                `/assignments/delete-all/${selectedId}`,
                { method: "DELETE" }
            );

            closeDayPanel();

            // Reload everything so frozen dates and Sunday notes
            // stay in sync with the backend.
            await Promise.all([
                loadAssignments(selectedId),
                loadFrozenDates(selectedId),
                loadSundaySlots(selectedId),
            ]);

            setMessage(result.message || "All assignments deleted.");
        } catch (err) {
            setError(err.message);
        } finally {
            setWorking(false);
        }
    }

    // ---------------- MANUAL ASSIGNMENT ----------------

    function startEditing(item) {
        if (!scheduleUnlocked) {
            setError("Finish the freezing step before editing.");
            return;
        }

        setEditingAssignmentId(item.id);
        setManualLectorId(item.lector_id != null ? String(item.lector_id) : "");
        setSpecialText(item.special_text || "");
        setAssignmentMode(item.special_text ? "text" : "lector");
        setOverrideAvailability(false);
        setError("");
        setMessage("");
    }

    async function saveManualAssignment(assignmentId, allowOverride = false) {
        if (!manualLectorId) {
            setError("Please select a lector.");
            return;
        }

        setWorking(true);
        setError("");
        setMessage("");

        try {
            const result = await request(
                `/assignments/${assignmentId}/manual`,
                {
                    method: "PATCH",
                    body: JSON.stringify({
                        lector_id: Number(manualLectorId),
                        override_availability: allowOverride,
                    }),
                }
            );

            setMessage(
                result.message || "Manual assignment saved successfully."
            );

            cancelEditing();
            await loadAssignments(selectedId);
        } catch (err) {
            let detail = err.detail;

            if (!detail && err.message) {
                try {
                    detail = JSON.parse(err.message);
                } catch {
                    detail = null;
                }
            }

            if (
                !allowOverride &&
                detail?.requires_confirmation &&
                Array.isArray(detail.warnings)
            ) {
                const confirmed = window.confirm(
                    "Availability warnings:\n\n" +
                    detail.warnings
                        .map((warning) => `• ${warning}`)
                        .join("\n") +
                    "\n\nDo you want to assign this lector anyway?"
                );

                if (confirmed) {
                    setWorking(false);
                    return saveManualAssignment(assignmentId, true);
                }

                setError("Assignment cancelled.");
            } else {
                setError(err.message || "Could not save assignment.");
            }
        } finally {
            setWorking(false);
        }
    }

    async function saveSpecialText(assignmentId, textValue = specialText) {
        if (textValue.length > 100) {
            setError("Custom text cannot exceed 100 characters.");
            return;
        }

        setWorking(true);
        setError("");
        setMessage("");

        try {
            const result = await request(
                `/assignments/${assignmentId}/special-text`,
                {
                    method: "PATCH",
                    body: JSON.stringify({
                        special_text: textValue.trim() || null,
                    }),
                }
            );

            cancelEditing();
            await loadAssignments(selectedId);

            setMessage(result.message || "Custom text saved successfully.");
        } catch (err) {
            setError(err.message || "Could not save custom text.");
        } finally {
            setWorking(false);
        }
    }

    async function clearManualAssignment(assignmentId) {
        if (
            !window.confirm(
                "This will permanently remove this position from the calendar. Continue?"
            )
        ) {
            return;
        }

        setWorking(true);
        setError("");
        setMessage("");

        try {
            const result = await request(
                `/assignments/${assignmentId}/manual`,
                { method: "DELETE" }
            );

            cancelEditing();
            await loadAssignments(selectedId);

            setMessage(
                result.message ||
                "Assignment position removed from the calendar."
            );
        } catch (err) {
            setError(err.message);
        } finally {
            setWorking(false);
        }
    }

    // ---------------- DOWNLOADS ----------------

    function downloadRoster(format) {
        if (!selectedForm || assignments.length === 0) {
            setError("Load assignments before downloading the Lectors List.");
            return;
        }

        const problem = downloadRosterFile(
            format,
            selectedForm,
            assignments,
            sundaySlots,
            frozenDates
        );

        if (problem) setError(problem);
    }

    // --------------------------------------------------
    // RENDER
    // --------------------------------------------------

    return (
        <div className="monthly-scheduling">
            {/* PAGE HEADER */}
            <div className="page-heading-row">
                <div>
                    <p className="eyebrow">PLAN THE MONTH</p>
                    <h1 className="page-title">Monthly Scheduling</h1>
                    <p className="page-description">
                        Close the form, freeze dates, generate the schedule
                        and manage the monthly calendar.
                    </p>
                </div>

                <button
                    className="secondary-button"
                    onClick={loadForms}
                    disabled={loading || working || creatingMonth}
                >
                    <RefreshCw size={16} />
                    Refresh
                </button>
            </div>

            {error && !selectedDay && (
                <div className="notice-error">{String(error)}</div>
            )}
            {message && !selectedDay && (
                <div className="notice-success">{message}</div>
            )}

            {/* SELECT MONTH + FROZEN DATES (side by side) */}
            <div className="top-row">

            {/* SELECT MONTH + CLOSE FORM */}
            <section className="content-card">
                <div className="section-heading">
                    <div>
                        <h2>Select Monthly Form</h2>
                        <p>
                            Choose the month, then close the form to start
                            scheduling.
                        </p>
                    </div>
                    <CalendarDays size={25} className="soft-icon" />
                </div>

                {loading ? (
                    <p className="loading-message">Loading monthly forms...</p>
                ) : forms.length === 0 ? (
                    <p className="empty-state">
                        No monthly forms found. Add a month below to get
                        started.
                    </p>
                ) : (
                    <>
                        <select
                            className="form-select schedule-select"
                            value={selectedId}
                            onChange={(e) => selectForm(e.target.value)}
                        >
                            {forms.map((form) => (
                                <option key={form.id} value={form.id}>
                                    {form.title || `${form.month}/${form.year}`}
                                    {form.is_open ? " — Open" : " — Closed"}
                                </option>
                            ))}
                        </select>

                        <div className="schedule-actions">
                            <span
                                className={`status-pill ${isClosed
                                    ? "status-inactive"
                                    : "status-active"
                                    }`}
                            >
                                {isClosed ? (
                                    <>
                                        <Lock size={14} /> Form closed
                                    </>
                                ) : (
                                    <>
                                        <LockOpen size={14} /> Form open
                                    </>
                                )}
                            </span>

                            {isClosed ? (
                                <button
                                    className="secondary-button"
                                    onClick={() => toggleForm("reopen")}
                                    disabled={working}
                                >
                                    <LockOpen size={17} />
                                    Reopen Form
                                </button>
                            ) : (
                                <button
                                    className="primary-button"
                                    onClick={() => toggleForm("close")}
                                    disabled={working}
                                >
                                    <Lock size={17} />
                                    Close Form
                                </button>
                            )}

                            {googleFormUrl ? (
                                <button
                                    type="button"
                                    className="secondary-button"
                                    onClick={copyGoogleFormLink}
                                    disabled={working}
                                >
                                    <Copy size={17} />
                                    Copy Form Link
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    className="secondary-button"
                                    onClick={retryCreateGoogleForm}
                                    disabled={working || isClosed}
                                    title={
                                        isClosed
                                            ? "A Google Form cannot be created for a closed month"
                                            : "Create the Google Form for this month"
                                    }
                                >
                                    <FileText size={17} />
                                    {working ? "Working..." : "Create Google Form"}
                                </button>
                            )}
                        </div>

                        <p className="field-hint">
                            {isClosed
                                ? "Form is closed. Continue with the steps below."
                                : "Lectors can still submit availability. Close the form to unlock freezing and scheduling."}
                        </p>
                    </>
                )}

                <div className="month-create-row">
                    <select
                        className="form-select"
                        value={newMonth}
                        onChange={(e) => setNewMonth(e.target.value)}
                        disabled={creatingMonth || working}
                    >
                        {Array.from({ length: 12 }, (_, i) => (
                            <option key={i + 1} value={i + 1}>
                                {new Date(2026, i, 1).toLocaleDateString(
                                    "en-US",
                                    { month: "long" }
                                )}
                            </option>
                        ))}
                    </select>

                    <input
                        type="number"
                        className="form-select"
                        min="2026"
                        value={newYear}
                        onChange={(e) => setNewYear(e.target.value)}
                        placeholder="Year"
                        disabled={creatingMonth || working}
                    />

                    <button
                        type="button"
                        className="primary-button"
                        onClick={createMonth}
                        disabled={creatingMonth || working}
                    >
                        <Plus size={16} />
                        {creatingMonth ? "Creating..." : "Add Month"}
                    </button>
                </div>
            </section>

            {/* STEP 1: FROZEN DATES */}
            {showScheduling && (
                <section className="content-card">
                    <div className="section-heading">
                        <div>
                            <h2>Frozen Dates</h2>
                            <p>
                                Auto-assign skips these dates and times. You
                                can still assign them manually.
                            </p>
                        </div>

                        {freezeDone ? (
                            <span className="status-pill status-active">
                                <CheckCircle2 size={14} /> Done
                            </span>
                        ) : (
                            <CalendarDays size={25} className="soft-icon" />
                        )}
                    </div>

                    {!freezeDone && (
                        <div className="date-add-row">
                            <input
                                type="date"
                                className="form-select"
                                value={dateInput}
                                onChange={(e) => setDateInput(e.target.value)}
                                disabled={working}
                            />

                            <select
                                className="form-select"
                                value={freezeTimeInput}
                                onChange={(e) =>
                                    setFreezeTimeInput(e.target.value)
                                }
                                disabled={working}
                            >
                                {ROSTER_SLOTS.map((time) => (
                                    <option key={time} value={time}>
                                        {time}
                                    </option>
                                ))}
                            </select>

                            <input
                                type="text"
                                className="form-select"
                                placeholder="Enter note"
                                value={freezeNoteInput}
                                onChange={(e) =>
                                    setFreezeNoteInput(e.target.value)
                                }
                                maxLength={100}
                                disabled={working}
                            />

                            <button
                                type="button"
                                className="secondary-button"
                                onClick={addFrozenDate}
                                disabled={working}
                            >
                                <Plus size={16} />
                                Add Frozen Date
                            </button>
                        </div>
                    )}

                    {!freezeDone && error && !selectedDay && (
                        <div className="notice-error" style={{ marginTop: 14 }}>
                            {String(error)}
                        </div>
                    )}

                    <div className="date-chips">
                        {frozenDates.map((item) => (
                            <details className="date-chip" key={item.id}>
                                <summary style={{ cursor: "pointer" }}>
                                    {getDateOnly(item.frozen_date)}
                                </summary>
                                <div style={{ padding: "8px 4px", fontSize: "0.85em" }}>
                                    <div>Mass Time: {getFrozenTime(item)}</div>
                                    <div>Date Note: {item.reason || "No note added"}</div>
                                    {!freezeDone && (
                                        <button
                                            type="button"
                                            onClick={() => removeFrozenDate(item.id)}
                                            disabled={working}
                                        >
                                            <X size={14} /> Remove
                                        </button>
                                    )}
                                </div>
                            </details>
                        ))}
                    </div>

                    {frozenDates.length === 0 && (
                        <p className="empty-state">No frozen dates selected.</p>
                    )}

                    <div className="schedule-actions">
                        {freezeDone ? (
                            <button
                                type="button"
                                className="secondary-button"
                                onClick={() => persistFreezeDone(false)}
                                disabled={working}
                            >
                                <Pencil size={16} />
                                Edit Frozen Dates
                            </button>
                        ) : (
                            <button
                                type="button"
                                className="primary-button"
                                onClick={() => persistFreezeDone(true)}
                                disabled={working}
                            >
                                <CheckCircle2 size={16} />
                                Done Freezing
                            </button>
                        )}
                    </div>

                    <p className="field-hint">
                        {freezeDone
                            ? "Frozen dates are locked in. Continue to Step 2."
                            : "Only the chosen time is frozen; other Masses that day can still be auto-assigned. Click “Done Freezing” when finished."}
                    </p>
                </section>
            )}

            </div>

            {/* STEP 2: GENERATE / ASSIGN / DELETE */}
            {showScheduling && (
                <section
                    className="content-card"
                    style={{ opacity: freezeDone ? 1 : 0.55 }}
                >
                    <div className="section-heading">
                        <div>
                            <h2> Generate &amp; Assign</h2>
                            <p>
                                Create positions, auto-assign eligible
                                lectors, or delete everything and start again.
                            </p>
                        </div>
                        <WandSparkles size={25} className="soft-icon" />
                    </div>

                    <div className="schedule-actions">
                        <button
                            className="secondary-button"
                            disabled={working || !scheduleUnlocked}
                            onClick={() => runAction("generate")}
                        >
                            <CalendarDays size={17} />
                            Generate Positions
                        </button>

                        <button
                            className="primary-button"
                            disabled={working || !scheduleUnlocked}
                            onClick={() => runAction("auto")}
                        >
                            <WandSparkles size={17} />
                            {working ? "Working..." : "Auto-Assign Lectors"}
                        </button>

                        <button
                            className="secondary-button"
                            disabled={
                                working ||
                                !scheduleUnlocked ||
                                assignments.length === 0
                            }
                            onClick={deleteAllAssignments}
                        >
                            <Trash2 size={17} />
                            Delete All Assignments
                        </button>
                    </div>

                    <p className="field-hint">
                        {freezeDone
                            ? "Positions and automatic lector selection are handled by your backend."
                            : "Click “Done Freezing” in Step 1 to unlock this step."}
                    </p>
                </section>
            )}

            {/* STEP 3: SUMMARY + CALENDAR */}
            {showScheduling && (
                <>
                    <div className="schedule-summary-grid">
                        <div className="summary-card">
                            <CalendarDays size={20} />
                            <span>Total Positions</span>
                            <strong>{totalPositions}</strong>
                        </div>

                        <div className="summary-card">
                            <CheckCircle2 size={20} />
                            <span>Filled Positions</span>
                            <strong>{filled}</strong>
                        </div>

                        <div className="summary-card">
                            <CalendarDays size={20} />
                            <span>Frozen Positions</span>
                            <strong>{frozenPositions}</strong>
                        </div>

                        <div className="summary-card">
                            <CircleAlert size={20} />
                            <span>Unfilled Positions</span>
                            <strong>{unfilled}</strong>
                        </div>
                    </div>

                    <section className="content-card">
                        <div className="section-heading">
                            <div>
                                <h2>Assignment Progress</h2>
                                <p>
                                    Live progress based on saved backend
                                    assignments.
                                </p>
                            </div>
                            <strong>{progress}%</strong>
                        </div>

                        <div className="progress-track">
                            <div
                                className="progress-fill"
                                style={{ width: `${progress}%` }}
                            />
                        </div>
                    </section>

                    {/* MONTHLY CALENDAR */}
                    <section className="content-card">
                        <div className="section-heading">
                            <div>
                                <h2>
                                    Monthly Schedule
                                    {selectedForm?.title
                                        ? ` — ${selectedForm.title}`
                                        : ""}
                                </h2>
                                <p>
                                    Click a date to view its assignments in a
                                    popup. Click Sunday 7:30 AM or 9:45 AM to
                                    edit that Mass note directly.
                                </p>
                            </div>
                            <CalendarDays size={25} className="soft-icon" />
                        </div>

                        {assignments.length === 0 &&
                            sundaySlots.length === 0 &&
                            frozenDates.length === 0 ? (
                            <p className="empty-state">
                                No assignment positions or Sunday Mass slots
                                were returned. Generate positions and check
                                that the Sunday slots API is enabled.
                            </p>
                        ) : (
                            <div className="cal-grid-wrap">
                                <div className="cal-grid">
                                    {WEEKDAYS.map((day) => (
                                        <div className="cal-head" key={day}>
                                            {day}
                                        </div>
                                    ))}

                                    {calendarWeeks.flat().map((cell, idx) => {
                                        if (!cell) {
                                            return (
                                                <div
                                                    className="cal-cell cal-empty"
                                                    key={`e-${idx}`}
                                                />
                                            );
                                        }

                                        // Frozen entries for this date (one per frozen time)
                                        const frozenForDay = getFrozenForDate(
                                            frozenDates,
                                            cell.dateStr
                                        );

                                        const frozenTimes = new Set(
                                            frozenForDay.map(getFrozenTime)
                                        );

                                        // Only positions NOT in a frozen time are shown
                                        // and counted as normal.
                                        const wholeDayFrozen =
                                            frozenTimes.has("ALL DAY");

                                        const openItems = wholeDayFrozen
                                            ? []
                                            : cell.items.filter(
                                                (item) =>
                                                    !frozenTimes.has(
                                                        formatMassTime(
                                                            getMassTime(item)
                                                        )
                                                    )
                                            );

                                        const fullyFrozen =
                                            wholeDayFrozen ||
                                            (frozenForDay.length > 0 &&
                                                openItems.length === 0);

                                        const total = openItems.length;

                                        const done = openItems.filter(
                                            (item) =>
                                                item.lector_id != null ||
                                                Boolean(item.special_text)
                                        ).length;

                                        const byTime = [];

                                        openItems.forEach((item) => {
                                            const time = formatMassTime(
                                                getMassTime(item)
                                            );

                                            let group = byTime.find(
                                                (entry) => entry.time === time
                                            );

                                            if (!group) {
                                                group = { time, items: [] };
                                                byTime.push(group);
                                            }

                                            group.items.push(item);
                                        });

                                        const sundaySlotsForDay =
                                            cell.sundaySlots || [];

                                        return (
                                            <div
                                                key={cell.dateStr}
                                                className={`cal-cell ${selectedDay === cell.dateStr
                                                    ? "cal-selected"
                                                    : ""
                                                    } ${fullyFrozen ? "cal-frozen" : ""} ${cell.dateStr === todayStr ? "cal-today" : ""}`}
                                                onClick={() =>
                                                    openDayPanel(cell.dateStr)
                                                }
                                            >
                                                <div className="cal-date-row">
                                                    <span className="cal-date">
                                                        {cell.dayNumber}
                                                    </span>

                                                    <span className="cal-badges">
                                                        {total > 0 && (
                                                            <span
                                                                className={`cal-badge ${done === total
                                                                    ? "cal-badge-ok"
                                                                    : "cal-badge-warn"
                                                                    }`}
                                                            >
                                                                {done}/{total}
                                                            </span>
                                                        )}
                                                    </span>
                                                </div>

                                                <div className="cal-lines">
                                                    {/* One line per frozen time */}
                                                    {frozenForDay.map((f) => (
                                                        <div
                                                            className="cal-time-group"
                                                            key={`frozen-${f.id}`}
                                                        >
                                                            <span className="cal-line cal-line-frozen">
                                                                <strong>
                                                                    Frozen · {getFrozenTime(f)}
                                                                </strong>
                                                                {" — Date Note: "}
                                                                {f.reason || "No note added"}
                                                            </span>
                                                        </div>
                                                    ))}

                                                    {/* Sunday special Mass note buttons */}
                                                    {sundaySlotsForDay.length > 0 &&
                                                        SUNDAY_SPECIAL_TIMES.map(
                                                            (time) => {
                                                                const slot =
                                                                    sundaySlotsForDay.find(
                                                                        (item) =>
                                                                            isSundaySlot(
                                                                                item,
                                                                                time
                                                                            )
                                                                    );

                                                                if (!slot) return null;

                                                                return (
                                                                    <button
                                                                        type="button"
                                                                        key={`${cell.dateStr}-${time}`}
                                                                        className="cal-line sunday-slot-note-button"
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            openDayPanel(
                                                                                cell.dateStr
                                                                            );
                                                                            startEditingSundayNote(
                                                                                slot
                                                                            );
                                                                        }}
                                                                        title={`Add or edit ${time} note`}
                                                                    >
                                                                        <b>{time}</b>
                                                                        <span>
                                                                            {slot.note
                                                                                ? slot.note
                                                                                : "＋ Add note"}
                                                                        </span>
                                                                    </button>
                                                                );
                                                            }
                                                        )}

                                                    {/* Open (non-frozen) times, e.g. 6:00 PM */}
                                                    {byTime.map((group) => (
                                                        <div
                                                            className="cal-time-group"
                                                            key={group.time}
                                                        >
                                                            <span className="cal-time">
                                                                {group.time}
                                                            </span>

                                                            {group.items.map(
                                                                (item) => (
                                                                    <span
                                                                        key={item.id}
                                                                        className={`cal-line ${item.special_text
                                                                            ? "cal-line-special"
                                                                            : item.lector_id ==
                                                                                null
                                                                                ? "cal-line-empty"
                                                                                : ""
                                                                            }`}
                                                                    >
                                                                        <b>
                                                                            {getReadingLabel(
                                                                                item
                                                                            ) || "—"}
                                                                        </b>{" "}
                                                                        {item.lector_id !=
                                                                            null ||
                                                                            item.special_text
                                                                            ? getAssignmentName(
                                                                                item
                                                                            )
                                                                            : "—"}
                                                                    </span>
                                                                )
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </section>

                    {/* DOWNLOAD */}
                    <section className="content-card">
                        <div className="section-heading">
                            <div>
                                <h2>Download Lectors List</h2>
                                <p>
                                    Export the assignments in your printable
                                    church roster format.
                                </p>
                            </div>
                            <Download size={25} className="soft-icon" />
                        </div>

                        <div className="schedule-actions roster-download-actions">
                            <button
                                type="button"
                                className="secondary-button"
                                onClick={() => downloadRoster("pdf")}
                                disabled={assignments.length === 0}
                            >
                                <FileText size={17} />
                                Download PDF
                            </button>

                            <button
                                type="button"
                                className="primary-button"
                                onClick={() => downloadRoster("word")}
                                disabled={assignments.length === 0}
                            >
                                <Download size={17} />
                                Download Word
                            </button>
                        </div>

                        <p className="field-hint">
                            The printable Date, Day, Readings and Mass time
                            table is generated when you download the roster.
                        </p>
                    </section>

                    {/* DAY DETAIL / EDIT POPUP */}
                    {selectedDay && createPortal(
                        <div className="monthly-scheduling">
                            <div
                                className="day-modal-overlay"
                                onMouseDown={(e) => {
                                    if (e.target === e.currentTarget) {
                                        closeDayPanel();
                                    }
                                }}
                            >
                                <section
                                    className="day-modal"
                                    role="dialog"
                                    aria-modal="true"
                                    aria-label="Day details"
                                >
                                    <div className="day-modal-header">
                                        <div>
                                            <h2>
                                                {new Date(
                                                    `${selectedDay}T12:00:00`
                                                ).toLocaleDateString("en-GB", {
                                                    weekday: "long",
                                                    day: "numeric",
                                                    month: "long",
                                                    year: "numeric",
                                                })}
                                            </h2>

                                            <p>
                                                View the Sunday Mass notes,
                                                Frozen Date Notes, and normal
                                                assignment positions separately.
                                            </p>
                                        </div>

                                        <button
                                            type="button"
                                            className="secondary-button"
                                            onClick={closeDayPanel}
                                        >
                                            <X size={15} />
                                            Close
                                        </button>
                                    </div>

                                    <div className="day-modal-body">
                                        {/* Page-level messages are hidden behind the popup */}
                                        {error && (
                                            <div className="notice-error">
                                                {String(error)}
                                            </div>
                                        )}
                                        {message && (
                                            <div className="notice-success">
                                                {message}
                                            </div>
                                        )}

                                        {/* SUNDAY 7:30 AM AND 9:45 AM NOTE EDITORS */}
                                        {selectedDaySundaySlots.length > 0 && (
                                            <div className="calendar-mass-list">
                                                {SUNDAY_SPECIAL_TIMES.map((time) => {
                                                    const slot =
                                                        selectedDaySundaySlots.find(
                                                            (item) =>
                                                                isSundaySlot(
                                                                    item,
                                                                    time
                                                                )
                                                        );

                                                    if (!slot) return null;

                                                    const isEditingThisSlot =
                                                        editingSundayNote &&
                                                        selectedSundaySlot &&
                                                        selectedSundaySlot.mass_slot_id ===
                                                        slot.mass_slot_id &&
                                                        getSundaySlotDate(
                                                            selectedSundaySlot
                                                        ) ===
                                                        getSundaySlotDate(slot);

                                                    const noteId = `sunday-note-${time.replace(
                                                        /[^0-9]/g,
                                                        ""
                                                    )}`;

                                                    return (
                                                        <div
                                                            className="calendar-assignment"
                                                            key={`${selectedDay}-${time}`}
                                                        >
                                                            <div className="calendar-assignment-main">
                                                                <div className="calendar-assignment-time">
                                                                    <strong>
                                                                        {time}
                                                                    </strong>
                                                                    <span>
                                                                        Sunday Special
                                                                        Mass
                                                                    </span>
                                                                </div>

                                                                <div className="calendar-assignment-info">
                                                                    <strong>
                                                                        Mass Note
                                                                    </strong>
                                                                    <span>
                                                                        {slot.note ||
                                                                            "No note added."}
                                                                    </span>
                                                                </div>

                                                                <span className="status-pill status-active">
                                                                    No Positions
                                                                </span>
                                                            </div>

                                                            {!isEditingThisSlot && (
                                                                <div className="calendar-assignment-actions">
                                                                    <button
                                                                        type="button"
                                                                        className="secondary-button"
                                                                        onClick={() =>
                                                                            startEditingSundayNote(
                                                                                slot
                                                                            )
                                                                        }
                                                                        disabled={working}
                                                                    >
                                                                        <Pencil size={15} />
                                                                        {slot.note
                                                                            ? "Edit Note"
                                                                            : "Add Note"}
                                                                    </button>
                                                                </div>
                                                            )}

                                                            {isEditingThisSlot && (
                                                                <div className="manual-editor">
                                                                    <h4>
                                                                        {time} Mass Note
                                                                    </h4>

                                                                    <label htmlFor={noteId}>
                                                                        Enter note
                                                                    </label>

                                                                    <textarea
                                                                        id={noteId}
                                                                        className="form-select"
                                                                        rows={3}
                                                                        maxLength={1000}
                                                                        value={
                                                                            sundayNoteDraft
                                                                        }
                                                                        onChange={(e) =>
                                                                            setSundayNoteDraft(
                                                                                e.target
                                                                                    .value
                                                                            )
                                                                        }
                                                                        placeholder={`Enter a note for the Sunday ${time} Mass`}
                                                                        disabled={working}
                                                                    />

                                                                    <p className="field-hint">
                                                                        This note is saved
                                                                        separately for this
                                                                        Sunday date and
                                                                        Mass time. It does
                                                                        not create
                                                                        assignment
                                                                        positions.
                                                                    </p>

                                                                    <div className="schedule-actions">
                                                                        <button
                                                                            type="button"
                                                                            className="primary-button"
                                                                            onClick={
                                                                                saveSundayNote
                                                                            }
                                                                            disabled={working}
                                                                        >
                                                                            {working
                                                                                ? "Saving..."
                                                                                : "Save Note"}
                                                                        </button>

                                                                        <button
                                                                            type="button"
                                                                            className="secondary-button"
                                                                            onClick={
                                                                                cancelEditingSundayNote
                                                                            }
                                                                            disabled={working}
                                                                        >
                                                                            Cancel
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}

                                        {/* FROZEN DATE NOTE EDITORS - ONE PER FROZEN TIME */}
                                        {selectedFrozenDates.map((fd) => (
                                            <div className="empty-state" key={fd.id}>
                                                {editingFrozenId === fd.id ? (
                                                    <div
                                                        style={{
                                                            width: "100%",
                                                            textAlign: "left",
                                                        }}
                                                    >
                                                        <label
                                                            htmlFor={`frozen-time-${fd.id}`}
                                                        >
                                                            Time
                                                        </label>

                                                        <select
                                                            id={`frozen-time-${fd.id}`}
                                                            className="form-select"
                                                            value={frozenTimeDraft}
                                                            onChange={(e) =>
                                                                setFrozenTimeDraft(
                                                                    e.target.value
                                                                )
                                                            }
                                                            disabled={working}
                                                        >
                                                            {frozenTimeDraft === "ALL DAY" && (
                                                                <option value="ALL DAY">
                                                                    ALL DAY
                                                                </option>
                                                            )}
                                                            {ROSTER_SLOTS.map((time) => (
                                                                <option
                                                                    key={time}
                                                                    value={time}
                                                                >
                                                                    {time}
                                                                </option>
                                                            ))}
                                                        </select>

                                                        <label
                                                            htmlFor={`frozen-note-${fd.id}`}
                                                            style={{ marginTop: 12 }}
                                                        >
                                                            Frozen Date Note
                                                        </label>

                                                        <input
                                                            id={`frozen-note-${fd.id}`}
                                                            type="text"
                                                            autoFocus
                                                            className="form-select"
                                                            maxLength={100}
                                                            placeholder="Enter a note, e.g. St. Anne's Community"
                                                            value={frozenNoteDraft}
                                                            onChange={(e) =>
                                                                setFrozenNoteDraft(
                                                                    e.target.value
                                                                )
                                                            }
                                                            disabled={working}
                                                            onKeyDown={(e) => {
                                                                if (e.key === "Enter") {
                                                                    e.preventDefault();
                                                                    saveFrozenNote();
                                                                }

                                                                if (e.key === "Escape") {
                                                                    e.stopPropagation();
                                                                    cancelEditingFrozenNote();
                                                                }
                                                            }}
                                                        />

                                                        <p className="field-hint">
                                                            Maximum 100 characters. The
                                                            note appears in the selected
                                                            time column of the
                                                            downloaded roster.
                                                        </p>

                                                        <div className="schedule-actions">
                                                            <button
                                                                type="button"
                                                                className="primary-button"
                                                                onClick={saveFrozenNote}
                                                                disabled={working}
                                                            >
                                                                {working
                                                                    ? "Saving..."
                                                                    : "Save Note"}
                                                            </button>

                                                            <button
                                                                type="button"
                                                                className="secondary-button"
                                                                onClick={
                                                                    cancelEditingFrozenNote
                                                                }
                                                                disabled={working}
                                                            >
                                                                Cancel
                                                            </button>
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <div style={{ width: "100%" }}>
                                                        <p style={{ margin: 0 }}>
                                                            <strong>Frozen Date:</strong>{" "}
                                                            {getDateOnly(fd.frozen_date)}
                                                            {" · "}
                                                            <strong>
                                                                Date Note ({getFrozenTime(fd)}):
                                                            </strong>{" "}
                                                            {fd.reason || "No note added."}
                                                        </p>

                                                        {getFrozenTime(fd) === "ALL DAY" && (
                                                            <p className="field-hint" style={{ marginTop: 10 }}>
                                                                Special Mass / Community Service — this entire
                                                                date is frozen. The service details are shown
                                                                in the schedule. No lector assignment is required.
                                                            </p>
                                                        )}

                                                        <div
                                                            className="schedule-actions"
                                                            style={{
                                                                justifyContent: "center",
                                                            }}
                                                        >
                                                            <button
                                                                type="button"
                                                                className="secondary-button"
                                                                onClick={() =>
                                                                    startEditingFrozenNote(
                                                                        fd
                                                                    )
                                                                }
                                                                disabled={working}
                                                            >
                                                                <Pencil size={15} />
                                                                Edit Frozen Date Note
                                                            </button>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        ))}

                                        {/* NORMAL ASSIGNMENT POSITIONS */}
                                        {visibleSelectedDayItems.length === 0 ? (
                                            <p className="empty-state">
                                                No normal assignment positions on this
                                                date.
                                            </p>
                                        ) : (
                                            <div className="calendar-mass-list">
                                                {visibleSelectedDayItems.map((item) => {
                                                    const isEditing =
                                                        editingAssignmentId === item.id;

                                                    const blocked = !scheduleUnlocked;

                                                    const itemTime = formatMassTime(
                                                        getMassTime(item)
                                                    );

                                                    const itemFrozen = isSlotFrozen(
                                                        frozenDates,
                                                        selectedDay,
                                                        itemTime
                                                    );

                                                    const hasValue =
                                                        item.lector_id != null ||
                                                        Boolean(item.special_text);

                                                    return (
                                                        <div
                                                            className="calendar-assignment"
                                                            key={item.id}
                                                        >
                                                            <div className="calendar-assignment-main">
                                                                <div className="calendar-assignment-time">
                                                                    <strong>
                                                                        {itemTime}
                                                                    </strong>

                                                                    <span>
                                                                        {item.mass_type ||
                                                                            item.mass_slot
                                                                                ?.mass_type ||
                                                                            "Mass"}
                                                                    </span>
                                                                </div>

                                                                <div className="calendar-assignment-info">
                                                                    <strong>
                                                                        {
                                                                            item.responsibility
                                                                        }
                                                                    </strong>

                                                                    <span>
                                                                        Position{" "}
                                                                        {
                                                                            item.position_number
                                                                        }
                                                                    </span>

                                                                    <span
                                                                        className={
                                                                            hasValue
                                                                                ? "assignment-lector"
                                                                                : "assignment-unfilled"
                                                                        }
                                                                    >
                                                                        <UsersRound
                                                                            size={15}
                                                                        />
                                                                        {getAssignmentName(
                                                                            item
                                                                        )}
                                                                    </span>
                                                                </div>

                                                                <span
                                                                    className={`status-pill ${hasValue
                                                                        ? "status-active"
                                                                        : "status-pending"
                                                                        }`}
                                                                >
                                                                    {item.special_text
                                                                        ? "Custom Text"
                                                                        : item.lector_id !=
                                                                            null
                                                                            ? "Assigned"
                                                                            : "Unassigned"}
                                                                </span>
                                                            </div>

                                                            <div className="calendar-assignment-actions">
                                                                {itemFrozen && (
                                                                    <span className="field-hint">
                                                                        Frozen time
                                                                    </span>
                                                                )}

                                                                {item.is_manual && (
                                                                    <span className="field-hint">
                                                                        Manual
                                                                    </span>
                                                                )}

                                                                {item.is_protected && (
                                                                    <span className="field-hint">
                                                                        Protected
                                                                    </span>
                                                                )}

                                                                <button
                                                                    type="button"
                                                                    className="secondary-button"
                                                                    disabled={
                                                                        working || blocked
                                                                    }
                                                                    onClick={() =>
                                                                        startEditing(item)
                                                                    }
                                                                >
                                                                    <Pencil size={15} />
                                                                    Edit
                                                                </button>

                                                                <button
                                                                    type="button"
                                                                    className="secondary-button"
                                                                    disabled={
                                                                        working || blocked
                                                                    }
                                                                    onClick={() =>
                                                                        clearManualAssignment(
                                                                            item.id
                                                                        )
                                                                    }
                                                                >
                                                                    <Trash2 size={15} />
                                                                    Clear Position
                                                                </button>
                                                            </div>

                                                            {isEditing && (
                                                                <div className="manual-editor">
                                                                    <h4>
                                                                        Edit Assignment
                                                                        Position
                                                                    </h4>

                                                                    <div className="schedule-actions">
                                                                        <button
                                                                            type="button"
                                                                            className={
                                                                                assignmentMode ===
                                                                                    "lector"
                                                                                    ? "primary-button"
                                                                                    : "secondary-button"
                                                                            }
                                                                            onClick={() =>
                                                                                setAssignmentMode(
                                                                                    "lector"
                                                                                )
                                                                            }
                                                                            disabled={
                                                                                working
                                                                            }
                                                                        >
                                                                            <UsersRound
                                                                                size={16}
                                                                            />
                                                                            Assign Lector
                                                                        </button>

                                                                        <button
                                                                            type="button"
                                                                            className={
                                                                                assignmentMode ===
                                                                                    "text"
                                                                                    ? "primary-button"
                                                                                    : "secondary-button"
                                                                            }
                                                                            onClick={() =>
                                                                                setAssignmentMode(
                                                                                    "text"
                                                                                )
                                                                            }
                                                                            disabled={
                                                                                working
                                                                            }
                                                                        >
                                                                            <Pencil
                                                                                size={16}
                                                                            />
                                                                            Custom Text
                                                                        </button>
                                                                    </div>

                                                                    {assignmentMode ===
                                                                        "lector" ? (
                                                                        <>
                                                                            <label>
                                                                                Select an
                                                                                active
                                                                                lector
                                                                            </label>

                                                                            <select
                                                                                className="form-select"
                                                                                value={
                                                                                    manualLectorId
                                                                                }
                                                                                onChange={(
                                                                                    e
                                                                                ) =>
                                                                                    setManualLectorId(
                                                                                        e
                                                                                            .target
                                                                                            .value
                                                                                    )
                                                                                }
                                                                            >
                                                                                <option value="">
                                                                                    Choose a
                                                                                    lector
                                                                                </option>

                                                                                {activeLectors.map(
                                                                                    (
                                                                                        lector
                                                                                    ) => (
                                                                                        <option
                                                                                            key={
                                                                                                lector.id
                                                                                            }
                                                                                            value={
                                                                                                lector.id
                                                                                            }
                                                                                        >
                                                                                            {getLectorName(
                                                                                                lector,
                                                                                                lector.id
                                                                                            )}
                                                                                        </option>
                                                                                    )
                                                                                )}
                                                                            </select>

                                                                            <p className="field-hint">
                                                                                Hard
                                                                                scheduling
                                                                                conflicts,
                                                                                such as
                                                                                consecutive
                                                                                serving
                                                                                days, are
                                                                                still
                                                                                checked by
                                                                                the
                                                                                backend.
                                                                            </p>

                                                                            <div className="schedule-actions">
                                                                                <button
                                                                                    type="button"
                                                                                    className="primary-button"
                                                                                    disabled={
                                                                                        working ||
                                                                                        !manualLectorId
                                                                                    }
                                                                                    onClick={() =>
                                                                                        saveManualAssignment(
                                                                                            item.id
                                                                                        )
                                                                                    }
                                                                                >
                                                                                    Save
                                                                                    Assignment
                                                                                </button>
                                                                            </div>
                                                                        </>
                                                                    ) : (
                                                                        <>
                                                                            <label>
                                                                                Enter Custom
                                                                                Text
                                                                            </label>

                                                                            <input
                                                                                type="text"
                                                                                className="form-select"
                                                                                value={
                                                                                    specialText
                                                                                }
                                                                                onChange={(
                                                                                    e
                                                                                ) =>
                                                                                    setSpecialText(
                                                                                        e
                                                                                            .target
                                                                                            .value
                                                                                    )
                                                                                }
                                                                                maxLength={
                                                                                    100
                                                                                }
                                                                                placeholder="e.g. Zone 1, Sunday School, Youth Group"
                                                                                disabled={
                                                                                    working
                                                                                }
                                                                            />

                                                                            <p className="field-hint">
                                                                                Custom text
                                                                                replaces
                                                                                the lector
                                                                                name in this
                                                                                existing
                                                                                position.
                                                                                Maximum 100
                                                                                characters.
                                                                            </p>

                                                                            <div className="schedule-actions">
                                                                                <button
                                                                                    type="button"
                                                                                    className="primary-button"
                                                                                    disabled={
                                                                                        working ||
                                                                                        !specialText.trim()
                                                                                    }
                                                                                    onClick={() =>
                                                                                        saveSpecialText(
                                                                                            item.id
                                                                                        )
                                                                                    }
                                                                                >
                                                                                    Save
                                                                                    Custom
                                                                                    Text
                                                                                </button>

                                                                                <button
                                                                                    type="button"
                                                                                    className="secondary-button"
                                                                                    disabled={
                                                                                        working ||
                                                                                        !item.special_text
                                                                                    }
                                                                                    onClick={() =>
                                                                                        saveSpecialText(
                                                                                            item.id,
                                                                                            ""
                                                                                        )
                                                                                    }
                                                                                >
                                                                                    Clear
                                                                                    Custom
                                                                                    Text
                                                                                </button>
                                                                            </div>
                                                                        </>
                                                                    )}

                                                                    <div className="schedule-actions">
                                                                        <button
                                                                            type="button"
                                                                            className="secondary-button"
                                                                            disabled={
                                                                                working
                                                                            }
                                                                            onClick={
                                                                                cancelEditing
                                                                            }
                                                                        >
                                                                            Cancel
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                </section>
                            </div>
                        </div>,
                        document.body
                    )}
                </>
            )}
        </div>
    );
}