// Embedded in a Prospect: this is a schema, not a separate collection.
const mongoose = require('mongoose')
const categories = ['messaging', 'trust', 'conversion', 'seo', 'performance', 'accessibility']
const text = max => ({ type: String, required: true, maxlength: max })
const list = (type, max, min = 0) => ({
    type: [type], default: undefined, required: true,
    validate: { validator: value => Array.isArray(value) && value.length >= min && value.length <= max, message: 'Invalid audit list length.' }
})
const refs = min => ({
    ...list({ type: String, match: /^F\d+$/ }, 4, min),
    validate: { validator: value => Array.isArray(value) && value.length >= min && value.length <= 4 && new Set(value).size === value.length, message: 'Invalid evidence references.' }
})
const category = { type: String, enum: categories, required: true }
const section = new mongoose.Schema({
    category, status: { type: String, enum: ['working', 'opportunity', 'mixed', 'not_assessed'], required: true },
    observation: text(1200), assessment: text(1200), evidenceIds: refs(0)
}, { _id: false })
const strength = new mongoose.Schema({ category, finding: text(1200), evidenceIds: refs(1) }, { _id: false })
const priority = new mongoose.Schema({
    category, title: text(160), finding: text(1200), evidenceIds: refs(1),
    whyItMatters: text(1200), recommendation: text(1200)
}, { _id: false })
const report = new mongoose.Schema({
    version: { type: Number, enum: [2], required: true }, summary: text(1200),
    limitations: list(text(600), 5), reviewWarnings: list(text(1500), 12),
    sections: {
        ...list(section, 6, 6),
        validate: { validator: value => Array.isArray(value) && value.length === 6 && new Set(value.map(item => item.category)).size === 6, message: 'All six audit categories are required.' }
    },
    strengths: list(strength, 3), topPriorities: list(priority, 3)
}, { _id: false })
const fact = new mongoose.Schema({ id: { ...text(20), match: /^F\d+$/ }, text: text(1500) }, { _id: false })

module.exports = new mongoose.Schema({
    generatedAt: { type: Date, required: true }, collectedAt: { type: Date, required: true },
    requestedWebsite: text(2048), website: text(2048), model: text(200),
    pageSpeedRequested: { type: Boolean, required: true },
    technicalAvailable: {
        mobile: { type: Boolean, required: true }, desktop: { type: Boolean, required: true }
    },
    warnings: list(text(1500), 10),
    facts: {
        ...list(fact, 32, 1),
        validate: { validator: value => Array.isArray(value) && value.length >= 1 && value.length <= 32 &&
            new Set(value.map(item => item.id)).size === value.length && value.reduce((sum, item) => sum + item.text.length, 0) <= 32000,
        message: 'Invalid saved evidence.' }
    },
    report: { type: report, required: true }
}, { _id: false })
