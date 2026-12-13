const express = require('express');
const router = express.Router();
const {
    getAttendanceReport,
    getClassStudents,
    getClassSummary,
    getDailyReport,
    getStaffDailyReport,
    getDepartments,
    getClasses
} = require('../controllers/reportController');
const { protect } = require('../middleware/authMiddleware');
const { requireRole, enforceClassScope } = require('../middleware/roleMiddleware');

router.use(protect);

router.get('/attendance', enforceClassScope, getAttendanceReport);
router.get('/students', enforceClassScope, getClassStudents);
router.get('/class/summary', requireRole('admin'), getClassSummary);
router.get('/departments', requireRole('admin'), getDepartments);
router.get('/classes', requireRole('admin'), getClasses);
router.get('/staff-daily', requireRole('staff'), enforceClassScope, getStaffDailyReport);
router.get('/daily', requireRole('admin', 'staff'), enforceClassScope, getDailyReport);

module.exports = router;
