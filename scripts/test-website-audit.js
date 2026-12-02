const path = require('node:path')
require('dotenv').config({
    path: process.env.WEBSEEK_ENV_FILE || path.join(__dirname, '..', '.env'),
    quiet: true
})
const runWebsiteAudit = require('../config/website-audit')

const [websiteUrl, businessName, option] = process.argv.slice(2)
if (!websiteUrl || !businessName || process.argv.length > 5 || (option && option !== '--content-only')) {
    console.error('Usage: node scripts/test-website-audit.js "https://business-website.com/" "Business name" [--content-only]')
    process.exitCode = 1
    return
}

const includePageSpeed = option !== '--content-only'
console.log(`Running a real website audit: one homepage collection, ${includePageSpeed ? 'two PageSpeed calls' : 'no PageSpeed calls'}, and at most one free-model AI request. Nothing is saved to the database.`)
runWebsiteAudit({ websiteUrl, businessName, includePageSpeed, onProgress: message => console.log(message) })
    .then(result => console.log(JSON.stringify(result, null, 2)))
    .catch(error => {
        console.error(error.message)
        console.error('No report was saved. No automatic retry or paid-model fallback was made.')
        process.exitCode = 1
    })