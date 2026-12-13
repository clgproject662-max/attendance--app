const Student = require('../models/Student');
const Attendance = require('../models/Attendance');
const PeriodAttendance = require('../models/PeriodAttendance');
const { deleteFile } = require('../utils/gridFS');
const { sortStudentsByRollNumber } = require('../utils/rollNumberHelper');
const {
    getDailyAttendanceRecords,
    getPeriodAttendanceRecords,
    getUnifiedAttendanceRecords
} = require('../utils/attendanceData');

/**
 * Helper function to get year suffix (st, nd, rd, th)
 */
function getYearSuffix(year) {
    switch (String(year)) {
        case '1': return 'st';
        case '2': return 'nd';
        case '3': return 'rd';
        default: return 'th';
    }
}

function isValidReportDate(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsedDate = new Date(`${date}T00:00:00.000Z`);
    return !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === date;
}

function getDailyReportScope(req) {
    if (req.user.role === 'staff') {
        const scope = {
            department: String(req.user.department || '').trim(),
            program: String(req.user.program || '').trim().toUpperCase(),
            year: String(req.user.year || '').trim(),
            classId: String(req.user.classId || '').trim().toUpperCase()
        };
        return scope.department && scope.year && scope.year !== 'All' &&
            ['UG', 'PG'].includes(scope.program) && scope.classId ? scope : null;
    }

    const requestedProgram = String(req.query.program || 'ALL').trim().toUpperCase();
    const requestedDepartment = String(req.query.department || 'ALL').trim();
    const requestedClass = String(req.query.classId || 'ALL').trim().toUpperCase();
    if (!['UG', 'PG', 'ALL'].includes(requestedProgram)) {
        return { error: 'Program must be UG, PG, or ALL.' };
    }
    if (!requestedDepartment || !requestedClass) {
        return { error: 'Department and class filters cannot be empty.' };
    }

    return {
        program: requestedProgram,
        department: requestedDepartment,
        classId: requestedClass,
        period: req.query.period === undefined || req.query.period === '' || req.query.period === 'ALL'
            ? null
            : Number(req.query.period)
    };
}

