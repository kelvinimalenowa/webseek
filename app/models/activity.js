const mongoose = require('mongoose')

const activitySchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },

    prospect: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Prospect',
        required: true
    },

    method: {
        type: String,
        enum: ['email', 'phone', 'meeting', 'other'],
        required: true
    },

    occurredOn: {
        type: String,
        required: true,
        validate: {
            validator(value) {
                if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
                const date = new Date(`${value}T12:00:00.000Z`)
                return Number.isFinite(date.getTime()) &&
                    date.toISOString().slice(0, 10) === value
            },
            message: 'Choose a valid date in YYYY-MM-DD format.'
        }
    },

    summary: {
        type: String,
        required: true,
        trim: true,
        maxlength: 2000
    }
}, {
    timestamps: true
})

activitySchema.index({ user: 1, prospect: 1, occurredOn: -1, createdAt: -1 })

module.exports = mongoose.model('Activity', activitySchema)
