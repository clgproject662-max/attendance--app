const path = require('path');
const dotenv = require('dotenv');
const mongoose = require('mongoose');

dotenv.config({ path: path.join(__dirname, '..', '.env') });

const APPLY = process.argv.includes('--apply');
const VALID_PERIODS = [1, 2, 3, 4, 5];

function getAttendanceOperations(session) {
    const date = String(session.date || '');
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? new Date(`${date}T00:00:00.000Z`)
        : null;
    if (!VALID_PERIODS.includes(Number(session.period)) ||
        !parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date ||
        !session.department || !session.year || !session.classId) {
        throw new Error(`Invalid legacy period session ${session._id}; no records were changed.`);
    }

    return (session.records || []).map((record) => {
        const studentId = String(record.studentId || '').trim().toUpperCase();
        if (!studentId || !['present', 'absent'].includes(record.status)) {
            throw new Error(`Invalid student attendance in legacy session ${session._id}; no records were changed.`);
        }

        const program = String(session.program || (String(session.classId).toUpperCase().startsWith('PG') ? 'PG' : 'UG')).toUpperCase();
        if (!['UG', 'PG'].includes(program)) {
            throw new Error(`Invalid programme in legacy session ${session._id}; no records were changed.`);
        }
        const scope = {
            studentId,
            date,
            department: session.department,
            program,
            year: String(session.year),
            classId: String(session.classId).toUpperCase(),
            period: Number(session.period)
        };
        const unlockedAt = session.locked === false ? session.unlockedAt || null : null;
        const unlockedBy = session.locked === false ? session.unlockedBy || null : null;
        return {
            updateOne: {
                filter: {
                    studentId: scope.studentId,
                    date: scope.date,
                    department: scope.department,
                    program: scope.program,
                    year: scope.year,
                    period: scope.period
                },
                update: {
                    $set: {
                        ...scope,
                        studentName: String(record.studentName || '').trim(),
                        status: record.status,
                        recordedBy: session.recordedBy,
                        locked: session.locked !== false,
                        lockedAt: session.lockedAt || null,
                        unlockedAt,
                        unlockedBy
                    }
                },
                upsert: true
            }
        };
    });
}

async function migratePeriodAttendance() {
    if (!process.env.MONGODB_URI) {
        throw new Error('MONGODB_URI is required.');
    } 

    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
    const database = mongoose.connection.db;
    const collections = await database.listCollections({}, { nameOnly: true }).toArray();
    const collectionNames = new Set(collections.map((collection) => collection.name));

    if (!collectionNames.has('attendances')) {
        throw new Error('The existing attendances collection was not found; no collections were created.');
    }
    if (!collectionNames.has('periodattendances')) {
        console.log('The periodattendances collection does not exist; no records need migration.');
        return;
    }

    const source = database.collection('periodattendances');
    const attendance = database.collection('attendances');
    let sessionCount = 0;
    let operationCount = 0;
    for await (const session of source.find({})) {
        sessionCount += 1;
        operationCount += getAttendanceOperations(session).length;
    }

    const existing = await attendance.countDocuments({ period: { $in: VALID_PERIODS } });
    console.log(`Legacy sessions: ${sessionCount}`);
    console.log(`Period marks to upsert: ${operationCount}`);
    console.log(`Existing period marks in attendances: ${existing}`);
    if (!APPLY) {
        console.log('Dry run only. Re-run with --apply to upsert the legacy marks.');
        return;
    }

    let batch = [];
    for await (const session of source.find({})) {
        batch.push(...getAttendanceOperations(session));
        while (batch.length >= 500) {
            await attendance.bulkWrite(batch.splice(0, 500), { ordered: true });
        }
    }
    
    if (batch.length > 0) {
        await attendance.bulkWrite(batch, { ordered: true });
    }
    const migrated = await attendance.countDocuments({ period: { $in: VALID_PERIODS } });
    console.log(`Migration complete. Period marks now in attendances: ${migrated}.`);
    console.log('The source periodattendances collection was preserved and not modified.');
}

migratePeriodAttendance()
    .catch((error) => {
        console.error('Period attendance migration failed:', error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        await mongoose.disconnect().catch(() => {});
    });
