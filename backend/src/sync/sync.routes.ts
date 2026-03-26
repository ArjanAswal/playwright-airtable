import { Router } from 'express';
import { z } from 'zod';
import { syncBases, syncTableRecords, syncTables } from './sync.service.js';

export const syncRouter = Router();

const userSchema = z.object({ userId: z.string().min(1).default('default') });
const baseSchema = userSchema.extend({ baseId: z.string().min(1) });
const tableSchema = baseSchema.extend({ tableIdOrName: z.string().min(1) });

syncRouter.post('/bases', async (req, res) => {
  try {
    const { userId } = userSchema.parse(req.body ?? {});
    const result = await syncBases(userId);
    res.json(result);
  } catch (error) {
    res
      .status(400)
      .json({
        error: error instanceof Error ? error.message : 'Invalid request',
      });
  }
});

syncRouter.post('/tables', async (req, res) => {
  try {
    const { userId, baseId } = baseSchema.parse(req.body ?? {});
    const result = await syncTables(userId, baseId);
    res.json(result);
  } catch (error) {
    res
      .status(400)
      .json({
        error: error instanceof Error ? error.message : 'Invalid request',
      });
  }
});

syncRouter.post('/tickets', async (req, res) => {
  try {
    const { userId, baseId, tableIdOrName } = tableSchema.parse(req.body ?? {});
    const result = await syncTableRecords(
      userId,
      baseId,
      tableIdOrName,
      'tickets',
    );
    res.json(result);
  } catch (error) {
    res
      .status(400)
      .json({
        error: error instanceof Error ? error.message : 'Invalid request',
      });
  }
});

syncRouter.post('/users', async (req, res) => {
  try {
    const { userId, baseId } = baseSchema.parse(req.body ?? {});
    const result = await syncTableRecords(userId, baseId, 'Users', 'users');
    res.json(result);
  } catch (error) {
    res
      .status(400)
      .json({
        error: error instanceof Error ? error.message : 'Invalid request',
      });
  }
});
