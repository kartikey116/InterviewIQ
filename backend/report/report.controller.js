import * as reportService from './report.service.js';

const fail = (res, error, label) => {
  const status = error.status || 500;
  if (status >= 500) console.error(`${label} error:`, error);
  res.status(status).json({ error: error.message });
};

/** GET /api/reports/:interviewId — full report with transcript */
export const getReportController = async (req, res) => {
  try {
    const report = await reportService.getReport(req.params.interviewId, req.user.userId);
    res.json(report);
  } catch (err) {
    fail(res, err, 'getReport');
  }
};

/** GET /api/reports — completed report summaries for this user */
export const getUserReportsController = async (req, res) => {
  try {
    res.json(await reportService.getUserReports(req.user.userId));
  } catch (err) {
    fail(res, err, 'getUserReports');
  }
};

/** POST /api/reports/:interviewId/regenerate — re-run evaluation */
export const regenerateReportController = async (req, res) => {
  try {
    res.json(await reportService.regenerateReport(req.params.interviewId, req.user.userId));
  } catch (err) {
    fail(res, err, 'regenerateReport');
  }
};

/** GET /api/reports/stats — aggregated statistics */
export const getReportStatsController = async (req, res) => {
  try {
    res.json(await reportService.getReportStats(req.user.userId));
  } catch (err) {
    fail(res, err, 'getReportStats');
  }
};
