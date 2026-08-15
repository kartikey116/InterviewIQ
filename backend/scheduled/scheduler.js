/**
 * Scheduled Interview Tick Scheduler
 *
 * Runs every 60 seconds. Finds PENDING interviews whose scheduledAt has passed,
 * marks them READY, and pushes a WebSocket notification to the connected user.
 */
import { findDueInterviews, markScheduledInterviewReady, syncAndCleanScheduledInterviews } from './scheduled.service.js';
import { getWsClient } from '../ws/registry.js';

const TICK_INTERVAL_MS = 60_000; // 1 minute

export function startScheduler() {
  console.log('[scheduler] Started — checking for due interviews every 60s');

  const tick = async () => {
    try {
      // 1. Sync completed/cancelled states and expire outdated interviews
      await syncAndCleanScheduledInterviews();

      // 2. Process due interviews
      const due = await findDueInterviews();
      if (due.length === 0) return;

      console.log(`[scheduler] ${due.length} interview(s) due — marking READY`);

      for (const si of due) {
        try {
          await markScheduledInterviewReady(si.id);

          // Push WS notification to the connected user (if online)
          const ws = getWsClient(si.userId);
          if (ws && ws.readyState === 1 /* OPEN */) {
            ws.send(JSON.stringify({
              type: 'INTERVIEW_READY',
              scheduledInterviewId: si.id,
              targetDesignation: si.targetDesignation,
              message: `Your interview for "${si.targetDesignation}" is ready to start!`,
            }));
            console.log(`[scheduler] WS notification sent to user ${si.userId}`);
          } else {
            console.log(`[scheduler] User ${si.userId} not connected via WS — they'll see READY status on next page load`);
          }
        } catch (err) {
          console.error(`[scheduler] Failed to process scheduled interview ${si.id}:`, err.message);
        }
      }
    } catch (err) {
      console.error('[scheduler] Tick error:', err.message);
    }
  };

  // Run once immediately on startup (catches any missed intervals from downtime)
  tick();
  return setInterval(tick, TICK_INTERVAL_MS);
}