async function buildDailyReport(date, scope, selectedPeriod = null) {
    const studentFilter = { status: 'active' };
    if (scope.department && scope.department !== 'ALL') studentFilter.department = scope.department;
    if (scope.program && scope.program !== 'ALL') studentFilter.program = scope.program;
    if (scope.classId && scope.classId !== 'ALL') studentFilter.classId = scope.classId;

    const students = await Student.find(studentFilter)
        .select('studentId studentName department program year classId status')
        .lean();
    const classes = new Map();
    students.forEach((student) => {
        const program = String(student.program || 'UG').toUpperCase();
        const year = String(student.year || '');
        const classId = String(student.classId || `${program === 'PG' ? 'PGCS' : 'CS'}${year}`).toUpperCase();
        const classScope = {
            department: String(student.department || '').trim(),
            program,
            year,
            classId
        };
        classes.set(`${classScope.department}|${program}|${year}|${classId}`, classScope);
    });

    const classConfigs = [...classes.values()].sort((left, right) =>
        left.department.localeCompare(right.department) ||
        left.program.localeCompare(right.program) ||
        Number(left.year) - Number(right.year) ||
        left.classId.localeCompare(right.classId)
    );

    return Promise.all(classConfigs.map(async (classScope, index) => {
        const roster = students.filter((student) =>
            student.department === classScope.department &&
            String(student.program || 'UG').toUpperCase() === classScope.program &&
            String(student.year) === classScope.year &&
            String(student.classId || `${classScope.program === 'PG' ? 'PGCS' : 'CS'}${classScope.year}`).toUpperCase() === classScope.classId
        );
        const attendanceFilter = { ...classScope, date };
        const [dailyRecords, periodRecords] = await Promise.all([
            selectedPeriod === null || selectedPeriod === 1
                ? getDailyAttendanceRecords(attendanceFilter)
                : Promise.resolve([]),
            getPeriodAttendanceRecords({
                ...attendanceFilter,
                ...(selectedPeriod === null ? {} : { period: selectedPeriod })
            })
        ]);
        const studentNames = new Map(roster.map((student) => [
            String(student.studentId || '').trim().toUpperCase(),
            student.studentName || ''
        ]));
        const firstPeriodRecords = periodRecords.filter((record) => record.period === 1);
        const dailyFallback = firstPeriodRecords.length === 0 ? dailyRecords : [];
        const marks = selectedPeriod === null
            ? [...periodRecords, ...dailyRecords]
            : selectedPeriod === 1
                ? (firstPeriodRecords.length ? periodRecords : dailyRecords)
                : periodRecords;
        const presentCount = marks.filter((record) => record.status === 'present').length;
        const absentRecords = marks.filter((record) => record.status === 'absent');
        const absentStudents = absentRecords.map((record) => ({
            studentId: String(record.studentId || '').trim().toUpperCase(),
            studentName: studentNames.get(String(record.studentId || '').trim().toUpperCase()) || record.studentName || '',
            classId: classScope.classId,
            status: 'Absent',
            period: record.period || 1
        }));
        const periodBreakdown = Array.from({ length: 5 }, (_, periodIndex) => {
            const period = periodIndex + 1;
            if (selectedPeriod !== null && period !== selectedPeriod) {
                return {
                    period,
                    status: 'pending',
                    present: 0,
                    absent: 0,
                    total: 0,
                    absentStudents: []
                };
            }
            let periodMarks = periodRecords.filter((record) => record.period === period);
            if (period === 1 && periodMarks.length === 0) periodMarks = dailyRecords;
            const absentForPeriod = periodMarks.filter((record) => record.status === 'absent');
            return {
                period,
                status: periodMarks.length ? 'submitted' : 'pending',
                present: periodMarks.filter((record) => record.status === 'present').length,
                absent: absentForPeriod.length,
                total: periodMarks.length,
                absentStudents: absentForPeriod.map((record) => ({
                    studentId: String(record.studentId || '').trim().toUpperCase(),
                    studentName: studentNames.get(String(record.studentId || '').trim().toUpperCase()) || record.studentName || ''
                }))
            };
        });
        const percentage = marks.length
            ? `${Math.round((presentCount / marks.length) * 100)}%`
            : 'No attendance recorded';

        return {
            serialNo: index + 1,
            isSummary: true,
            department: classScope.department,
            program: classScope.program,
            year: classScope.year,
            classId: classScope.classId,
            classYear: `${classScope.program} ${classScope.year}${getYearSuffix(classScope.year)} Year (${classScope.classId})`,
            present: marks.length ? presentCount : 'No attendance recorded',
            absent: marks.length ? absentRecords.length : 'No attendance recorded',
            percentage,
            totalStudents: roster.length,
            attendanceMode: dailyRecords.length && periodRecords.length
                ? 'mixed'
                : dailyRecords.length ? 'daily' : periodRecords.length ? 'period' : 'none',
            periodBreakdown,
            submittedPeriodsCount: periodBreakdown.filter((period) => period.status === 'submitted').length,
            absentStudents
        };
    }));
}

function getReportDate(req, res) {
    const date = req.query.date;
    if (!isValidReportDate(date)) {
        res.status(400).json({
            success: false,
            message: 'Date must be a valid YYYY-MM-DD date.'
        });
        return null;
    }
    return date;
}

async function getDailyReport(req, res) {
    try {
        const date = getReportDate(req, res);
        if (!date) return;
        const scope = getDailyReportScope(req);
        if (!scope) {
            return res.status(403).json({
                success: false,
                message: 'A valid assigned class is required to view this report.'
            });
        }
        if (scope.error) return res.status(400).json({ success: false, message: scope.error });
        if (scope.period !== undefined && scope.period !== null &&
            (!Number.isInteger(scope.period) || scope.period < 1 || scope.period > 5)) {
            return res.status(400).json({ success: false, message: 'Period must be ALL or an integer from 1 to 5.' });
        }

        const reportData = await buildDailyReport(date, scope, scope.period);
        if (req.user.role === 'staff') {
            const report = reportData[0];
            const absentStudents = (report ? report.absentStudents : [])
                .sort((left, right) => left.studentId.localeCompare(right.studentId, undefined, { numeric: true }))
                .map((student, index) => ({ serialNo: index + 1, ...student }));
            return res.status(200).json({
                success: true,
                date,
                department: report ? report.department : req.user.department,
                program: report ? report.program : req.user.program,
                year: report ? report.year : req.user.year,
                classId: report ? report.classId : req.user.classId,
                totalStudents: report ? report.totalStudents : 0,
                presentCount: report && typeof report.present === 'number' ? report.present : 0,
                absentCount: absentStudents.length,
                absentStudents,
                periodBreakdown: report ? report.periodBreakdown : []
            });
        }
        return res.status(200).json({ success: true, date, reportData, totalClasses: reportData.length });
    } catch (error) {
        console.error('getDailyReport error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to generate daily report',
            error: error.message
        });
    }
}

