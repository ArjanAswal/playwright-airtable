import { Router } from 'express';
import { z } from 'zod';
import {
  getSingleRecordRevisionHistory,
  getSyncedCollectionData,
  syncRevisionHistory,
  syncBases,
  syncTableRecords,
  syncTables,
  validateRevisionCookies,
} from './sync.service.js';

export const syncRouter = Router();

const airtableIdPattern = /^[a-zA-Z][a-zA-Z0-9]{2,}/;

const baseSchema = z.object({
  baseId: z
    .string()
    .min(1)
    .regex(airtableIdPattern, 'Invalid Airtable base ID'),
});
const tableSchema = baseSchema.extend({
  tableIdOrName: z.string().min(1).max(255),
});
const collectionDataSchema = tableSchema.extend({
  tableAliases: z.array(z.string().min(1).max(255)).max(20).optional(),
});
const revisionHistorySchema = collectionDataSchema.extend({
  recordId: z
    .string()
    .min(1)
    .regex(airtableIdPattern, 'Invalid Airtable record ID'),
});
const revisionCookieValidationSchema = z.object({
  recordId: z
    .string()
    .min(1)
    .regex(airtableIdPattern, 'Invalid Airtable record ID')
    .optional(),
});

syncRouter.post('/bases', async (req, res) => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ error: 'Unauthenticated request.' });
      return;
    }

    const result = await syncBases(userId);
    res.json(result);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Invalid request',
    });
  }
});

syncRouter.post('/tables', async (req, res) => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ error: 'Unauthenticated request.' });
      return;
    }

    const { baseId } = baseSchema.parse(req.body ?? {});
    const result = await syncTables(userId, baseId);
    res.json(result);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Invalid request',
    });
  }
});

syncRouter.post('/tickets', async (req, res) => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ error: 'Unauthenticated request.' });
      return;
    }

    const { baseId, tableIdOrName } = tableSchema.parse(req.body ?? {});
    const result = await syncTableRecords(
      userId,
      baseId,
      tableIdOrName,
      'tickets',
    );
    res.json(result);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Invalid request',
    });
  }
});

syncRouter.post('/users', async (req, res) => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ error: 'Unauthenticated request.' });
      return;
    }

    const { baseId } = baseSchema.parse(req.body ?? {});
    const result = await syncTableRecords(userId, baseId, 'Users', 'users');
    res.json(result);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Invalid request',
    });
  }
});

syncRouter.post('/collection-data', async (req, res) => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ error: 'Unauthenticated request.' });
      return;
    }

    const { baseId, tableIdOrName, tableAliases } = collectionDataSchema.parse(
      req.body ?? {},
    );
    const result = await getSyncedCollectionData(
      userId,
      baseId,
      tableIdOrName,
      tableAliases,
    );
    res.json(result);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Invalid request',
    });
  }
});

syncRouter.post('/revision-cookies/validate', async (req, res) => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ error: 'Unauthenticated request.' });
      return;
    }

    const { recordId } = revisionCookieValidationSchema.parse(req.body ?? {});
    const result = await validateRevisionCookies(userId, recordId);
    res.json(result);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Invalid request',
    });
  }
});

syncRouter.post('/revisions', async (req, res) => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ error: 'Unauthenticated request.' });
      return;
    }

    const { baseId, tableIdOrName, tableAliases } = collectionDataSchema.parse(
      req.body ?? {},
    );
    const result = await syncRevisionHistory(
      userId,
      baseId,
      tableIdOrName,
      tableAliases,
    );
    res.json(result);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Invalid request',
    });
  }
});

syncRouter.post('/revisions/history', async (req, res) => {
  try {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ error: 'Unauthenticated request.' });
      return;
    }

    const { baseId, tableIdOrName, tableAliases, recordId } =
      revisionHistorySchema.parse(req.body ?? {});
    const result = await getSingleRecordRevisionHistory(
      userId,
      baseId,
      tableIdOrName,
      recordId,
      tableAliases,
    );
    res.json(result);
  } catch (error) {
    res.status(400).json({
      error: error instanceof Error ? error.message : 'Invalid request',
    });
  }
});
