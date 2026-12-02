// Creates the demo login if needed and refills it with fresh sample data.
// Only the demo user's prospects, activities and follow-ups are replaced.
//   node scripts/reset-demo.js
// The password comes from DEMO_PASSWORD in .env.
require('dotenv').config({ quiet: true })
const mongoose = require('mongoose')
const bcrypt = require('bcrypt')
const User = require('../app/models/user')
const { seedDemoAccount, DEMO_EMAIL, DEMO_NAME } = require('../app/demo')

async function main() {
    const password = process.env.DEMO_PASSWORD
    if (!password || password.length < 8) throw new Error('Add DEMO_PASSWORD (8+ characters) to .env first.')
    await mongoose.connect(process.env.MONGO_URI)

    const hash = await bcrypt.hash(password, 12)
    const user = await User.findOneAndUpdate(
        { email: DEMO_EMAIL },
        { $set: { password: hash, ...DEMO_NAME }, $setOnInsert: { email: DEMO_EMAIL } },
        { upsert: true, returnDocument: 'after' }
    )
    const count = await seedDemoAccount(user._id)
    console.log(`Demo account ready: ${DEMO_EMAIL} with ${count} sample prospects.`)
}

main()
    .catch(err => { console.error(err.message); process.exitCode = 1 })
    .finally(() => mongoose.disconnect())
