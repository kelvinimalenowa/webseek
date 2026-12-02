const mongoose = require('mongoose')
const { isCalendarDate } = require('../../config/crm-dates')

const taskSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    prospect: { type: mongoose.Schema.Types.ObjectId, ref: 'Prospect', required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    dueOn: {
        type: String, required: true,
        validate: { validator: isCalendarDate, message: 'Choose a valid follow-up date.' }
    },
    completedAt: { type: Date, default: null }
}, { timestamps: true })

taskSchema.index({ user: 1, prospect: 1, completedAt: 1, dueOn: 1 })
taskSchema.index({ user: 1, completedAt: 1, dueOn: 1 })
module.exports = mongoose.model('Task', taskSchema)
