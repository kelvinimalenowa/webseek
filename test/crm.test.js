const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const mongoose = require('mongoose')
const ejs = require('ejs')
const dates = require('../config/crm-dates')
const contact = require('../config/contact')
const outreach = require('../config/outreach')
const money = require('../config/money')
const ActivityModel = require('../app/models/activity')
const TaskModel = require('../app/models/task')
const root = path.resolve(__dirname, '..')
const userA = '600000000000000000000001', userB = '600000000000000000000002'
const prospectA = '610000000000000000000001', prospectB = '610000000000000000000002'

function fixture() {
    let counter = 1
    const db = {
        users: [{ _id: userA, firstName: 'Sample', lastName: 'Sender' }, { _id: userB, firstName: 'Private', lastName: 'User' }],
        prospects: [{ _id: prospectA, user: userA, name: 'Sample <Bakery>', status: 'new', website: 'https://example.com', notes: '<research>', createdAt: new Date('2026-03-10T15:00:00Z'), mobileAnalysis: null, desktopAnalysis: null }, { _id: prospectB, user: userB, name: 'Private business' }],
        activities: [], tasks: []
    }
    const equal = (a, b) => String(a) === String(b)
    function matches(row, filter) {
        return Object.entries(filter).every(([key, value]) => {
            if (value && typeof value === 'object' && !(value instanceof Date)) {
                if ('$ne' in value) return !equal(row[key], value.$ne)
                if ('$lt' in value) return row[key] < value.$lt
                if ('$gt' in value) return row[key] > value.$gt
                if ('$in' in value) return value.$in.some(option => option === null ? row[key] == null : equal(row[key], option))
                if ('$exists' in value) return (key in row && row[key] !== undefined) === value.$exists
            }
            return equal(row[key], value)
        })
    }
    class Query {
        constructor(value, single = false) { this.value = structuredClone(value); this.single = single }
        select() { return this }
        session() { return this }
        sort(keys) {
            if (Array.isArray(this.value)) this.value.sort((a,b) => {
                for (const [key, order] of Object.entries(keys)) {
                    const av = a[key] instanceof Date ? a[key].getTime() : a[key]
                    const bv = b[key] instanceof Date ? b[key].getTime() : b[key]
                    if (av < bv) return -order
                    if (av > bv) return order
                }
                return 0
            })
            return this
        }
        skip(n) { this.value = this.value.slice(n); return this }
        limit(n) { this.value = this.value.slice(0,n); return this }
        populate(options) {
            this.value.forEach(row => { row.prospect = structuredClone(db.prospects.find(p => equal(p._id,row.prospect) && matches(p,options.match)) || null) })
            return this
        }
        result() { return this.single ? (this.value[0] || null) : this.value }
        lean() { return Promise.resolve(this.result()) }
        then(a,b) { return Promise.resolve(this.result()).then(a,b) }
    }
    function apply(row, update) {
        Object.assign(row, update.$set || {})
        for (const key of Object.keys(update.$unset || {})) delete row[key]
    }
    function model(collection) {
        const insert = values => {
            const row = { _id: `620000000000000000${String(counter++).padStart(6,'0')}`, completedAt:null, createdAt:new Date(Date.now() + counter), ...values }
            db[collection].push(row); return structuredClone(row)
        }
        return {
            find: filter => new Query(db[collection].filter(row => matches(row,filter))),
            findOne: filter => new Query(db[collection].filter(row => matches(row,filter)), true),
            findById: id => new Query(db[collection].filter(row => equal(row._id,id)), true),
            countDocuments: async filter => db[collection].filter(row => matches(row,filter)).length,
            exists: async filter => db[collection].some(row => matches(row,filter)),
            create: async (values, options) => {
                if (Array.isArray(values)) { assert(options?.session); return values.map(insert) }
                return insert(values)
            },
            updateOne: async (filter, update, options) => {
                assert(options?.session)
                const row = db[collection].find(row => matches(row,filter))
                if (!row) return { matchedCount:0, modifiedCount:0 }
                apply(row, update); return { matchedCount:1, modifiedCount:1 }
            },
            findOneAndUpdate: async (filter, update) => {
                const row = db[collection].find(row => matches(row,filter))
                if (!row) return null
                apply(row, update); return structuredClone(row)
            },
            findOneAndDelete: async (filter, options) => {
                assert(options.session)
                const index = db[collection].findIndex(row => matches(row,filter))
                if (index < 0) return null
                return db[collection].splice(index,1)[0]
            },
            deleteMany: async (filter, options) => {
                assert(options.session)
                db[collection] = db[collection].filter(row => !matches(row,filter))
            }
        }
    }
    let sessionEnded = false
    const models = { './models/user':model('users'), './models/prospect':model('prospects'), './models/activity':model('activities'), './models/task':model('tasks') }
    const mongo = {
        isObjectIdOrHexString: mongoose.isObjectIdOrHexString,
        startSession: async () => {
            const session = {
                withTransaction: async callback => {
                    const before = structuredClone(db)
                    try { return await callback() }
                    catch (error) { Object.assign(db,before); throw error }
                },
                endSession: async () => { sessionEnded = true }
            }
            return session
        }
    }
    const module = { exports:{} }
    const dependencies = { 'mongoose':mongo, '../config/crm-dates':dates, '../config/contact':contact, '../config/outreach':outreach, '../config/money':money, ...models }
    vm.runInNewContext(fs.readFileSync(path.join(root,'app/crm.js'),'utf8'), {
        module, exports:module.exports, URL, URLSearchParams, Date, Promise, Number, Math, Error,
        require: name => { assert(name in dependencies, name); return dependencies[name] }
    })
    const crm = module.exports
    const handlers = {}
    crm.registerRoutes({ post:(url,fn) => { handlers[url]=fn } }, value => value)
    function req(body={}, id=prospectA, user=userA) { return { params:{id},session:{userId:user},body,query:{} } }
    function res() { return { code:200,status(n){this.code=n;return this},send(message){this.message=message;return this},redirect(...args){this.redirect=args;return this},render(name,data){this.view=name;this.data=data;return this} } }
    async function call(url, request) { const response=res();await handlers[url](request,response);return response }
    async function page(query={}) { const request=req();Object.assign(request.query,query);const response=res();await crm.renderBusiness(request,response,{formatFindingText:s=>s});return response }
    return {db,models,crm,req,res,call,page,sessionEnded:()=>sessionEnded}
}

