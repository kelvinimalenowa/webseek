const mongoose = require('mongoose')
const { isCalendarDate } = require('../../config/crm-dates')

// One timeline model. Notes, outreach and stage changes share it so the
// prospect page can show a single feed. `phone` is labelled "Call" in the UI.
const METHODS = ['note', 'email', 'phone', 'meeting', 'other', 'stage']
const CONTACT_METHODS = ['email', 'phone', 'meeting', 'other']
const STAGES = ['new', 'contacted', 'interested', 'won', 'lost']
function isStage() { return this.method === 'stage' }

const activitySchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    prospect: { type: mongoose.Schema.Types.ObjectId, ref: 'Prospect', required: true },
    method: { type: String, enum: METHODS, required: true },
    occurredOn: {
        type: String, required: true,
        validate: { validator: isCalendarDate, message: 'Choose a valid date in YYYY-MM-DD format.' }
    },
    summary: {
        type: String, trim: true, maxlength: 5000, default: '',
        required: [function () { return !isStage.call(this) }, 'Add a summary.']
    },
    fromStage: { type: String, enum: STAGES, required: isStage },
    toStage: { type: String, enum: STAGES, required: isStage },
    importedFrom: { type: String, enum: ['notes'] }
}, {
    timestamps: true
})

activitySchema.index({ user: 1, prospect: 1, occurredOn: -1, createdAt: -1 })

module.exports = mongoose.model('Activity', activitySchema)
module.exports.METHODS = METHODS
module.exports.CONTACT_METHODS = CONTACT_METHODS
module.exports.STAGES = STAGES
