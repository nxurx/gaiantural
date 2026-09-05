const Shift = require('../models/Shift');
const Lead = require('../models/Lead');
const Call = require('../models/Call');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../utils/apiResponse');
const { sendShiftNotification } = require('../services/discord.service');

const BREAK_ALLOWANCE_SECONDS = 90 * 60;
const MAX_BREAK_SECONDS = 45 * 60;
const secondsBetween = (from, to = new Date()) => Math.max(0, Math.floor((new Date(to) - new Date(from)) / 1000));

function summarizeShift(shift, now = new Date()) {
  const activeBreak = shift.breaks.find((item) => !item.endedAt) || null;
  const breakUsedSeconds = shift.breaks.reduce((sum, item) => sum + (item.endedAt ? item.durationSeconds : Math.min(secondsBetween(item.startedAt, now), MAX_BREAK_SECONDS)), 0);
  const activeSession = shift.queueSessions.find((item) => !item.endedAt) || null;
  const csvSeconds = shift.queueSessions.reduce((sum, item) => sum + (item.endedAt ? item.durationSeconds : secondsBetween(item.startedAt, now)), 0);
  const elapsedSeconds = secondsBetween(shift.startedAt, shift.endedAt || now);
  return {
    _id: shift._id,
    status: shift.status,
    startedAt: shift.startedAt,
    endedAt: shift.endedAt,
    elapsedSeconds,
    breakAllowanceSeconds: BREAK_ALLOWANCE_SECONDS,
    maxIndividualBreakSeconds: MAX_BREAK_SECONDS,
    breakUsedSeconds,
    breakRemainingSeconds: Math.max(0, BREAK_ALLOWANCE_SECONDS - breakUsedSeconds),
    netWorkingSeconds: Math.max(0, elapsedSeconds - breakUsedSeconds),
    activeBreak: activeBreak && { _id: activeBreak._id, startedAt: activeBreak.startedAt, durationSeconds: Math.min(secondsBetween(activeBreak.startedAt, now), MAX_BREAK_SECONDS) },
    activeSession: activeSession && { _id: activeSession._id, startedAt: activeSession.startedAt, durationSeconds: secondsBetween(activeSession.startedAt, now), csvCount: activeSession.csvCount, leadCount: activeSession.leadCount, csvListId: activeSession.csvListId },
    csvSeconds,
    csvSessionCount: shift.queueSessions.length,
    breaks: shift.breaks,
    queueSessions: shift.queueSessions,
  };
}

async function addMetrics(summary, agentId) {
  const from = summary.startedAt;
  const to = summary.endedAt || new Date();
  const [assigned, completed, calls, answered, noAnswer, converted, lost, callbacks] = await Promise.all([
    Lead.countDocuments({ assignedTo: agentId }),
    Lead.countDocuments({ assignedTo: agentId, status: { $in: ['contacted', 'converted', 'lost'] }, updatedAt: { $gte: from, $lte: to } }),
    Call.countDocuments({ agent: agentId, createdAt: { $gte: from, $lte: to } }),
    Call.countDocuments({ agent: agentId, status: 'answered', createdAt: { $gte: from, $lte: to } }),
    Call.countDocuments({ agent: agentId, status: { $in: ['missed', 'no_answer'] }, createdAt: { $gte: from, $lte: to } }),
    Lead.countDocuments({ assignedTo: agentId, status: 'converted', updatedAt: { $gte: from, $lte: to } }),
    Lead.countDocuments({ assignedTo: agentId, status: 'lost', updatedAt: { $gte: from, $lte: to } }),
    Call.countDocuments({ agent: agentId, outcome: 'callback', createdAt: { $gte: from, $lte: to } }),
  ]);
  return {
    ...summary,
    leadsAssigned: assigned,
    leadsCompleted: completed,
    leadsRemaining: Math.max(0, assigned - completed),
    callsAttempted: calls,
    callsConnected: answered,
    unansweredCalls: noAnswer,
    yes: converted,
    no: lost,
    callbacks,
    contactRate: assigned ? Math.round((completed / assigned) * 100) : 0,
    conversionRate: assigned ? Math.round((converted / assigned) * 100) : 0,
    callsPerHour: summary.netWorkingSeconds ? Number((calls / (summary.netWorkingSeconds / 3600)).toFixed(2)) : 0,
    leadsPerHour: summary.netWorkingSeconds ? Number((completed / (summary.netWorkingSeconds / 3600)).toFixed(2)) : 0,
  };
}

const getCurrent = asyncHandler(async (req, res) => {
  const shift = await Shift.findOne({ agent: req.user._id, status: 'active' });
  if (!shift) return sendSuccess(res, { data: { activeShift: null } });
  const summary = await addMetrics(summarizeShift(shift), req.user._id);
  sendSuccess(res, { data: { activeShift: summary } });
});

const clockIn = asyncHandler(async (req, res) => {
  const existing = await Shift.findOne({ agent: req.user._id, status: 'active' });
  if (existing) return sendSuccess(res, { message: 'Active shift already exists.', data: { activeShift: await addMetrics(summarizeShift(existing), req.user._id) } });
  let shift;
  try {
    shift = await Shift.create({ agent: req.user._id, events: [{ type: 'clock_in', at: new Date() }] });
  } catch (error) {
    if (error.code === 11000) {
      shift = await Shift.findOne({ agent: req.user._id, status: 'active' });
    } else throw error;
  }
  const summary = await addMetrics(summarizeShift(shift), req.user._id);
  sendShiftNotification('Clock In', req.user, summary).catch(() => {});
  sendSuccess(res, { statusCode: 201, message: 'Clocked in successfully.', data: { activeShift: summary } });
});

