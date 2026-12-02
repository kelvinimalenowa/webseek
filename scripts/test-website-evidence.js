const collectWebsiteEvidence = require('../config/website-evidence')

const website = process.argv[2]
if (!website || process.argv.length !== 3) {
    console.error('Usage: node scripts/test-website-evidence.js https://example.com')
    process.exitCode = 1
    return
}

console.log('Collecting real HTML evidence from one public page. No AI, PageSpeed, or database calls are made.')
collectWebsiteEvidence(website)
    .then(evidence => console.log(JSON.stringify(evidence, null, 2)))
    .catch(error => {
        console.error(`${error.code || 'EVIDENCE_FETCH_FAILED'}: ${error.message}`)
        console.error('No evidence was collected. This does not establish a problem with the website for visitors.')
        process.exitCode = 1
    })
