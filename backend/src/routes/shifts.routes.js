const express = require('express');
const router = express.Router();
const controller = require('../controllers/shifts.controller');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);
router.get('/current', controller.getCurrent);
router.post('/clock-in', controller.clockIn);
router.post('/breaks/start', controller.startBreak);
router.post('/breaks/end', controller.endBreak);
router.post('/queue/start', controller.startQueueSession);
router.post('/queue/end', controller.endQueueSession);
router.post('/clock-out', controller.clockOut);
router.get('/admin/overview', authorize('admin'), controller.getAdminOverview);

module.exports = router;
