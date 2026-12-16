const axios = require("axios");

const { FASTAPI_URL } = require("../config");
const { cached } = require("./cache");

function fastapi(authorization) {
    return axios.create({
        baseURL: FASTAPI_URL,
        timeout: 15000,
        headers: { Authorization: authorization }
    });
}

async function getMonthlyForms(authorization) {
    return cached("forms", 60 * 1000, async () => {
        const response = await fastapi(authorization).get("/monthly-forms/");
        return response.data;
    });
}

async function getLectors(authorization) {
    return cached("lectors", 60 * 1000, async () => {
        const response = await fastapi(authorization).get("/lectors/");
        return response.data;
    });
}

async function getMonthlyAvailability(authorization, formId) {
    const response = await fastapi(authorization)
        .get(`/availability/monthly-form/${formId}`);
    return response.data;
}

async function getAssignments(authorization, formId) {
    const response = await fastapi(authorization)
        .get(`/assignments/${formId}`);
    return response.data;
}

async function previewMonthlyAssignments(authorization, formId, parsed) {
    const response = await fastapi(authorization).post(
        `/assignments/auto-assign/${formId}`,
        null,
        {
            params: {
                allow_unavailable: false,
                preview_only: true,
                preview_frozen_time_slots: JSON.stringify(
                    (parsed.frozen_time_slots || []).map(slot => ({
                        date: slot.date,
                        time: slot.time
                    }))
                ),
                preview_whole_day_dates: JSON.stringify(
                    parsed.whole_day_frozen_dates || []
                )
            }
        }
    );

    return response.data;
}

async function getMassSlots(authorization) {
    const response = await fastapi(authorization).get("/mass-slots/");
    return response.data;
}

async function getFrozenDates(authorization, formId) {
    const response = await fastapi(authorization)
        .get(`/frozen-dates/${formId}`);
    return response.data;
}

async function getSundaySlots(authorization, formId) {
    const response = await fastapi(authorization)
        .get(`/sunday-slots/${formId}`);
    return response.data;
}

module.exports = {
    fastapi,
    getMonthlyForms,
    getLectors,
    getMonthlyAvailability,
    getAssignments,
    previewMonthlyAssignments,
    getMassSlots,
    getFrozenDates,
    getSundaySlots
};
