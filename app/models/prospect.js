const mongoose = require('mongoose')

const prospectSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },

    sourceId: {
        type: String,
        required: true,
        trim: true
    },

    name: {
        type: String,
        required: true,
        trim: true
    },

    industry: {
        type: String,
        trim: true
    },

    location: {
        type: String,
        trim: true
    },

    website: {
        type: String,
        default: null,
        trim: true
    },

    notes: {
        type: String,
        default: '',
        maxlength: 5000
    },

    status: {
        type: String,
        enum: ['new', 'contacted', 'interested', 'won', 'lost'],
        default: 'new'
    },

    mobileAnalysis: {
        performance: {
            type: Number,
            min: 0,
            max: 100,
            default: null
        },
        seo: {
            type: Number,
            min: 0,
            max: 100,
            default: null
        },
        accessibility: {
            type: Number,
            min: 0,
            max: 100,
            default: null
        },
        findings: {
            type: [{
                _id: false,
                id: String,
                category: {
                    type: String,
                    enum: ['seo', 'accessibility']
                },
                title: String,
                description: String
            }],
            default: undefined
        },
        analyzedAt: {
            type: Date,
            default: null
        }
    },

    desktopAnalysis: {
        performance: {
            type: Number,
            min: 0,
            max: 100,
            default: null
        },
        seo: {
            type: Number,
            min: 0,
            max: 100,
            default: null
        },
        accessibility: {
            type: Number,
            min: 0,
            max: 100,
            default: null
        },
        findings: {
            type: [{
                _id: false,
                id: String,
                category: {
                    type: String,
                    enum: ['seo', 'accessibility']
                },
                title: String,
                description: String
            }],
            default: undefined
        },
        analyzedAt: {
            type: Date,
            default: null
        }
    },

    createdAt: {
        type: Date,
        default: Date.now
    }
})

prospectSchema.index(
    { user: 1, sourceId: 1 },
    { unique: true }
)

module.exports = mongoose.model('Prospect', prospectSchema)