const views = {views:[path.join(root,'views')]}
const entry = (values={}) => ({method:'email',occurredOn:dates.today(),summary:'Sent intro',...values})

test('date-only values reject rollover dates and use Eastern calendar boundaries', () => {
    assert(dates.isCalendarDate('2028-02-29'))
    for(const value of ['2026-02-29','2026-04-31','2026-13-01','2026-1-01','bad',{},['2026-01-01']]) assert(!dates.isCalendarDate(value))
    assert.equal(dates.today(new Date('2026-12-01T02:00:00Z')),'2026-11-30')
    assert.equal(dates.today(new Date('2026-07-01T03:00:00Z')),'2026-06-30')
    assert.equal(dates.formatDate('2026-11-30'),'Nov 30, 2026')
    assert.equal(dates.dueState('2026-11-29','2026-11-30'),'overdue')
    assert.equal(dates.dueState('2026-11-30','2026-11-30'),'today')
    assert.equal(dates.dueState('2026-12-01','2026-11-30'),'upcoming')
})

test('models validate owners, methods, dates, and bounded content without connecting to MongoDB', async () => {
    const activity = new ActivityModel({user:userA,prospect:prospectA,method:'email',occurredOn:'2026-11-30',summary:'Hello'})
    await activity.validate()
    await assert.rejects(new ActivityModel({method:'spam',occurredOn:'2026-02-30',summary:''}).validate())
    await assert.rejects(new ActivityModel({user:userA,prospect:prospectA,method:'email',occurredOn:'2026-11-30',summary:'x'.repeat(5001)}).validate())
    await new ActivityModel({user:userA,prospect:prospectA,method:'note',occurredOn:'2026-11-30',summary:'x'.repeat(5000)}).validate()
    await new ActivityModel({user:userA,prospect:prospectA,method:'stage',occurredOn:'2026-11-30',fromStage:'new',toStage:'contacted'}).validate()
    await assert.rejects(new ActivityModel({user:userA,prospect:prospectA,method:'stage',occurredOn:'2026-11-30'}).validate())
    await assert.rejects(new ActivityModel({user:userA,prospect:prospectA,method:'note',occurredOn:'2026-11-30',summary:''}).validate())
    await new TaskModel({user:userA,prospect:prospectA,title:'Check in',dueOn:'2026-12-01'}).validate()
    await assert.rejects(new TaskModel({user:userA,prospect:prospectA,title:'x'.repeat(201),dueOn:'bad'}).validate())
})


test('notes migrate into one note entry dated the day the prospect was saved, once', async () => {
    const f=fixture()
    assert.equal(await f.crm.migrateProspectNotes(prospectA,userA),true)
    assert.equal(f.db.activities.length,1)
    const note=f.db.activities[0]
    assert.equal(note.method,'note');assert.equal(note.summary,'<research>');assert.equal(note.occurredOn,'2026-03-10');assert.equal(note.importedFrom,'notes')
    assert(!('notes' in f.db.prospects[0]))
    assert.equal(await f.crm.migrateProspectNotes(prospectA,userA),false);assert.equal(f.db.activities.length,1)
    // Another user can't trigger a migration of someone else's prospect.
    f.db.prospects[1].notes='Private';assert.equal(await f.crm.migrateProspectNotes(prospectB,userA),false);assert.equal(f.db.prospects[1].notes,'Private')
    // Empty notes are cleared without creating an entry.
    const g=fixture();g.db.prospects[0].notes='   ';assert.equal(await g.crm.migrateProspectNotes(prospectA,userA),false)
    assert.equal(g.db.activities.length,0);assert(!('notes' in g.db.prospects[0]))
    // A failed write leaves the notes in place.
    const h=fixture();h.models['./models/prospect'].updateOne=async()=>{throw Error('write failed')}
    await assert.rejects(()=>h.crm.migrateProspectNotes(prospectA,userA));assert.equal(h.db.prospects[0].notes,'<research>');assert.equal(h.db.activities.length,0)
})

test('viewing the page migrates notes and shows them in the feed', async () => {
    const f=fixture()
    const response=await f.page()
    assert.equal(response.data.businessView,'overview')
    assert.equal((await f.page({editActivity:undefined,show:'40'})).data.businessView,'timeline')
    assert.equal((await f.page({view:'crm'})).data.businessView,'timeline')
    assert.equal((await f.page({auditNotice:'saved'})).data.businessView,'audit')
    assert.equal(response.data.crm.feed.length,1);assert.equal(response.data.crm.feed[0].record.importedFrom,'notes')
})