async function getStaffDailyReport(req, res) {
    try {
        const date = getReportDate(req, res);
        if (!date) return;
        const scopes = getDailyReportScope(req);
        if (!scopes) {
            return res.status(403).json({
                success: false,
                message: 'A valid assigned class is required to view this report.'
            });
        }
        const report = (await buildDailyReport(date, scopes))[0];
        const periods = (report ? report.periodBreakdown : Array.from({ length: 5 }, (_, index) => ({
            period: index + 1,
            status: 'pending',
            present: 0,
            absent: 0,
            total: 0,
            absentStudents: []
        }))).map((period) => ({
            period: period.period,
            submitted: period.status === 'submitted',
            totalStudents: period.total,
            present: period.present,
            absent: period.absent,
            attendancePercentage: period.total ? Math.round((period.present / period.total) * 100) : 0,
            absentStudents: period.absentStudents
        }));
        return res.status(200).json({
            success: true,
            date,
            department: report ? report.department : scopes.department,
            program: report ? report.program : scopes.program,
            year: report ? report.year : scopes.year,
            classId: report ? report.classId : scopes.classId,
            totalStudents: report ? report.totalStudents : 0,
            periods
        });
    } catch (error) {
        console.error('getStaffDailyReport error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to generate staff daily report',
            error: error.message
        });
    }
}

async function getDepartments(req, res) {
    try {
        const departments = await Student.distinct('department');
        return res.status(200).json({
            success: true,
            departments: departments.filter(Boolean).sort((left, right) => left.localeCompare(right))
        });
    } catch (error) {
        console.error('getDepartments error:', error);
        return res.status(500).json({ success: false, message: 'Failed to load departments.' });
    }
}

async function getClasses(req, res) {
    try {
        const department = String(req.query.department || '').trim();
        const program = String(req.query.program || 'ALL').trim().toUpperCase();
        if (!department || department === 'ALL') {
            return res.status(400).json({ success: false, message: 'A department is required.' });
        }
        if (!['UG', 'PG', 'ALL'].includes(program)) {
            return res.status(400).json({ success: false, message: 'Program must be UG, PG, or ALL.' });
        }
        const filter = { department };
        if (program !== 'ALL') filter.program = program;
        const students = await Student.find(filter)
            .select('classId program year')
            .lean();
        const classes = new Map();
        students.forEach((student) => {
            const classProgram = String(student.program || 'UG').toUpperCase();
            const year = String(student.year || '');
            const classId = String(student.classId || `${classProgram === 'PG' ? 'PGCS' : 'CS'}${year}`).toUpperCase();
            classes.set(`${classProgram}|${year}|${classId}`, { classId, program: classProgram, year });
        });
        return res.status(200).json({
            success: true,
            classes: [...classes.values()].sort((left, right) =>
                left.program.localeCompare(right.program) ||
                Number(left.year) - Number(right.year) ||
                left.classId.localeCompare(right.classId)
            )
        });
    } catch (error) {
        console.error('getClasses error:', error);
        return res.status(500).json({ success: false, message: 'Failed to load classes.' });
    }
}

/**
 * @desc    Generate attendance summary report for class within date range
 * @route   GET /api/reports/attendance
 * @access  Private
 */
