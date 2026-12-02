// Moves each prospect's legacy notes into a "note" timeline entry and fills
// in lastContactOn. Dry run by default; pass --apply to write.
//   node scripts/migrate-notes.js
//   node scripts/migrate-notes.js --apply
require('dotenv').config()
const mongoose = require('mongoose')
const Prospect = require('../app/models/prospect')
const crm = require('../app/crm')

async function main() {
    const apply = process.argv.includes('--apply')
    if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set.')
    await mongoose.connect(process.env.MONGO_URI)

    const withNotes = await Prospect.find({ notes: { $exists: true } }).select('+notes user').lean()
    const toImport = withNotes.filter(p => typeof p.notes === 'string' && p.notes.trim())
    const all = await Prospect.find({}).select('_id user lastContactOn').lean()
    console.log(`Prospects: ${all.length}`)
    console.log(`Notes to import as timeline entries: ${toImport.length}`)
    console.log(`Empty notes fields to clear: ${withNotes.length - toImport.length}`)

    if (!apply) {
        console.log('\nDry run. Nothing was changed. Run again with --apply to write.')
        return
    }

    let imported = 0
    for (const prospect of withNotes) {
        if (await crm.migrateProspectNotes(prospect._id, prospect.user)) imported++
    }
    let changed = 0
    for (const prospect of all) {
        await crm.inTransaction(session => crm.refreshLastContact(prospect._id, prospect.user, session))
        const after = await Prospect.findById(prospect._id).select('lastContactOn').lean()
        if ((after?.lastContactOn || null) !== (prospect.lastContactOn || null)) changed++
    }
    const left = await Prospect.countDocuments({ notes: { $exists: true } })
    console.log(`\nImported notes: ${imported}`)
    console.log(`lastContactOn changed: ${changed}`)
    console.log(`Prospects still holding a notes field: ${left}`)
}

main()
    .catch(error => { console.error(error.message); process.exitCode = 1 })
    .finally(() => mongoose.disconnect())