test('stage changes log one entry, and a repeat submit logs none', async () => {
    const f=fixture()
    let response=await f.call('/prospects/:id/status',f.req({status:'contacted'}))
    assert.equal(response.redirect[0],303);assert.equal(f.db.prospects[0].status,'contacted')
    const stages=()=>f.db.activities.filter(a=>a.method==='stage')
    assert.equal(stages().length,1);assert.equal(stages()[0].fromStage,'new');assert.equal(stages()[0].toStage,'contacted')
    response=await f.call('/prospects/:id/status',f.req({status:'contacted'}))
    assert.equal(response.redirect[0],303);assert.equal(stages().length,1)
    response=await f.call('/prospects/:id/status',f.req({status:'bogus'}));assert.equal(response.code,400)
    response=await f.call('/prospects/:id/status',f.req({status:'won'},prospectB));assert.equal(response.code,404);assert.equal(stages().length,1)
    // Legacy prospects without a status count as New.
    const g=fixture();delete g.db.prospects[0].status
    await g.call('/prospects/:id/status',g.req({status:'interested'}))
    assert.equal(g.db.prospects[0].status,'interested');assert.equal(g.db.activities.find(a=>a.method==='stage').fromStage,'new')
})

test('the composer saves an entry, follow-up and stage move together, or nothing', async () => {
    const f=fixture();await f.crm.migrateProspectNotes(prospectA,userA)
    let response=await f.call('/prospects/:id/activities',f.req(entry({summary:'  Sent <proposal>  ',followUpTitle:'Call back',followUpDueOn:'2099-01-01',stage:'contacted',user:userB,prospect:prospectB})))
    assert.equal(response.redirect[0],303)
    const email=f.db.activities.find(a=>a.method==='email')
    assert.equal(email.summary,'Sent <proposal>');assert.equal(email.user,userA);assert.equal(email.prospect,prospectA)
    assert.equal(f.db.tasks.length,1);assert.equal(f.db.tasks[0].title,'Call back');assert.equal(f.db.tasks[0].completedAt,null)
    assert.equal(f.db.prospects[0].status,'contacted');assert.equal(f.db.prospects[0].lastContactOn,dates.today())
    // The stage entry sorts above the entry that caused it.
    const feed=(await f.page()).data.crm.feed
    assert.equal(feed[0].kind,'stage');assert.equal(feed[1].record.method,'email')

    // Invalid follow-up: nothing is saved, and the text comes back.
    const before=structuredClone(f.db)
    response=await f.call('/prospects/:id/activities',f.req(entry({summary:'Keep my text',followUpTitle:'Half filled',stage:'won'})))
    assert.equal(response.code,400);assert.equal(response.data.crm.entryValues.summary,'Keep my text');assert.equal(response.data.crm.entryValues.followUpTitle,'Half filled')
    assert.deepEqual(f.db.activities,before.activities);assert.equal(f.db.prospects[0].status,'contacted')

    // A write failure partway through rolls back the entry and the stage.
    f.models['./models/task'].create=async()=>{throw Error('Database write failed')}
    response=await f.call('/prospects/:id/activities',f.req(entry({summary:'Retry this',followUpTitle:'X',followUpDueOn:'2099-01-01',stage:'won'})))
    assert.equal(response.code,500);assert.equal(response.data.crm.entryValues.summary,'Retry this')
    assert.equal(f.db.activities.length,before.activities.length);assert.equal(f.db.prospects[0].status,'contacted')

    // Stale stage (changed in another tab) is reported, not silently applied.
    const g=fixture();g.db.prospects[0].status='interested';delete g.db.prospects[0].notes
    g.models['./models/prospect'].findOne=filter=>({lean:async()=>({...g.db.prospects[0],status:'new'}),select(){return this}})
    response=await g.call('/prospects/:id/activities',g.req(entry({stage:'contacted'})))
    assert.equal(response.code,409);assert.equal(g.db.activities.length,0);assert.equal(g.db.prospects[0].status,'interested')
})

test('composer validation covers type, date, length and arrays', async () => {
    const f=fixture()
    for (const bad of [{method:'stage'},{method:['email']},{occurredOn:'2026-02-30'},{occurredOn:'2999-01-01'},{summary:''},{summary:'x'.repeat(5001)},{stage:'bogus'},{followUpDueOn:'2099-01-01'}]) {
        const response=await f.call('/prospects/:id/activities',f.req(entry(bad)))
        assert.equal(response.code,400,JSON.stringify(bad))
    }
    assert.equal(f.db.activities.filter(a=>!a.importedFrom).length,0)
    const note=await f.call('/prospects/:id/activities',f.req(entry({method:'note',summary:'Research'})))
    assert.equal(note.redirect[0],303);assert.equal(f.db.prospects[0].lastContactOn,undefined)
})

test('lastContactOn follows edits and deletes, ignoring notes and stage entries', async () => {
    const f=fixture()
    await f.call('/prospects/:id/activities',f.req(entry({occurredOn:'2026-10-01'})))
    await f.call('/prospects/:id/activities',f.req(entry({method:'phone',occurredOn:'2026-11-01',summary:'Called'})))
    await f.call('/prospects/:id/activities',f.req(entry({method:'note',summary:'Later note'})))
    assert.equal(f.db.prospects[0].lastContactOn,'2026-11-01')
    const call=f.db.activities.find(a=>a.method==='phone')
    let request=f.req(entry({method:'phone',occurredOn:'2026-09-01',summary:'Called'}));request.params.activityId=call._id
    let response=await f.call('/prospects/:id/activities/:activityId/edit',request)
    assert.equal(response.redirect[0],303);assert.equal(f.db.prospects[0].lastContactOn,'2026-10-01')
    const email=f.db.activities.find(a=>a.method==='email')
    request=f.req();request.params.activityId=email._id
    await f.call('/prospects/:id/activities/:activityId/delete',request);assert.equal(f.db.prospects[0].lastContactOn,'2026-09-01')
    request=f.req();request.params.activityId=call._id
    await f.call('/prospects/:id/activities/:activityId/delete',request);assert.equal(f.db.prospects[0].lastContactOn,null)
    const data=(await f.page()).data.crm;assert.equal(data.lastContactOn,null);assert.equal(data.daysSinceContact,null)
})