const getAttendanceReport = async (req, res) => {
    try {
        const { department, year, program, classId, from, to } = req.query;

        const targetDept = (req.user.role === 'staff') ? req.user.department : (department || 'Computer Science');
        const targetYear = (req.user.role === 'staff' && req.user.year !== 'All') ? req.user.year : (year || '1');

        let targetProgram = 'UG';
        if (req.user.role === 'staff') {
            targetProgram = req.user.program || (req.user.classId && req.user.classId.startsWith('PG') ? 'PG' : 'UG');
        } else if (program) {
            targetProgram = String(program).trim().toUpperCase();
        } else if (classId && String(classId).trim().toUpperCase().startsWith('PG')) {
            targetProgram = 'PG';
        }

        const targetClassId = classId || (targetProgram === 'PG' ? `PGCS${targetYear}` : `CS${targetYear}`);

        if (!targetDept || !targetYear) {
            return res.status(400).json({
                success: false,
                message: 'Department and Year are required'
            });
        }

        if (!from || !to) {
            return res.status(400).json({
                success: false,
                message: 'Start date (from) and End date (to) are required (YYYY-MM-DD)'
            });
        }

        if (from > to) {
            return res.status(400).json({
                success: false,
                message: 'From date cannot be after To date'
            });
        }

        // 1. Fetch all enrolled active students in class
        const rawStudents = await Student.find({
            department: targetDept,
            program: targetProgram,
            year: targetYear,
            status: 'active'
        }).collation({ locale: 'en', numericOrdering: true }).sort({ studentId: 1 }).lean();

        const students = sortStudentsByRollNumber(rawStudents);

        if (students.length === 0) {
            return res.status(200).json({
                success: true,
                message: `No active students found for ${targetDept} (${targetProgram} Year ${targetYear})`,
                department: targetDept,
                year: targetYear,
                program: targetProgram,
                classId: targetClassId,
                totalStudents: 0,
                totalRecordedDays: 0,
                report: []
            });
        }

        // 2. Fetch all attendance records in date range
        const attendanceRecords = await getUnifiedAttendanceRecords({
            department: targetDept,
            program: targetProgram,
            year: targetYear,
            classId: targetClassId,
            date: { $gte: from.trim(), $lte: to.trim() }
        });

        const recordedDatesSet = new Set(attendanceRecords.map(record => record.date));
        const trackingUnits = new Set(attendanceRecords.map(record =>
            `${record.date}|${record.period || 'daily'}`
        ));

        // 4. Calculate individual student attendance metrics
        const report = students.map((s, idx) => {
            const sId = s.studentId.trim().toUpperCase();

            const studentRecords = attendanceRecords.filter(record =>
                String(record.studentId || '').trim().toUpperCase() === sId
            );

            const absentDays = studentRecords.filter(record => record.status === 'absent').length;
            const presentDays = studentRecords.filter(record => record.status === 'present').length;
            const studentDates = new Set(studentRecords.map(record => record.date));
            const percentage = studentRecords.length
                ? Math.round((presentDays / studentRecords.length) * 100)
                : 0;

            return {
                serial: idx + 1,
                studentId: s.studentId,
                studentName: s.studentName,
                totalDays: studentDates.size,
                totalRecords: studentRecords.length,
                totalPeriods: studentRecords.filter(record => record.period).length,
                present: presentDays,
                absent: absentDays,
                percentage
            };
        });

        res.status(200).json({
            success: true,
            department: targetDept,
            year: targetYear,
            program: targetProgram,
            classId: targetClassId,
            from,
            to,
            totalStudents: students.length,
            totalRecordedDays: recordedDatesSet.size,
            totalAttendanceRecords: trackingUnits.size,
            report
        });
    } catch (error) {
        console.error('getAttendanceReport error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to generate attendance report',
            error: error.message
        });
    }
};

/**
 * @desc    View all enrolled students for class (Student Data button in report)
 * @route   GET /api/reports/students
 * @access  Private
 */
const getClassStudents = async (req, res) => {
    try {
        const { department, year, program, classId } = req.query;

        const targetDept = (req.user.role === 'staff') ? req.user.department : (department || 'Computer Science');
        const targetYear = (req.user.role === 'staff' && req.user.year !== 'All') ? req.user.year : (year || '1');

        let targetProgram = 'UG';
        if (req.user.role === 'staff') {
            targetProgram = req.user.program || (req.user.classId && req.user.classId.startsWith('PG') ? 'PG' : 'UG');
        } else if (program) {
            targetProgram = String(program).trim().toUpperCase();
        } else if (classId && String(classId).trim().toUpperCase().startsWith('PG')) {
            targetProgram = 'PG';
        }

        const rawStudents = await Student.find({
            department: targetDept,
            program: targetProgram,
            year: targetYear,
            status: 'active'
        }).collation({ locale: 'en', numericOrdering: true }).sort({ studentId: 1 }).lean();

        const students = sortStudentsByRollNumber(rawStudents);
        students.forEach((s, idx) => {
            s.serial = idx + 1;
        });

        res.status(200).json({
            success: true,
            department: targetDept,
            year: targetYear,
            program: targetProgram,
            count: students.length,
            students
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: 'Failed to retrieve class student data',
            error: error.message
        });
    }
};

