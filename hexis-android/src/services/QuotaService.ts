/**
 * QuotaService - Daily focus block quota tracking (excluding LIFE blocks).
 *
 * Requirements: FR-9 (Quota Tracking)
 * Design: Components §12.1
 */

import { dbService, ScheduleBlock, Task } from '../database';

export interface QuotaProgress {
  completed: number;
  total: number;
  percentage: number;
  met: boolean;
}

export function isFocusBlock(block: Pick<ScheduleBlock, 'block_type'>): boolean {
  return block.block_type !== 'LIFE';
}

export function computeQuotaProgress(
  blocks: ScheduleBlock[],
  tasksById: Record<string, Task>,
  completedBlockIds?: Set<string>
): QuotaProgress {
  const focusBlocks = blocks.filter(isFocusBlock);
  const total = focusBlocks.length;

  let completed = 0;
  for (const block of focusBlocks) {
    const taskDone = block.task_id ? tasksById[block.task_id]?.status === 'DONE' : false;
    const sessionCompleted = completedBlockIds ? completedBlockIds.has(block.id) : false;
    if (taskDone || sessionCompleted) {
      completed += 1;
    }
  }

  const percentage = total === 0 ? 0 : Math.min(100, Math.round((completed / total) * 100));
  const met = total > 0 && completed >= total;

  return {
    completed,
    total,
    percentage,
    met,
  };
}

/** Blocks with a session whose Focus has ended. */
export async function getCompletedBlockIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  try {
    if (!dbService.isInitialized()) return ids;
    const db = dbService.getConnection();
    const rows = await db.getAllAsync<{ payload: string }>(
      "SELECT payload FROM outbox_events WHERE event_type IN ('TIMER_FOCUS_END', 'TIMER_COMPLETED')"
    );
    for (const row of rows) {
      try {
        const parsed = JSON.parse(row.payload) as { block_id?: string };
        if (parsed.block_id) {
          ids.add(parsed.block_id);
        }
      } catch {
        // Ignore malformed payload
      }
    }
  } catch {
    // Safe fallback if outbox query fails
  }
  return ids;
}

export async function calculateDailyQuota(logicalDay: string): Promise<number> {
  const blocks = await dbService.getBlocksByDay(logicalDay);
  return blocks.filter(isFocusBlock).length;
}

export async function getCompletedBlocks(logicalDay: string): Promise<number> {
  const progress = await getQuotaProgress(logicalDay);
  return progress.completed;
}

export async function getQuotaProgress(logicalDay: string): Promise<QuotaProgress> {
  const [blocks, tasks, completedBlockIds] = await Promise.all([
    dbService.getBlocksByDay(logicalDay),
    dbService.getTasks(),
    getCompletedBlockIds(),
  ]);

  const tasksById: Record<string, Task> = {};
  for (const t of tasks) {
    tasksById[t.id] = t;
  }

  return computeQuotaProgress(blocks, tasksById, completedBlockIds);
}