test('stage entries can be deleted but not edited, and deleting keeps the stage', async () => {
    const f=fixture()
    await f.call('/prospects/:id/status',f.req({status:'interested'}))
    const stage=f.db.activities.find(a=>a.method==='stage')
    let request=f.req(entry());request.params.activityId=stage._id
    let response=await f.call('/prospects/:id/activities/:activityId/edit',request);assert.equal(response.code,404)
    response=await f.page({editActivity:stage._id});assert.equal(response.code,404)
    request=f.req();request.params.activityId=stage._id
    response=await f.call('/prospects/:id/activities/:activityId/delete',request)
    assert.equal(response.redirect[0],303);assert(!f.db.activities.some(a=>a.method==='stage'));assert.equal(f.db.prospects[0].status,'interested')
})

test('the feed merges entries, completed follow-ups and the audit, newest first', async () => {
    const f=fixture();await f.crm.migrateProspectNotes(prospectA,userA)
    f.db.prospects[0].websiteAudit={generatedAt:new Date('2026-06-01T16:00:00Z'),report:{version:2,summary:'Audit summary'}}
    await f.models['./models/activity'].create({user:userA,prospect:prospectA,method:'email',occurredOn:'2026-07-01',summary:'Pitched'})
    await f.models['./models/task'].create({user:userA,prospect:prospectA,title:'Done one',dueOn:'2026-08-01',completedAt:new Date('2026-08-02T15:00:00Z')})
    await f.models['./models/task'].create({user:userA,prospect:prospectA,title:'Open one',dueOn:'2099-01-01'})
    await f.models['./models/activity'].create({user:userB,prospect:prospectA,method:'email',occurredOn:'2026-12-01',summary:'Private'})
    const data=(await f.page()).data.crm
    assert.deepEqual(Array.from(data.feed,i=>i.kind),['task','entry','audit','entry'])
    assert.deepEqual(Array.from(data.feed,i=>i.day),['2026-08-02','2026-07-01','2026-06-01','2026-03-10'])
    assert.equal(data.feedTotal,4);assert.equal(data.hasMore,false);assert.equal(data.openCount,1);assert.equal(data.nextTask.title,'Open one')
    // Reopening a follow-up removes it from the feed.
    const request=f.req();request.params.taskId=f.db.tasks[0]._id
    await f.call('/prospects/:id/tasks/:taskId/reopen',request)
    assert.deepEqual(Array.from((await f.page()).data.crm.feed,i=>i.kind),['entry','audit','entry'])
})

test('"Show older" grows the feed in steps of 20 and clamps bad values', async () => {
    const f=fixture();await f.crm.migrateProspectNotes(prospectA,userA)
    for(let i=0;i<25;i++)await f.models['./models/activity'].create({user:userA,prospect:prospectA,method:'email',occurredOn:'2026-05-01',summary:`Entry ${i}`})
    let data=(await f.page()).data.crm
    assert.equal(data.feed.length,20);assert.equal(data.hasMore,true);assert.equal(data.nextShow,40)
    data=(await f.page({show:'40'})).data.crm;assert.equal(data.feed.length,26);assert.equal(data.hasMore,false)
    for (const show of ['-1','abc','99999']) assert.equal((await f.page({show})).data.crm.show,20)
    assert.equal((await f.page({show:'5000'})).data.crm.show,1000)
})

test('follow-ups: schedule, edit, complete, reopen and the Today view stay in sync', async () => {
    const f=fixture()
    let response=await f.call('/prospects/:id/tasks',f.req({title:'Follow up',dueOn:'2026-01-01',completedAt:new Date(),user:userB}))
    assert.equal(response.redirect[0],303)
    const task=f.db.tasks[0];assert.equal(task.completedAt,null);assert.equal(task.user,userA)
    let data=await f.crm.todayData(userA);assert.equal(data.due.length,1);assert.equal(data.due[0].title,'Follow up')
    let request=f.req({title:'Follow up again',dueOn:'2099-01-01',show:'40'});request.params.taskId=task._id
    response=await f.call('/prospects/:id/tasks/:taskId/edit',request);assert.match(response.redirect[1],/show=40/);assert.equal(f.db.tasks[0].dueOn,'2099-01-01')
    request=f.req({returnTo:'dashboard'});request.params.taskId=task._id
    response=await f.call('/prospects/:id/tasks/:taskId/complete',request);assert.equal(response.redirect[1],'/dashboard#follow-ups-heading');assert(f.db.tasks[0].completedAt)
    const completed=f.db.tasks[0].completedAt.getTime();await f.call('/prospects/:id/tasks/:taskId/complete',request);assert.equal(f.db.tasks[0].completedAt.getTime(),completed)
    request=f.req({returnTo:'https://evil.example'});request.params.taskId=task._id
    response=await f.call('/prospects/:id/tasks/:taskId/reopen',request);assert(response.redirect[1].startsWith(`/prospects/${prospectA}?`));assert.equal(f.db.tasks[0].completedAt,null)
    request=f.req();request.params.taskId=task._id
    response=await f.call('/prospects/:id/tasks/:taskId/delete',request);assert.equal(response.redirect[0],303);assert.equal(f.db.tasks.length,0)
})