/**
 * @desc    Count students and attendance records for a class (Admin Only)
 * @route   GET /api/reports/class/summary
 * @access  Private (Admin Only)
 */
const getClassSummary = async (req, res) => {
    try {
        const department = String(req.query.department || '').trim();
        const rawYear = String(req.query.year || '').trim();
        const program = req.query.program ? String(req.query.program).trim().toUpperCase() : undefined;

        if (!department) {
            return res.status(400).json({
                success: false,
                message: 'Department is required'
            });
        }

        const filter = { department };
        if (rawYear && rawYear.toLowerCase() !== 'all') {
            filter.year = rawYear;
        }
        if (program) {
            filter.program = program;
        }

        const [studentCount, attendanceRecords] = await Promise.all([
            Student.countDocuments(filter),
            getUnifiedAttendanceRecords(filter)
        ]);
        const dailyAttendanceCount = attendanceRecords.filter((record) => record.period === null).length;
        const periodAttendanceCount = attendanceRecords.filter((record) => record.period !== null).length;

        res.status(200).json({
            success: true,
            department,
            year: filter.year || 'All',
            program: program || 'All',
            studentCount,
            attendanceCount: attendanceRecords.length,
            dailyAttendanceCount,
            periodAttendanceCount
        });
    } catch (error) {
        console.error('getClassSummary error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to load class summary',
            error: error.message
        });
    }
};

/**
 * @desc    Delete all students and attendance for a class (Admin Only)
 * @route   DELETE /api/reports/class
 * @access  Private (Admin Only)
 */
const deleteClassData = async (req, res) => {
    try {
        const body = req.body || {};
        const department = String(body.department || '').trim();
        const rawYear = String(body.year || '').trim();
        const program = body.program ? String(body.program).trim().toUpperCase() : undefined;

        if (!department) {
            return res.status(400).json({
                success: false,
                message: 'Department is required to delete class data'
            });
        }

        const deleteYear = rawYear && rawYear.toLowerCase() !== 'all' ? rawYear : null;

        const filter = { department };
        if (deleteYear) {
            filter.year = deleteYear;
        }
        if (program) {
            filter.program = program;
        }

        // Collect stored photos so they can be removed from GridFS too
        const [studentsToDelete, attendanceRecords] = await Promise.all([
            Student.find(filter).select('photoId').lean(),
            getUnifiedAttendanceRecords(filter)
        ]);
        const photoIds = studentsToDelete.map(s => s.photoId).filter(Boolean);

        const dailyAttendanceCount = attendanceRecords.filter((record) => record.period === null).length;
        const periodAttendanceCount = attendanceRecords.filter((record) => record.period !== null).length;
        const studentDeleteResult = await Student.deleteMany(filter);
        await Attendance.deleteMany(filter);
        const periodAttendanceDeleteResult = await PeriodAttendance.deleteMany(filter);

        for (const photoId of photoIds) {
            try {
                await deleteFile(photoId);
            } catch (photoError) {
                console.warn('Could not delete student photo:', photoId.toString(), photoError.message);
            }
        }

        const totalAttendanceCount = attendanceRecords.length;
        const scopeText = `${department} ${program ? program + ' ' : ''}${deleteYear ? 'Year ' + deleteYear : '(all years)'}`;

        res.status(200).json({
            success: true,
            message: `Deleted ${studentDeleteResult.deletedCount} students, ${dailyAttendanceCount} daily attendance records, and ${periodAttendanceCount} period attendance records for ${scopeText}`,
            department,
            year: deleteYear || 'All',
            program: program || 'All',
            deletedStudents: studentDeleteResult.deletedCount,
            deletedAttendance: totalAttendanceCount,
            deletedDailyAttendance: dailyAttendanceCount,
            deletedPeriodRecords: periodAttendanceCount,
            deletedPeriodSessions: periodAttendanceDeleteResult.deletedCount
        });
    } catch (error) {
        console.error('deleteClassData error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete class data',
            error: error.message
        });
    }
};

module.exports = {
    getAttendanceReport,
    getClassStudents,
    deleteClassData,
    getClassSummary,
    getDailyReport,
    getStaffDailyReport,
    getDepartments,
    getClasses
};
