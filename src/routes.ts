/**
 * HTTP routes, mounted under /tv. Paths follow Plex's provider spec.
 */
import { Router, Request, Response } from 'express';
import { getProviderResponse, PATHS } from './provider';
import { ProviderService, RequestOptions, Paging, NotFoundError, BadRequestError } from './service';
import { TvdbNotFoundError } from './tvdb/TvdbClient';
import { logger } from './util/logger';

/** Plex may send these as headers OR query params. */
function headerOrQuery(req: Request, name: string): string | undefined {
  const h = req.headers[name.toLowerCase()];
  if (typeof h === 'string' && h) return h;
  const q = req.query[name];
  return typeof q === 'string' && q ? q : undefined;
}

function options(req: Request): RequestOptions {
  // Plex's docs use both "episodeOrder" and "episodeOrdering"; accept either.
  const order = req.query.episodeOrder ?? req.query.episodeOrdering;
  return {
    plexLanguage: headerOrQuery(req, 'X-Plex-Language'),
    plexCountry: headerOrQuery(req, 'X-Plex-Country'),
    includeChildren: req.query.includeChildren === '1',
    episodeOrder: typeof order === 'string' && order ? order : undefined,
  };
}

function paging(req: Request): Paging {
  const size = parseInt(headerOrQuery(req, 'X-Plex-Container-Size') ?? '20', 10);
  const start = parseInt(headerOrQuery(req, 'X-Plex-Container-Start') ?? '1', 10);
  return {
    size: Number.isFinite(size) && size > 0 ? size : 20,
    start: Number.isFinite(start) && start > 0 ? start : 1,
  };
}

function sendError(res: Response, err: unknown, context: string): void {
  if (err instanceof NotFoundError || err instanceof TvdbNotFoundError) {
    res.status(404).json({ error: 'Not found', message: err.message });
  } else if (err instanceof BadRequestError) {
    res.status(400).json({ error: 'Bad request', message: err.message });
  } else {
    const message = err instanceof Error ? err.message : String(err);
    logger.error(`${context}: ${message}`);
    res.status(500).json({ error: 'Internal server error', message });
  }
}

export function createRoutes(service: ProviderService): Router {
  const router = Router();

  // Provider definition.
  router.get('/', (_req, res) => {
    res.json(getProviderResponse());
  });

  // Match. (POST, so it can't collide with GET /library/metadata/:ratingKey.)
  router.post(PATHS.MATCHES, async (req, res) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      // Accept the body either as JSON or as query params.
      const merged = { ...req.query, ...body } as Record<string, unknown>;
      const num = (v: unknown) => (v === undefined || v === '' ? undefined : Number(v));
      const result = await service.match(
        {
          type: Number(merged.type),
          title: merged.title as string | undefined,
          parentTitle: merged.parentTitle as string | undefined,
          grandparentTitle: merged.grandparentTitle as string | undefined,
          year: num(merged.year),
          guid: merged.guid as string | undefined,
          index: num(merged.index),
          parentIndex: num(merged.parentIndex),
          date: merged.date as string | undefined,
          filename: merged.filename as string | undefined,
          manual: num(merged.manual),
          includeChildren: num(merged.includeChildren),
          episodeOrder: (merged.episodeOrder ?? merged.episodeOrdering) as string | undefined,
        },
        options(req)
      );
      res.json(result);
    } catch (err) {
      sendError(res, err, 'match');
    }
  });

  router.get(`${PATHS.METADATA}/:ratingKey/children`, async (req, res) => {
    try {
      res.json(await service.getChildren(req.params.ratingKey, options(req), paging(req)));
    } catch (err) {
      sendError(res, err, 'children');
    }
  });

  router.get(`${PATHS.METADATA}/:ratingKey/grandchildren`, async (req, res) => {
    try {
      res.json(await service.getGrandchildren(req.params.ratingKey, options(req), paging(req)));
    } catch (err) {
      sendError(res, err, 'grandchildren');
    }
  });

  router.get(`${PATHS.METADATA}/:ratingKey`, async (req, res) => {
    try {
      res.json(await service.getMetadata(req.params.ratingKey, options(req)));
    } catch (err) {
      sendError(res, err, 'metadata');
    }
  });

  return router;
}