test('cross-user and cross-prospect mutations are rejected before writes', async () => {
    const f=fixture()
    const unauthorized=await f.call('/prospects/:id/activities',f.req(entry(),prospectB));assert.equal(unauthorized.code,404);assert.equal(f.db.activities.length,0)
    const loggedOut=f.req(entry());delete loggedOut.session.userId
    const login=await f.call('/prospects/:id/activities',loggedOut);assert.equal(login.redirect[0],'/login')
    const task=await f.models['./models/task'].create({user:userB,prospect:prospectB,title:'Private',dueOn:dates.today()})
    for(const action of ['complete','reopen','reschedule','edit','delete']) {
        const request=f.req({title:'x',dueOn:dates.today()});request.params.taskId=task._id
        const response=await f.call(`/prospects/:id/tasks/:taskId/${action}`,request);assert.equal(response.code,404,action)
    }
    const other=await f.models['./models/activity'].create({user:userB,prospect:prospectB,method:'email',occurredOn:'2026-01-01',summary:'Private'})
    for(const action of ['edit','delete']) {
        const request=f.req(entry());request.params.activityId=other._id
        const response=await f.call(`/prospects/:id/activities/:activityId/${action}`,request);assert.equal(response.code,404,action)
    }
    assert.equal(f.db.tasks[0].completedAt,null);assert.equal(f.db.activities.length,1)
    const dashboard=await f.crm.todayData(userA);assert.equal(dashboard.due.length,0);assert.equal(dashboard.upcoming.length,0)
})

test('prospect deletion removes scoped CRM records and rolls back if cleanup fails', async () => {
    const f=fixture()
    await f.models['./models/activity'].create({user:userA,prospect:prospectA,summary:'Owned'})
    await f.models['./models/task'].create({user:userA,prospect:prospectA,title:'Owned'})
    await f.models['./models/task'].create({user:userB,prospect:prospectB,title:'Private'})
    assert.equal(await f.crm.deleteProspect(prospectB,userA),false)
    f.models['./models/activity'].deleteMany=async()=>{throw Error('Cleanup failure')}
    await assert.rejects(()=>f.crm.deleteProspect(prospectA,userA),/Cleanup failure/)
    assert(f.db.prospects.some(p=>p._id===prospectA));assert.equal(f.db.tasks.length,2);assert(f.sessionEnded())
    const success=fixture();await success.models['./models/task'].create({user:userA,prospect:prospectA,title:'Owned'})
    assert.equal(await success.crm.deleteProspect(prospectA,userA),true);assert.equal(success.db.tasks.length,0);assert(success.db.prospects.some(p=>p._id===prospectB))
})

test('the prospect page renders the rail and timeline, and escapes user text', async () => {
    const f=fixture()
    f.db.prospects[0].contact={name:'<Maya>',role:'Owner',email:'maya@example.com',phone:'(617) 555-0123'}
    f.db.prospects[0].mobileAnalysis={performance:41,seo:88,accessibility:null}
    await f.call('/prospects/:id/activities',f.req(entry({summary:'<script>alert(1)</script>',followUpTitle:'<follow up>',followUpDueOn:dates.today(),stage:'contacted'})))
    const response=await f.page({notice:'saved'})
    const html=await ejs.renderFile(path.join(root,'views/business.ejs'),response.data,views)
    assert(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));assert(!html.includes('<script>alert(1)</script>'))
    assert(html.includes('&lt;follow up&gt;'));assert(html.includes('&lt;Maya&gt;, Owner'))
    assert(html.includes('From notes'));assert(html.includes('New → Contacted'));assert(html.includes('Due today'))
    assert(html.includes('>41<'));assert(html.includes('>n/a<'));assert(html.includes('Today'))
    assert(html.includes('role="status">Saved.'))
    for(const endpoint of ['activities','tasks','analyze','status','delete','contact'])assert(html.includes(`/prospects/${prospectA}/${endpoint}`),endpoint)
    assert(!html.includes(`/prospects/${prospectA}/notes`))
    assert(!html.includes('Dates use Eastern Time'))
    assert(html.includes('id="business-panel-overview"'));assert(html.includes('Audit at a glance'));assert(html.includes('id="summary-contact"'))
    // Edit links only on entries a person wrote.
    const stage=f.db.activities.find(a=>a.method==='stage')
    assert(!html.includes(`editActivity=${stage._id}`))
    // Validation errors re-render the composer with the typed values.
    const bad=await f.call('/prospects/:id/activities',f.req(entry({summary:'Keep <me>',occurredOn:'bad'})))
    const errorHtml=await ejs.renderFile(path.join(root,'views/business.ejs'),bad.data,views)
    assert(errorHtml.includes('Keep &lt;me&gt;'));assert(errorHtml.includes('id="composer-error"'))
    // Empty prospect still renders.
    const empty=fixture();empty.db.prospects[0].notes='';const emptyRes=await empty.page()
    const emptyHtml=await ejs.renderFile(path.join(root,'views/business.ejs'),emptyRes.data,views)
    assert(emptyHtml.includes('Nothing logged yet.'));assert(emptyHtml.includes('Never'))
})

