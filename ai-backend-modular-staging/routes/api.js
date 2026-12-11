const { MAX_MESSAGE_LENGTH } = require("../config");

const { uploadAvailabilityFile } = require("../middleware/file-upload");
const { detectFileType } = require("../services/file-validation");
const { extractFileText } = require("../services/file-extraction");
const { parseAvailabilityImageText } = require("../services/availability-image-parser");
const { parseMonthlyInput } = require("../services/monthly-input-parser");
const { createAvailabilitySubmissionPreview } = require("../services/availability-submission-preview");


const {
    chatLimiter,
    requireAdmin
} = require("../middleware/security");

const {
    getLectors,
    getMonthlyForms,
    getMonthlyAvailability,
    getAssignments,
    previewMonthlyAssignments,
    getMassSlots,
    getFrozenDates,
    getSundaySlots
} = require("../services/fastapi");

const {
    isActive,
    fullNameOf,
    sanitizeHistory
} = require("../utils/text");

const {
    monthNames,
    capitalize,
    getRequestedDate,
    getRequestedMonth,
    getRequestedYear,
    defaultForm,
    isRealDate,
    prettyDate
} = require("../utils/date");

const {
    FOLLOW_UP_CUES,
    WRITE_COMMAND_START
} = require("../chat/constants");

const { findLectorMatches } = require("../chat/lector-matching");

const {
    buildPhoneReply,
    buildDuplicateNamesReply,
    buildFormStatusReply,
    buildFormInfoReply,
    getLectorsAvailableOnDate,
    buildAvailabilityReply,
    buildNotSubmittedReply,
    buildAssignmentReply,
    buildNextAssignmentReply,
    buildResponsibilityCountReply,
    buildDailyAssignmentReply,
    buildWorkloadReply
} = require("../chat/replies");

const {
    parseExportRequest,
    sendExport
} = require("../exports/export");

const {
    buildAiContext,
    askOllama
} = require("../chat/ai-fallback");

const { interpretIntent } = require("../chat/intent-interpreter");