const startBreak = asyncHandler(async (req, res) => {
  const shift = await Shift.findOne({ agent: req.user._id, status: 'active' });
  if (!shift) throw new ApiError(400, 'Clock in before starting a break.');
  const summary = summarizeShift(shift);
  if (summary.activeBreak) throw new ApiError(409, 'A break is already active.');
  if (summary.breakRemainingSeconds <= 0) throw new ApiError(400, 'Your 1h 30m break allowance is exhausted.');
  const now = new Date();
  shift.breaks.push({ startedAt: now });
  shift.events.push({ type: 'break_start', at: now });
  await shift.save();
  const updated = await addMetrics(summarizeShift(shift), req.user._id);
  sendShiftNotification('Break Started', req.user, updated).catch(() => {});
  sendSuccess(res, { message: 'Break started.', data: { activeShift: updated } });
});

const endBreak = asyncHandler(async (req, res) => {
  const shift = await Shift.findOne({ agent: req.user._id, status: 'active' });
  if (!shift) throw new ApiError(400, 'No active shift found.');
  const active = shift.breaks.find((item) => !item.endedAt);
  if (!active) throw new ApiError(400, 'No active break found.');
  const usedBeforeThisBreak = shift.breaks
    .filter((item) => item._id.toString() !== active._id.toString())
    .reduce((sum, item) => sum + (item.durationSeconds || 0), 0);
  const permittedSeconds = Math.max(0, Math.min(MAX_BREAK_SECONDS, BREAK_ALLOWANCE_SECONDS - usedBeforeThisBreak));
  const cappedEnd = new Date(Math.min(Date.now(), new Date(active.startedAt).getTime() + permittedSeconds * 1000));
  active.endedAt = cappedEnd;
  active.durationSeconds = secondsBetween(active.startedAt, cappedEnd);
  shift.events.push({ type: 'break_end', at: cappedEnd, metadata: { durationSeconds: active.durationSeconds } });
  await shift.save();
  const updated = await addMetrics(summarizeShift(shift), req.user._id);
  sendShiftNotification('Break Ended', req.user, updated).catch(() => {});
  sendSuccess(res, { message: 'Break ended.', data: { activeShift: updated } });
});

const startQueueSession = asyncHandler(async (req, res) => {
  const shift = await Shift.findOne({ agent: req.user._id, status: 'active' });
  if (!shift) throw new ApiError(400, 'Clock in before starting the call queue.');
  const active = shift.queueSessions.find((item) => !item.endedAt);
  if (active) return sendSuccess(res, { message: 'Call queue session already active.', data: { activeShift: await addMetrics(summarizeShift(shift), req.user._id) } });
  const { csvListId = null, csvCount = 0, leadCount = 0, source = 'call_queue' } = req.body;
  const now = new Date();
  shift.queueSessions.push({ startedAt: now, csvListId, csvCount, leadCount, source });
  shift.events.push({ type: 'queue_start', at: now, metadata: { csvCount, leadCount, source } });
  await shift.save();
  sendSuccess(res, { message: 'Call queue session started.', data: { activeShift: await addMetrics(summarizeShift(shift), req.user._id) } });
});

const endQueueSession = asyncHandler(async (req, res) => {
  const shift = await Shift.findOne({ agent: req.user._id, status: 'active' });
  if (!shift) throw new ApiError(400, 'No active shift found.');
  const active = shift.queueSessions.find((item) => !item.endedAt);
  if (!active) throw new ApiError(400, 'No active call queue session found.');
  const now = new Date();
  active.endedAt = now;
  active.durationSeconds = secondsBetween(active.startedAt, now);
  shift.events.push({ type: 'queue_end', at: now, metadata: { durationSeconds: active.durationSeconds } });
  await shift.save();
  sendSuccess(res, { message: 'Call queue session ended.', data: { activeShift: await addMetrics(summarizeShift(shift), req.user._id) } });
});

const clockOut = asyncHandler(async (req, res) => {
  const shift = await Shift.findOne({ agent: req.user._id, status: 'active' });
  if (!shift) throw new ApiError(400, 'No active shift found.');
  const summary = summarizeShift(shift);
  if (summary.activeBreak) throw new ApiError(400, 'End your active break before clocking out.');
  if (summary.activeSession) throw new ApiError(400, 'End your active CSV/call queue session before clocking out.');
  const now = new Date();
  shift.status = 'completed';
  shift.endedAt = now;
  shift.events.push({ type: 'clock_out', at: now });
  const complete = await addMetrics(summarizeShift(shift, now), req.user._id);
  shift.summary = complete;
  await shift.save();
  sendShiftNotification('Shift End Report', req.user, complete).catch(() => {});
  sendSuccess(res, { message: 'Shift ended.', data: { shift: complete } });
});

const getAdminOverview = asyncHandler(async (req, res) => {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const shifts = await Shift.find({ startedAt: { $gte: monthStart } }).populate('agent', 'username role isActive').sort({ startedAt: -1 }).lean();
  const data = await Promise.all(shifts.map(async (shift) => ({ agent: shift.agent, ...await addMetrics(summarizeShift(shift, now), shift.agent._id) })));
  sendSuccess(res, { data: { monthStart, shifts: data } });
});

module.exports = { getCurrent, clockIn, startBreak, endBreak, startQueueSession, endQueueSession, clockOut, getAdminOverview };