test('Today shows due and upcoming follow-ups, going-quiet prospects and stage counts', async () => {
    const f=fixture()
    const P=f.models['./models/prospect'], T=f.models['./models/task']
    const today=dates.today(), day=n=>dates.addDays(today,n)
    f.db.prospects[0].lastContactOn=day(-2)
    const quiet=await P.create({user:userA,name:'Quiet <Cafe>',status:'contacted',lastContactOn:day(-20)})
    const never=await P.create({user:userA,name:'Never Deli',status:'new',createdAt:new Date(Date.now()-30*864e5)})
    const fresh=await P.create({user:userA,name:'Fresh Gym',status:'new',createdAt:new Date()})
    const scheduled=await P.create({user:userA,name:'Scheduled Spa',status:'interested',lastContactOn:day(-40)})
    const won=await P.create({user:userA,name:'Won Shop',status:'won',lastContactOn:day(-90)})
    await T.create({user:userA,prospect:prospectA,title:'<Overdue>',dueOn:day(-3)})
    await T.create({user:userA,prospect:prospectA,title:'Today one',dueOn:today})
    await T.create({user:userA,prospect:scheduled._id,title:'Next week',dueOn:day(6)})
    await T.create({user:userA,prospect:scheduled._id,title:'Much later',dueOn:day(30)})
    await T.create({user:userA,prospect:prospectA,title:'Finished',dueOn:day(-1),completedAt:new Date()})
    await T.create({user:userB,prospect:prospectB,title:'Private',dueOn:day(-1)})
    // A task that points at another user's prospect is never shown.
    await T.create({user:userA,prospect:prospectB,title:'Stray',dueOn:day(-1)})
    const data=await f.crm.todayData(userA)
    assert.deepEqual(Array.from(data.due,t=>t.title),['<Overdue>','Today one'])
    assert.equal(data.due[0].prospect.name,'Sample <Bakery>')
    assert.deepEqual(Array.from(data.upcoming,t=>t.title),['Next week'])
    assert.deepEqual(Array.from(data.quiet,p=>p.name),['Never Deli','Quiet <Cafe>'])
    assert.equal(data.quiet[0].neverContacted,true);assert.equal(data.quiet[1].days,20)
    assert.equal(data.counts.new,3);assert.equal(data.counts.contacted,1);assert.equal(data.counts.won,1);assert.equal(data.total,6)
    void fresh;void won;void never;void quiet

    const html=await ejs.renderFile(path.join(root,'views/dashboard.ejs'),{firstName:'Sample',today:data},views)
    assert(html.includes('&lt;Overdue&gt;'));assert(!html.includes('<Overdue>'));assert(html.includes('Quiet &lt;Cafe&gt;'))
    assert(html.includes('name="returnTo" value="dashboard"'));assert(html.includes('id="follow-ups-heading"'))
    assert(html.includes('Never contacted, saved 30 days ago'));assert(html.includes('Last contact 20 days ago'))
    assert(html.includes('/prospects?status=contacted'))
    assert(!html.includes('data-dashboard-panel'));assert(!html.includes('app-subnavigation'));assert(!html.includes('Recently saved'))
    const empty=fixture();empty.db.prospects=empty.db.prospects.filter(p=>p.user!==userA)
    const emptyHtml=await ejs.renderFile(path.join(root,'views/dashboard.ejs'),{firstName:'Sample',today:await empty.crm.todayData(userA)},views)
    assert(emptyHtml.includes('No prospects yet.'))
})

test('the main routes pass CRM data to the dashboard, prospect and list pages', async () => {
    const handlers = {}, exports = { exports:{} }
    const todayStub = {due:[],upcoming:[],quiet:[]}
    const crm = {
        registerRoutes:()=>{}, todayData:async user=>{assert.equal(user,userA);return todayStub},
        renderBusiness:async(req,res)=>res.send('business helper'), deleteProspect:async()=>true,
        STAGES:['new','contacted','interested','won','lost'], prospectsData:async(user,stage)=>({user,stage})
    }
    class Markdown { disable(){return this} renderInline(value){return value} }
    const User = {findById:()=>({select:async()=>({firstName:'Sample'})})}
    const prospects=[{_id:prospectA,user:userA,name:'Sample',status:'new'}]
    const Prospect={find:filter=>{assert.equal(filter.user,userA);return {select(){return this},sort(){return this},lean:async()=>prospects}}}
    const dependencies={'bcrypt':{},'./models/user':User,'./models/prospect':Prospect,'../config/places':()=>{},'mongoose':mongoose,'./audits':{registerRoutes(){}},'markdown-it':Markdown,'./crm':crm}
    vm.runInNewContext(fs.readFileSync(path.join(root,'app/routes.js'),'utf8'),{module:exports,exports:exports.exports,URL,Buffer,require:name=>{assert(name in dependencies,name);return dependencies[name]}})
    const posts=[]
    exports.exports({get:(url,fn)=>{handlers['GET '+url]=fn},post:(url,fn)=>{posts.push(url);handlers['POST '+url]=fn}})
    assert(!posts.includes('/prospects/:id/notes'));assert(!posts.includes('/prospects/:id/status'))
    await handlers['GET /dashboard']({session:{userId:userA},query:{view:'closed'}},response={render(name,data){this.name=name;this.data=data},status(code){this.code=code;return this},send(message){this.message=message},redirect(...args){this.redirected=args}})
    assert.equal(response.name,'dashboard');assert.equal(response.data.today,todayStub);assert.equal(response.data.firstName,'Sample')
    await handlers['GET /prospects/:id']({session:{userId:userA},params:{id:prospectA}},response);assert.equal(response.message,'business helper')
    await handlers['GET /prospects']({session:{userId:userA},query:{status:'won'}},response)
    assert.equal(response.name,'prospects');assert.equal(response.data.list.user,userA);assert.equal(response.data.list.stage,'won')
    await handlers['GET /prospects']({session:{userId:userA},query:{status:'bogus'}},response);assert.equal(response.code,400)
})
var response

