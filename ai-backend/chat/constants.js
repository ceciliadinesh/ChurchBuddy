const FOLLOW_UP_CUES =
    /\b(he|she|him|her|his|hers|they|their|them|same)\b|^\s*(and|also|what about|how about)\b/i;

// Changes are not performed through chat; chat is read-only.
const WRITE_COMMAND_START =
    /^(?:(?:please|pls|kindly|can you|could you|go ahead and)\s+)*(close|lock|open|reopen|freeze|unfreeze|assign|auto[-\s]?assign|approve|reject|swap|delete|remove|change|update|add)\b/i;

module.exports = {
    FOLLOW_UP_CUES,
    WRITE_COMMAND_START
};