function registerRoutes(app) {
app.get("/", (req, res) => {
    res.json({ message: "ChurchBuddy AI Backend is running!" });
});

app.get("/api/test-data", requireAdmin, async (req, res) => {
    try {
        const [lectors, monthlyForms] = await Promise.all([
            getLectors(req.adminAuthorization),
            getMonthlyForms(req.adminAuthorization)
        ]);

        res.json({ lectorCount: lectors.length, monthlyForms });

    } catch (error) {
        console.error("ChurchBuddy data error:", error.message);
        res.status(500).json({ error: "Unable to retrieve ChurchBuddy data." });
    }
});

app.get("/api/test-month-data", requireAdmin, async (req, res) => {
    try {
        const formId = Number(req.query.formId || 1);

        const [availability, assignments] = await Promise.all([
            getMonthlyAvailability(req.adminAuthorization, formId),
            getAssignments(req.adminAuthorization, formId)
        ]);

        res.json({
            availabilityCount: availability.length,
            assignmentCount: assignments.length
        });

    } catch (error) {
        console.error("Monthly data error:", error.message);
        res.status(500).json({ error: "Unable to retrieve monthly data." });
    }
});

app.get("/api/export/:formId", requireAdmin, async (req, res) => {
    try {
        const formId = Number(req.params.formId);
        const format = req.query.format === "xlsx" ? "xlsx" : "pdf";

        if (!Number.isInteger(formId)) {
            return res.status(400).json({ error: "Invalid form id." });
        }

        await sendExport(res, req.adminAuthorization, formId, format);

    } catch (error) {
        console.error("Export error:", error.message);

        if (!res.headersSent) {
            res.status(500).json({ error: "Unable to export schedule." });
        }
    }
});

// ====================================================================
// CHURCHBUDDY AI CHAT
// ====================================================================

app.post("/api/chat", chatLimiter, requireAdmin, async (req, res) => {
    try {
        const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";

        if (!message) {
            return res.status(400).json({ error: "Message is required." });
        }

        if (message.length > MAX_MESSAGE_LENGTH) {
            return res.status(400).json({
                error: `Message is too long. Maximum ${MAX_MESSAGE_LENGTH} characters.`
            });
        }

        const history = sanitizeHistory(req.body.history);
        const previousUserMessages = history
            .filter(item => item.role === "user")
            .map(item => item.content)
            .reverse();

        const authorization = req.adminAuthorization;

         // MONTHLY PLANNING PREVIEW — READ ONLY
        const hasMonthlyPlanningHeading =
            /^\s*(?:special\s+(?:masses|services|sessions)(?:\s+and\s+community\s+services)?|community\s+services|lectors?\s+availability|availability\s+(?:of\s+)?lectors?)\s*:?\s*$/im.test(message);

        if (hasMonthlyPlanningHeading) {
            const monthlyFormId = Number(req.body?.monthlyFormId);

            if (!Number.isInteger(monthlyFormId) || monthlyFormId < 1) {
                return res.status(400).json({
                    error: "Select a valid monthly form before submitting planning text."
                });
            }

            const [monthlyForms, allLectors] = await Promise.all([
                getMonthlyForms(authorization),
                getLectors(authorization)
            ]);

            const form = monthlyForms.find(
                item => Number(item.id) === monthlyFormId
            );

            if (!form) {
                return res.status(404).json({
                    error: "Selected monthly form was not found."
                });
            }

            const month = Number(form.month);
            const year = Number(form.year);

            if (
                !Number.isInteger(month) || month < 1 || month > 12 ||
                !Number.isInteger(year) || year < 2000 || year > 2100
            ) {
                return res.status(422).json({
                    error: "The selected monthly form has an invalid month or year."
                });
            }

            let parsed;
            let availabilitySubmissionPreview;

            try {
                parsed = parseMonthlyInput(message, {
                    month,
                    year,
                    lectors: allLectors.filter(isActive)
                });

                availabilitySubmissionPreview =
                    createAvailabilitySubmissionPreview(
                        parsed.lector_availability,
                        { monthlyFormId, month, year }
                    );
            } catch (error) {
                return res.status(422).json({ error: error.message });
            }

            let assignmentPreview;

            try {
                assignmentPreview = await previewMonthlyAssignments(
                    authorization,
                    monthlyFormId,
                    parsed
                );
            } catch (error) {
                console.error(
                    "Staging assignment preview failed:",
                    error.response?.status || error.message
                );
                return res.status(502).json({
                    error:
                        "The monthly information was parsed, but the read-only assignment preview could not be generated. Nothing was saved."
                });
            }

            const readyCount =
                availabilitySubmissionPreview.filter(
                    item => item.ready_for_submission
                ).length;

            const reviewCount =
                availabilitySubmissionPreview.filter(
                    item => item.requires_manual_review
                ).length;

            return res.json({
                reply:
                    `Monthly planning preview created. ` +
                    `${parsed.special_services.length} special services and ` +
                    `${parsed.lector_availability.length} lector records parsed. ` +
                    `${readyCount} lector records passed validation; ` +
                    `${reviewCount} require manual review. ` +
                    `${parsed.warnings.length} special-service/date warnings. ` +
                    `Nothing has been saved.`,
                monthlyInputPreview: {
                    monthlyFormId,
                    month: parsed.month,
                    year: parsed.year,
                    special_services: parsed.special_services,
                    frozen_time_slots: parsed.frozen_time_slots,
                    whole_day_frozen_dates: parsed.whole_day_frozen_dates,
                    manual_special_services: parsed.manual_special_services,
                    lector_availability: parsed.lector_availability,
                    availability_submission_preview:
                        availabilitySubmissionPreview,
                    assignment_preview:
                        assignmentPreview.preview_assignments || [],
                    assignment_distribution:
                        assignmentPreview.distribution || {},
                    assignment_unfilled_positions:
                        assignmentPreview.unfilled_positions || [],
                    assignment_preview_message:
                        assignmentPreview.message || "",
                    warnings: parsed.warnings,
                    requires_manual_review:
                        parsed.requires_manual_review ||
                        reviewCount > 0,
                    preview_only: true
                }
            });
        }

        const [intentResult, allLectors, monthlyForms] = await Promise.all([
            interpretIntent(message, history).catch(error => {
                console.error("Intent interpreter unavailable:", error.code || error.message);
                return null;
            }),
            getLectors(authorization),
            getMonthlyForms(authorization)
        ]);

        // If Ollama is unavailable, existing rule-based handling remains available.
        const interpretedIntent = intentResult;

        const activeLectors = allLectors.filter(isActive);

        // ------------------------------------
        // EXPORT (read-only) AND REFUSAL OF CHANGES
        // ------------------------------------

        const exportRequest = parseExportRequest(message, monthlyForms);

        if (exportRequest) {
            if (exportRequest.error) {
                return res.json({ reply: exportRequest.error });
            }

            return res.json({
                reply: `Export ${exportRequest.form.title} as ${exportRequest.format.toUpperCase()}.\n\nUse the download button below.`,
                downloads: [{
                    formId: exportRequest.form.id,
                    format: exportRequest.format,
                    url: `/api/export/${exportRequest.form.id}?format=${exportRequest.format}`
                }]
            });
        }

        if (
            interpretedIntent?.intent === "CHANGE_REQUEST" ||
            WRITE_COMMAND_START.test(message) ||
            /\bswaps?\b/i.test(message)
        ) {
            return res.json({
                reply: "I can only answer questions and export schedules for now. " +
                    "Please make changes (forms, frozen dates, assignments, swaps) in the ChurchBuddy admin screens."
            });
        }

        // ------------------------------------
        // DUPLICATE NAME QUESTIONS
        // ------------------------------------

        if (
            interpretedIntent?.intent === "GET_DUPLICATE_NAMES" ||
            /\b(duplicate|same name|same first name|names are repeated|common first names|share a first name)\b/i.test(message)
        ) {
            return res.json({ reply: buildDuplicateNamesReply(allLectors) });
        }

        // ------------------------------------
        // MATCH A LECTOR (before any count logic)
        // ------------------------------------

        const followUp = FOLLOW_UP_CUES.test(message);

        // Establish lector identity from actual conversation text first.
        const messageLectorMatch = findLectorMatches(message, allLectors);

        let historyLectorMatch = null;

        if (!messageLectorMatch && followUp) {
            for (const previous of previousUserMessages) {
                const earlier = findLectorMatches(previous, allLectors, { allowFuzzy: false });

                if (earlier?.lector) {
                    historyLectorMatch = earlier;
                    break;
                }
            }
        }

        const interpretedLectorMatch = interpretedIntent?.lector_name
            ? findLectorMatches(interpretedIntent.lector_name, allLectors, { allowFuzzy: false })
            : null;

        const hasConversationEvidence =
            interpretedLectorMatch?.lector &&
            [messageLectorMatch, historyLectorMatch].some(match =>
                match?.lector &&
                Number(match.lector.id) === Number(interpretedLectorMatch.lector.id)
            );

        let lectorMatch = messageLectorMatch || historyLectorMatch;

        // Accept Llama's name only when the conversation independently supports it.
        if (hasConversationEvidence) {
            lectorMatch = interpretedLectorMatch;
        }

        if (lectorMatch?.ambiguous) {
            const names = lectorMatch.candidates.map(fullNameOf);

            return res.json({
                reply:
                    `I found ${names.length} matching lectors:\n\n` +
                    names.map((name, index) => `${index + 1}. ${name}`).join("\n") +
                    "\n\nWhich lector do you mean? Please provide the full name."
            });
        }

        const matchedLector = lectorMatch?.lector || null;
        const suggestedLector = lectorMatch?.suggestion || null;

        const didYouMean = () => res.json({
            reply: `I couldn't find that name. Did you mean ${fullNameOf(suggestedLector)}? Please ask again with the full name.`
        });

        // ------------------------------------
        // PHONE NUMBER QUESTIONS
        // ------------------------------------

        if (
            interpretedIntent?.intent === "GET_PHONE" ||
            /\b(phone|mobile|contact number|telephone)\b/i.test(message)
        ) {
            if (matchedLector) {
                return res.json({ reply: buildPhoneReply(matchedLector) });
            }

            if (suggestedLector) return didYouMean();

            return res.json({
                reply: "I couldn't identify the lector. Please provide their full name."
            });
        }

        // ------------------------------------
        // IDENTIFY MONTH, YEAR AND DATE
        // ------------------------------------

        let requestedDate = getRequestedDate(message);

        // Carry forward the most recent explicit date for date-less follow-ups.
        if (!requestedDate && followUp) {
            for (const previous of previousUserMessages) {
                const earlierDate = getRequestedDate(previous);

                if (earlierDate) {
                    requestedDate = earlierDate;
                    break;
                }
            }
        }

        let requestedMonth = requestedDate
            ? requestedDate.month
            : (interpretedIntent?.month || getRequestedMonth(message));

        let requestedYear =
            (requestedDate && requestedDate.year) ||
            interpretedIntent?.year ||
            getRequestedYear(message);

        if (!requestedMonth && followUp) {
            for (const previous of previousUserMessages) {
                const earlierMonth = getRequestedMonth(previous);

                if (earlierMonth) {
                    requestedMonth = earlierMonth;
                    requestedYear = requestedYear || getRequestedYear(previous);
                    break;
                }
            }
        }

        const monthlyIntents = new Set([
            "GET_FORM_INFO",
            "GET_FORM_STATUS",
            "GET_AVAILABILITY",
            "GET_ASSIGNMENTS",
            "GET_NEXT_ASSIGNMENT",
            "GET_ASSIGNMENT_COUNT",
            "GET_RESPONSIBILITY_COUNT",
            "GET_NOT_SUBMITTED",
            "GET_WORKLOAD"
        ]);

        const monthlyIntent =
            monthlyIntents.has(interpretedIntent?.intent) ||
            /\b(available|availability|unavailable|assignment|assignments|assigned|schedule|scheduled|mass|masses|reading|readings|angelus|pof|duties|responsibilities|submitted|submission|submissions|workload|most|least|fewest|next|status|deadline|form)\b/i.test(message) ||
            Boolean(requestedDate);

        let selectedForm = null;
        let availability = [];
        let assignments = [];
        let usedDefaultForm = false;

        if (monthlyIntent) {
            if (requestedMonth) {
                const matchingForms = monthlyForms.filter(form =>
                    Number(form.month) === requestedMonth &&
                    (!requestedYear || Number(form.year) === requestedYear)
                );

                if (matchingForms.length === 0) {
                    const yearText = requestedYear ? ` ${requestedYear}` : "";

                    return res.json({
                        reply: `I couldn't find a monthly form for ${capitalize(monthNames[requestedMonth - 1])}${yearText}.`
                    });
                }

                if (matchingForms.length > 1) {
                    return res.json({
                        reply: `I found more than one ${capitalize(monthNames[requestedMonth - 1])} form. Which year do you mean?`
                    });
                }

                selectedForm = matchingForms[0];
            } else {
                selectedForm = defaultForm(monthlyForms);
                usedDefaultForm = true;

                if (!selectedForm) {
                    return res.json({ reply: "There are no monthly forms yet." });
                }
            }

            [availability, assignments] = await Promise.all([
                getMonthlyAvailability(authorization, selectedForm.id),
                getAssignments(authorization, selectedForm.id)
            ]);
        }

        const formTitle = selectedForm ? selectedForm.title : "Not applicable";

        const send = (text, includeDefaultFormNote = true) => res.json({
            reply: usedDefaultForm && includeDefaultFormNote
                ? `${text}\n\n(You didn't mention a month, so I used ${formTitle}.)`
                : text
        });

        // ------------------------------------
        // DATE-BASED AVAILABILITY OR ASSIGNMENTS
        // ------------------------------------

        if (requestedDate) {
            const dateToCheck = {
                ...requestedDate,
                year: requestedDate.year || selectedForm.year
            };

            if (!isRealDate(dateToCheck.year, dateToCheck.month, dateToCheck.day)) {
                return res.json({ reply: "Please provide a valid calendar date." });
            }

            if (
                Number(selectedForm.month) !== Number(dateToCheck.month) ||
                Number(selectedForm.year) !== Number(dateToCheck.year)
            ) {
                return res.json({
                    reply: `The date you asked about does not match the selected monthly form, ${formTitle}.`
                });
            }

            if (
                interpretedIntent?.intent === "GET_AVAILABILITY" ||
                /\b(available|availability|unavailable)\b/i.test(message)
            ) {
                const result = getLectorsAvailableOnDate(dateToCheck, availability, activeLectors);

                const dateLabel =
                    `${result.weekday}, ${prettyDate(dateToCheck)}`;

                if (matchedLector) {
                    const name = fullNameOf(matchedLector);
                    const hit = result.lectors.find(item => Number(item.lectorId) === Number(matchedLector.id));

                    if (hit) {
                        return send(
                            `Yes. According to ${name}'s submitted availability, they can serve on ${dateLabel}. ` +
                            `Preferred timing: ${hit.preferredTiming}. Responsibilities: ${hit.responsibilities.join(", ") || "not specified"}.`
                        );
                    }

                    const submitted = availability.some(record =>
                        Number(record.lector_id) === Number(matchedLector.id)
                    );

                    return send(
                        submitted
                            ? `No. ${name}'s submitted availability does not cover ${dateLabel}.`
                            : `${name} has not submitted availability for ${formTitle}.`
                    );
                }

                if (result.lectors.length === 0) {
                    return send(`No lectors have submitted availability matching ${dateLabel}.`);
                }

                const rows = result.lectors.map(item =>
                    `| ${item.name} | ${item.preferredTiming} | ${item.responsibilities.join(", ")} |`
                );

                return send(
                    `Lectors available according to their submitted availability for ${dateLabel}:\n\n` +
                    `| Lector | Preferred timing | Responsibilities |\n` +
                    `|---|---|---|\n` +
                    rows.join("\n")
                );
            }

            return send(
                buildDailyAssignmentReply(dateToCheck, assignments, allLectors, matchedLector, interpretedIntent?.responsibility)
            );
        }

        // ------------------------------------
        // FORM LINK / DETAILS ("give me jan 2027 form", "jan form ka link")
        // ------------------------------------

        if (
            selectedForm &&
            (
                interpretedIntent?.intent === "GET_FORM_INFO" ||
                (
                    /\bform\b/i.test(message) &&
                    (
                /\b(link|url)\b/i.test(message) ||
                /\b(give|show|send|share|get|need|want|dikhao|batao|bhejo|chahiye|dena)\b/i.test(message)
                    )
                )
            ) &&
            !/\b(status|open|closed|deadline)\b/i.test(message)
        ) {
            return send(buildFormInfoReply(selectedForm));
        }

        // ------------------------------------
        // FORM STATUS
        // ------------------------------------

        if (
            selectedForm &&
            (
                interpretedIntent?.intent === "GET_FORM_STATUS" ||
                (
                    /\bform\b/i.test(message) &&
                    /\b(status|open|closed|deadline)\b/i.test(message)
                )
            )
        ) {
            return send(buildFormStatusReply(selectedForm));
        }

        // ------------------------------------
        // LECTOR-SPECIFIC QUESTIONS
        // ------------------------------------

        const asksCount =
            ["GET_ASSIGNMENT_COUNT", "GET_RESPONSIBILITY_COUNT"].includes(interpretedIntent?.intent) ||
            /\b(how many|count|number of|total)\b/i.test(message);

        const mentionsSpecificResponsibility =
            /\b(reading|readings|angelus|pof|prayer of the faithful|responsibilit(?:y|ies))\b/i.test(message);

        const asksAssignmentCount =
            interpretedIntent?.intent === "GET_ASSIGNMENT_COUNT" ||
            (
                asksCount &&
                !mentionsSpecificResponsibility &&
                /\b(assignments?|duties|masses|mass)\b/i.test(message)
            );

        const asksResponsibilityCount =
            interpretedIntent?.intent === "GET_RESPONSIBILITY_COUNT" ||
            (
                interpretedIntent?.intent !== "GET_ASSIGNMENT_COUNT" &&
                asksCount &&
                mentionsSpecificResponsibility
            );

        const asksNext =
            interpretedIntent?.intent === "GET_NEXT_ASSIGNMENT" ||
            (/\bnext\b/i.test(message) && /\b(mass|assignment|turn|duty)\b/i.test(message));

        const asksLectorAssignments =
            interpretedIntent?.intent === "GET_ASSIGNMENTS" ||
            /\b(assignment|assignments|assigned|scheduled)\b/i.test(message);

        const asksLectorAvailability =
            interpretedIntent?.intent === "GET_AVAILABILITY" ||
            /\b(availability|available|unavailable)\b/i.test(message);

        const lectorIntent =
            asksResponsibilityCount || asksNext || asksLectorAssignments || asksLectorAvailability;

        if (!matchedLector && suggestedLector && lectorIntent) {
            return didYouMean();
        }

        if (matchedLector) {
            const matchedAvailability = availability.filter(record =>
                Number(record.lector_id) === Number(matchedLector.id)
            );

            if (asksAssignmentCount) {
                const total = assignments.filter(record =>
                    Number(record.lector_id) === Number(matchedLector.id)
                ).length;

                return send(
                    `${fullNameOf(matchedLector)} has ${total} assignments for ${formTitle}.`
                );
            }

            if (asksResponsibilityCount) {
                return send(buildResponsibilityCountReply(
                    matchedLector,
                    assignments,
                    formTitle,
                    interpretedIntent?.responsibility
                ));
            }

            if (asksNext) {
                return send(buildNextAssignmentReply(matchedLector, assignments, formTitle));
            }

            if (asksLectorAssignments) {
                return send(buildAssignmentReply(matchedLector, assignments, formTitle));
            }

            if (asksLectorAvailability) {
                return send(buildAvailabilityReply(matchedLector, matchedAvailability, formTitle));
            }
        }

        // ------------------------------------
        // GLOBAL COUNTS (only when no lector is involved)
        // ------------------------------------

        if (!matchedLector && (asksCount || asksAssignmentCount)) {
            if (/\b(availability|submissions?)\b/i.test(message)) {
                return send(`There are ${availability.length} availability submissions for ${formTitle}.`);
            }

            if (
                interpretedIntent?.intent === "GET_ASSIGNMENT_COUNT" ||
                /\bassignments\b/i.test(message)
            ) {
                return send(`There are ${assignments.length} assignments for ${formTitle}.`);
            }

            if (/\b(lectors|readers)\b/i.test(message) && !monthlyIntent) {
                return res.json({
                    reply: `There are ${allLectors.length} lector records in ChurchBuddy (${activeLectors.length} active).`
                });
            }
        }

        // ------------------------------------
        // TOTAL LECTOR COUNT
        // ------------------------------------

        if (
            interpretedIntent?.intent === "GET_LECTOR_COUNT" ||
            (
                !monthlyIntent &&
                /\b(how many|count|number of|total)\b/i.test(message) &&
                /\b(lectors|readers)\b/i.test(message)
            )
        ) {
            return res.json({
                reply: `There are ${allLectors.length} lector records in ChurchBuddy (${activeLectors.length} active).`
            });
        }

        // ------------------------------------
        // WHO HAS NOT SUBMITTED
        // ------------------------------------

        if (
            selectedForm &&
            (
                interpretedIntent?.intent === "GET_NOT_SUBMITTED" ||
                (
                    /\b(not|n't|yet to|haven't|hasn't|pending|missing|without)\b/i.test(message) &&
                    /\b(submitted|submit|submission|submissions|filled|availability)\b/i.test(message)
                )
            )
        ) {
            return send(buildNotSubmittedReply(activeLectors, availability, formTitle));
        }

        // ------------------------------------
        // WORKLOAD / FAIRNESS
        // ------------------------------------

        if (
            selectedForm &&
            (
                interpretedIntent?.intent === "GET_WORKLOAD" ||
                /\b(most|least|fewest|workload|fair|fairness|busiest|distribution)\b/i.test(message)
            )
        ) {
            return send(buildWorkloadReply(activeLectors, assignments, formTitle));
        }

        // ------------------------------------
        // CLARIFY AMBIGUOUS REQUESTS
        // ------------------------------------

        if (interpretedIntent?.intent === "CLARIFY") {
            return res.json({
                reply: "Could you clarify what you'd like to know? Please include the lector's full name, the month or date, and the type of information if applicable."
            });
        }

        // ------------------------------------
        // AI FALLBACK
        // ------------------------------------

        const matchedAvailability = matchedLector
            ? availability.filter(record => Number(record.lector_id) === Number(matchedLector.id))
            : [];

        const isGeneralQuestion = interpretedIntent?.intent === "GENERAL";

        const context = isGeneralQuestion
            ? {}
            : buildAiContext({
                activeLectors,
                matchedLector,
                matchedAvailability,
                selectedForm,
                availability,
                assignments,
                monthlyForms
            });

        const aiHistory = isGeneralQuestion ? [] : history;

        try {
            const aiReply = await askOllama(context, message, aiHistory);
            return send(aiReply, !isGeneralQuestion);

        } catch (error) {
            console.error("Ollama error:", error.code || error.message);

            const down = error.code === "ECONNREFUSED" || error.code === "ENOTFOUND";
            const slow = error.code === "ECONNABORTED";

            return res.status(503).json({
                error: down
                    ? "The AI model is not running. Please start Ollama and try again."
                    : slow
                        ? "The AI model took too long to answer. Please try a simpler question."
                        : "AI service unavailable."
            });
        }

    } catch (error) {
        console.error("Chat error:", error.response?.data || error.message);

        if (error.response?.status === 401) {
            return res.status(401).json({ error: "Invalid or expired admin token." });
        }

        return res.status(500).json({ error: "Unable to process your request." });
    }
});

app.get("/api/test-active-lectors", requireAdmin, async (req, res) => {
    try {
        const lectors = await getLectors(req.adminAuthorization);
        const activeLectors = lectors.filter(isActive);

        res.json(activeLectors.map(lector => ({
            id: lector.id,
            first_name: lector.first_name,
            last_name: lector.last_name
        })));
    } catch (error) {
        console.error("Active lector test error:", error.message);
        res.status(500).json({ error: "Unable to retrieve active lectors." });
    }
});


app.post("/api/availability/extract", requireAdmin, (req, res, next) => {
    uploadAvailabilityFile(req, res, error => {
        if (error) {
            const tooLarge = error.code === "LIMIT_FILE_SIZE";
            return res.status(tooLarge ? 413 : 400).json({
                error: tooLarge
                    ? "The uploaded file exceeds the 10 MB limit."
                    : error.message || "Unable to accept this file."
            });
        }
        next();
    });
}, async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: "Please select a file to upload." });
        }

        const monthlyFormId = Number(req.body.monthlyFormId);

        if (!Number.isInteger(monthlyFormId) || monthlyFormId < 1) {
            return res.status(400).json({ error: "A valid monthly form ID is required." });
        }

        const fileType = detectFileType(req.file.buffer);

        const expectedMime = {
            image: req.file.mimetype.startsWith("image/"),
            pdf: req.file.mimetype === "application/pdf",
            xlsx: req.file.mimetype ===
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        };

        if (!expectedMime[fileType]) {
            return res.status(400).json({
                error: "The file content does not match its declared file type."
            });
        }

        const authorization = req.adminAuthorization;

        const [monthlyForms, lectors] = await Promise.all([
            getMonthlyForms(authorization),
            getLectors(authorization)
        ]);

        const form = monthlyForms.find(item => Number(item.id) === monthlyFormId);

        if (!form) {
            return res.status(404).json({ error: "Monthly form not found." });
        }

        const month = Number(form.month);
        const year = Number(form.year);

        if (
            !Number.isInteger(month) || month < 1 || month > 12 ||
            !Number.isInteger(year) || year < 2000 || year > 2100
        ) {
            return res.status(422).json({
                error: "The selected monthly form has an invalid month or year."
            });
        }

        const extraction = await extractFileText(req.file.buffer, fileType);

        if (!extraction.text || !extraction.text.trim()) {
            return res.status(422).json({
                error: "No readable availability text was found in this file."
            });
        }

        const activeLectors = lectors.filter(isActive);

        const parsedEntries = parseAvailabilityImageText(
            extraction.text,
            { lectors: activeLectors, year }
        );

        if (!parsedEntries.length) {
            return res.status(422).json({
                error: "No numbered lector entries were found. Check the file and try again."
            });
        }

        const preview = createAvailabilitySubmissionPreview(parsedEntries, {
            monthlyFormId,
            month,
            year
        });

        return res.json({
            saved: false,
            message: "Extraction and preview completed. No availability was submitted.",
            file: {
                type: fileType,
                engine: extraction.engine,
                pageCount: extraction.pageCount ?? null,
                recordCount: extraction.recordCount ?? parsedEntries.length,
                characterCount: extraction.text.length
            },
            monthlyForm: {
                id: form.id,
                month,
                year,
                title: form.title || null
            },
            extractedText: extraction.text,
            parsedEntries,
            preview
        });

    } catch (error) {
        console.error("Availability extraction error:", error.message);
        return res.status(422).json({
            error: "The file could not be processed. Check its format and contents."
        });
    }
});

// ====================================================================
// START SERVER

}

module.exports = { registerRoutes };