test('the prospects list sorts by next step, counts stages and stays user-scoped', async () => {
    const f=fixture()
    const P=f.models['./models/prospect'], T=f.models['./models/task']
    const c=await P.create({user:userA,name:'Cafe',status:'contacted',lastContactOn:'2026-11-01',mobileAnalysis:{performance:62.4}})
    const d=await P.create({user:userA,name:'Deli',status:'lost'})
    await T.create({user:userA,prospect:c._id,title:'Later',dueOn:'2099-02-01'})
    await T.create({user:userA,prospect:c._id,title:'Sooner',dueOn:'2099-01-01'})
    await T.create({user:userA,prospect:prospectA,title:'Overdue one',dueOn:'2020-01-01'})
    await T.create({user:userA,prospect:d._id,title:'Done',dueOn:'2000-01-01',completedAt:new Date()})
    await T.create({user:userB,prospect:prospectB,title:'Private',dueOn:'2000-01-01'})
    let list=await f.crm.prospectsData(userA)
    assert.deepEqual(Array.from(list.prospects,p=>p.name),['Sample <Bakery>','Cafe','Deli'])
    assert.equal(list.prospects[0].nextTask.title,'Overdue one');assert.equal(list.prospects[1].nextTask.title,'Sooner');assert.equal(list.prospects[2].nextTask,null)
    assert.equal(list.total,3);assert.equal(list.counts.new,1);assert.equal(list.counts.contacted,1);assert.equal(list.counts.lost,1)
    assert.equal(typeof list.prospects[1].daysSinceContact,'number')
    list=await f.crm.prospectsData(userA,'contacted')
    assert.deepEqual(Array.from(list.prospects,p=>p.name),['Cafe']);assert.equal(list.total,3)
    // Legacy prospects without a status count as New.
    delete f.db.prospects[0].status
    assert.deepEqual(Array.from((await f.crm.prospectsData(userA,'new')).prospects,p=>p.name),['Sample <Bakery>'])

    const html=await ejs.renderFile(path.join(root,'views/prospects.ejs'),{firstName:'Sample',list:await f.crm.prospectsData(userA)},views)
    assert(html.includes('Sample &lt;Bakery&gt;'));assert(!html.includes('Sample <Bakery>'))
    assert(html.includes('data-due="overdue"'));assert(html.includes('>62<'));assert(html.includes('Never'))
    assert(!html.includes('Date saved'));assert(!html.includes('Visit website'))
    const empty=await ejs.renderFile(path.join(root,'views/prospects.ejs'),{firstName:'Sample',list:await f.crm.prospectsData(userA,'won')},views)
    assert(empty.includes('No prospects in Won.'))
})

test('the outreach draft uses the top two audit priorities, or falls back cleanly', () => {
    const audit = { report:{ version:2, topPriorities:[
        { title:'Speed up the mobile homepage', whyItMatters:'Most visitors arrive on phones. More detail here.' },
        { title:'Move the order button up.', whyItMatters:'x'.repeat(300) },
        { title:'Third priority', whyItMatters:'Never shown.' } ] } }
    let d = outreach.buildOutreachDraft({ prospect:{ name:'Sunrise Bakery', website:'https://www.sunrise.example/menu', contact:{ name:'Maya Chen', email:'maya@sunrise.example' }, websiteAudit:audit }, sender:{ firstName:'Kelvin', lastName:'I' } })
    assert.equal(d.subject,"Two quick wins for Sunrise Bakery's website");assert.equal(d.to,'maya@sunrise.example')
    assert(d.body.startsWith('Hi Maya,\n\nI\'m Kelvin, a local web developer. I took a look at sunrise.example'))
    assert(d.body.includes('1. Speed up the mobile homepage. Most visitors arrive on phones.\n2. Move the order button up. '))
    assert(!d.body.includes('More detail here'));assert(!d.body.includes('Third priority'));assert(d.body.includes('…'))
    assert(d.body.endsWith('Thanks,\nKelvin I'));assert(!/—/.test(d.body+d.subject))
    d = outreach.buildOutreachDraft({ prospect:{ name:'Sunrise Bakery', website:'https://sunrise.example', websiteAudit:{ report:{ version:2, topPriorities:[audit.report.topPriorities[0]] } } } })
    assert.equal(d.subject,"A quick win for Sunrise Bakery's website");assert(d.body.startsWith('Hi there,'));assert(!d.body.includes('1. '))
    d = outreach.buildOutreachDraft({ prospect:{ name:'Old Mill', website:'https://oldmill.example' } })
    assert.equal(d.subject,"Ideas for Old Mill's website");assert.equal(d.hasAudit,false)
    d = outreach.buildOutreachDraft({ prospect:{ name:'Elm Barbers', website:null } })
    assert.equal(d.subject,'A website for Elm Barbers');assert(d.body.includes("doesn't have a website listed"));assert.equal(d.hasWebsite,false)
    assert.equal(outreach.mailtoHref({to:'a@b.co',subject:'Hi & bye',body:'one\ntwo'}),'mailto:a@b.co?subject=Hi%20%26%20bye&body=one%0Atwo')
})

