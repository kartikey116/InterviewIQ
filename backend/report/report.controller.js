import * as reportService from './report.service.js';

/**
 * GET /api/reports/:interviewId
 * Full report with transcript
 */
export const getReportController = async (req, res) => {
  try {
    const report = await reportService.getReport(req.params.interviewId, req.user.userId);
    res.json(report);
  } catch (err) {
    const status = err.message === 'Unauthorized' ? 403
      : err.message === 'Interview not found' ? 404
      : err.message.includes('not yet') ? 422
      : 500;
    res.status(status).json({ error: err.message });
  }
};

/**
 * GET /api/reports
 * List all completed reports for this user (summary)
 */
export const getUserReportsController = async (req, res) => {
  try {
    const reports = await reportService.getUserReports(req.user.userId);
    res.json(reports);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/**
 * POST /api/reports/:interviewId/regenerate
 * Re-run AI evaluation on existing transcript
 */
export const regenerateReportController = async (req, res) => {
  try {
    const result = await reportService.regenerateReport(req.params.interviewId, req.user.userId);
    res.json(result);
  } catch (err) {
    const status = err.message === 'Unauthorized' ? 403
      : err.message === 'Interview not found' ? 404
      : 500;
    res.status(status).json({ error: err.message });
  }
};

/**
 * GET /api/reports/stats
 * Aggregated statistics across all reports for this user
 */
export const getReportStatsController = async (req, res) => {
  try {
    const stats = await reportService.getReportStats(req.user.userId);
    res.json(stats);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
