const mongoose = require('mongoose')

const userSchema = new mongoose.Schema({
    email: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true
    },

    password: {
        type: String,
        required: true
    },

    firstName: {
        type: String,
        required: true,
        trim: true
    },

    lastName: {
        type: String,
        required: true,
        trim: true
    },

    createdAt: {
        type: Date,
        default: Date.now
    },

    // Set only on "Try the demo" visitor accounts, which are deleted after this.
    demoExpiresAt: {
        type: Date,
        default: undefined
    }
})

module.exports = mongoose.model('User', userSchema)