test('Draft outreach renders on the timeline, and Log as sent records email, follow-up and stage together', async () => {
    const f=fixture()
    f.db.prospects[0].contact={name:'Maya <Chen>',email:'maya@example.com'}
    f.db.prospects[0].websiteAudit={generatedAt:new Date(),report:{version:2,summary:'S',topPriorities:[{title:'Fix <titles>',whyItMatters:'Search engines read them.'}]}}
    let response=await f.page({draft:'1'})
    const d=response.data.crm.draft
    assert.equal(response.data.businessView,'timeline');assert.equal(d.to,'maya@example.com');assert.equal(d.values.stage,'contacted')
    assert.equal(d.values.followUpDueOn,dates.addDays(dates.today(),4));assert(d.values.body.includes('Hi Maya,'));assert(d.values.body.endsWith('Sample Sender'))
    assert(d.mailto.startsWith('mailto:maya@example.com?subject='))
    const html=await ejs.renderFile(path.join(root,'views/business.ejs'),response.data,views)
    assert(html.includes('id="draft"'));assert(html.includes('Fix &lt;titles&gt;'));assert(!html.includes('Fix <titles>'));assert(html.includes(`/prospects/${prospectA}/outreach`))
    assert(html.includes('draft=1#draft">Draft outreach'))
    assert.equal((await f.page()).data.crm.draft,null)

    // Validation keeps the edited text and stays on the draft.
    response=await f.call('/prospects/:id/outreach',f.req({subject:'',body:'My edited text',logFollowUp:'on',followUpDueOn:'2099-01-01',stage:'contacted'}))
    assert.equal(response.code,400);assert.equal(response.data.crm.draft.values.body,'My edited text');assert(response.data.crm.draft.error)
    for (const bad of [{subject:'Two\nlines'},{body:'x'.repeat(4701)},{followUpDueOn:'bad'},{stage:'bogus'}]) {
        const r=await f.call('/prospects/:id/outreach',f.req({subject:'Hi',body:'Body',logFollowUp:'on',followUpDueOn:'2099-01-01',...bad}));assert.equal(r.code,400,JSON.stringify(bad))
    }
    const before=f.db.activities.length
    response=await f.call('/prospects/:id/outreach',f.req({subject:'Two quick wins',body:'Hi Maya,\r\n\r\nHello.',logFollowUp:'on',followUpDueOn:'2099-01-01',stage:'contacted',user:userB}))
    assert.equal(response.redirect[0],303);assert.match(response.redirect[1],/notice=outreachLogged/)
    const email=f.db.activities.find(a=>a.method==='email')
    assert.equal(email.summary,'Subject: Two quick wins\n\nHi Maya,\n\nHello.');assert.equal(email.user,userA);assert.equal(email.occurredOn,dates.today())
    assert.equal(f.db.tasks.at(-1).title,'Follow up on outreach email');assert.equal(f.db.tasks.at(-1).dueOn,'2099-01-01')
    assert.equal(f.db.prospects[0].status,'contacted');assert.equal(f.db.prospects[0].lastContactOn,dates.today())
    assert.equal(f.db.activities.filter(a=>a.method==='stage').length,1);assert(f.db.activities.length>before)
    // Unticking the follow-up and keeping the stage logs only the email.
    const tasks=f.db.tasks.length
    await f.call('/prospects/:id/outreach',f.req({subject:'Again',body:'Body',followUpDueOn:'2099-01-01',stage:''}))
    assert.equal(f.db.tasks.length,tasks);assert.equal(f.db.activities.filter(a=>a.method==='stage').length,1)
    // Other users' prospects are rejected.
    response=await f.call('/prospects/:id/outreach',f.req({subject:'Hi',body:'Body'},prospectB));assert.equal(response.code,404)
})

test('estimated value: parsing, saving, clearing, and totals on the list and Today', async () => {
    assert.deepEqual(money.parseMoney('$2,500'),{value:2500});assert.deepEqual(money.parseMoney(''),{value:null})
    for (const bad of ['abc','-5','2000000','1.234',['1'],{}]) assert(money.parseMoney(bad).error,JSON.stringify(bad))
    assert.equal(money.formatMoney(12500),'$12,500');assert.equal(money.formatMoney(null),'')

    const f=fixture();f.db.prospects[0].notes=undefined
    let response=await f.call('/prospects/:id/value',f.req({estimatedValue:'$2,500',view:'timeline'}))
    assert.equal(response.redirect[0],303);assert.equal(response.redirect[1],`/prospects/${prospectA}?view=timeline#summary-value`);assert.equal(f.db.prospects[0].estimatedValue,2500)
    response=await f.call('/prospects/:id/value',f.req({estimatedValue:'lots',view:'audit'}))
    assert.equal(response.code,400);assert.equal(response.data.businessView,'audit');assert.equal(response.data.crm.valueInput,'lots');assert(response.data.crm.valueError)
    assert.equal(f.db.prospects[0].estimatedValue,2500)
    const html=await ejs.renderFile(path.join(root,'views/business.ejs'),response.data,views)
    assert(html.includes('id="value-error"'));assert(html.includes('value="lots"'));assert(html.includes('value="audit" data-current-view'))
    response=await f.call('/prospects/:id/value',f.req({estimatedValue:'',view:'bogus'}))
    assert.equal(response.redirect[1],`/prospects/${prospectA}?view=overview#summary-value`);assert.equal(f.db.prospects[0].estimatedValue,null)
    response=await f.call('/prospects/:id/value',f.req({estimatedValue:'100'},prospectB));assert.equal(response.code,404)
    assert.equal(f.db.prospects[1].estimatedValue,undefined)

    const P=f.models['./models/prospect']
    f.db.prospects[0].estimatedValue=1500
    await P.create({user:userA,name:'Cafe',status:'contacted',estimatedValue:4000})
    await P.create({user:userA,name:'Gym',status:'won',estimatedValue:3000})
    await P.create({user:userA,name:'Shop',status:'lost',estimatedValue:9000})
    await P.create({user:userA,name:'Deli',status:'interested'})
    await P.create({user:userB,name:'Private',status:'contacted',estimatedValue:999999})
    const today=await f.crm.todayData(userA)
    assert.equal(today.openValue,5500);assert.equal(today.wonValue,3000);assert.equal(today.values.lost,9000);assert.equal(today.values.contacted,4000)
    const dash=await ejs.renderFile(path.join(root,'views/dashboard.ejs'),{firstName:'Sample',today},views)
    assert(dash.includes('Open pipeline <strong>$5,500</strong>'));assert(dash.includes('Won <strong>$3,000</strong>'));assert(dash.includes('$4,000'))
    const list=await f.crm.prospectsData(userA)
    const page=await ejs.renderFile(path.join(root,'views/prospects.ejs'),{firstName:'Sample',list},views)
    assert(page.includes('>$4,000<'));assert(page.includes('>$1,500<'));assert(page.includes('Not set'));assert(!page.includes('999,999'))
})
