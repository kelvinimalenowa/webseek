const mongoose = require('mongoose')
const websiteAuditSchema = require('./website-audit')
const contact = require('../../config/contact')

// One optional contact per saved business. Existing prospects need no migration.
const contactSchema = new mongoose.Schema({
    name: { type:String, trim:true, maxlength:contact.LIMITS.name, default:'', validate:contact.singleLine },
    role: { type:String, trim:true, maxlength:contact.LIMITS.role, default:'', validate:contact.singleLine },
    email: { type:String, trim:true, maxlength:contact.LIMITS.email, default:'', validate:contact.validEmail },
    phone: { type:String, trim:true, maxlength:contact.LIMITS.phone, default:'', validate:contact.validPhone }
}, { _id:false })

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

    contact: { type:contactSchema, default:undefined },

    // Legacy: moved into Activity entries by scripts/migrate-notes.js.
    // Remove once the migration has run on every database.
    notes: {
        type: String,
        default: undefined,
        maxlength: 5000,
        select: false
    },

    // Latest email/call/meeting/other date (YYYY-MM-DD). Recalculated from
    // Activity on every write; notes and stage changes don't count.
    lastContactOn: {
        type: String,
        default: null
    },

    // Estimated project value in whole dollars (step 5). Optional.
    estimatedValue: {
        type: Number,
        min: 0,
        max: 1000000,
        default: null,
        validate: { validator: value => value === null || Number.isInteger(value), message: 'Use whole dollars.' }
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
        screenshot: {
            type: String,
            default: null,
            maxlength: 750000,
            select: false
        },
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

    // Reports/evidence are loaded explicitly only on an individual business page.
    websiteAudit: { type: websiteAuditSchema, default: undefined, select: false },
    auditRun: {
        type: new mongoose.Schema({ token: { type: String, required: true, maxlength: 100 }, expiresAt: { type: Date, required: true } }, { _id: false }),
        default: undefined, select: false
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
