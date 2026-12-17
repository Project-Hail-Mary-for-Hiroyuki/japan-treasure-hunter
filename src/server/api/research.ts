import { z } from 'zod';
import { scenarioSchema } from '../../lib/model';
import { saveDemandObservation, saveDemandObservations } from '../demand';
import { ebay } from '../ebay';
import { recheckTreasure, saveProcurementSource } from '../intelligence';
import { keychain } from '../keychain';
import * as markets from '../market-profiles';
import * as repo from '../repository';
import { importResearch, promoteResearch, updateResearch } from '../research';
import { runWebResearch } from '../research-assistant';
import { discardScreenshot, recognizeScreenshot } from '../screenshot';
import { json, type ApiSegments } from './http';

export async function handleResearchGet([area, id]: ApiSegments): Promise<Response | null> {
  if (area === 'ebay' && id === 'status') return json(await keychain('status'));
  return null;
}

export async function handleResearchPost(
  [area, rawId, action, rawChildId]: ApiSegments,
  body: unknown
): Promise<Response | null> {
  if (area === 'web-research') return json(await runWebResearch(body));
  if (area === 'ebay') {
    if (rawId === 'credentials') return json(await ebay.saveCredentials(body));
    if (rawId === 'check') return json(await ebay.check());
    if (rawId === 'search') return json(await ebay.search(body));
    if (rawId === 'apply') {
      const x = z
        .object({
          productId: z.uuid(),
          selectionId: z.uuid(),
          revision: z.number().int(),
          buyerShippingUsd: z.string(),
          buyerTaxUsd: z.string(),
          shippingQuote: scenarioSchema.shape.shippingQuote,
        })
        .strict()
        .parse(body);
      return json(
        repo.saveEbayTrial(x.productId, ebay.selected(x.selectionId), {
          revision: x.revision,
          buyerShippingUsd: x.buyerShippingUsd,
          buyerTaxUsd: x.buyerTaxUsd,
          shippingQuote: x.shippingQuote,
        })
      );
    }
  }
  if (area === 'market-profiles') {
    if (!rawId) return json(markets.createProfile(body), 201);
    const profileId = z.uuid().parse(rawId);
    if (action === 'edit') return json(markets.updateProfile(profileId, body));
    if (action === 'comparables') return json(markets.saveComparable(profileId, body), 201);
    if (action === 'comparable-edit') {
      const comparableId = z.uuid().parse(rawChildId);
      return json(markets.saveComparable(profileId, body, comparableId));
    }
    if (action === 'sold-batches') return json(markets.importBatch(profileId, body), 201);
    if (action === 'sold-review') {
      const batchId = z.uuid().parse(rawChildId);
      return json(markets.reviewRow(profileId, batchId, body));
    }
  }
  if (area === 'demand-observations' && rawId === 'batch')
    return json(saveDemandObservations(body), 201);
  if (area === 'demand-observations' && !rawId) return json(saveDemandObservation(body), 201);
  if (area === 'procurement-sources' && !rawId) return json(saveProcurementSource(body), 201);
  if (area === 'treasures' && rawId && action === 'recheck') {
    const treasureId = z.uuid().parse(rawId);
    return json(recheckTreasure(treasureId));
  }
  if (area === 'research') {
    if (!rawId) return json(importResearch(body), 201);
    if (action === 'edit') return json(updateResearch(rawId, body));
    if (action === 'promote') return json(promoteResearch(rawId, body), 201);
  }
  if (area === 'screenshot') {
    if (!rawId) return json(await recognizeScreenshot(body));
    const draftId = z.uuid().parse(rawId);
    if (action === 'discard') {
      await discardScreenshot(draftId);
      return json({ ok: true });
    }
    if (action === 'register') return json(repo.registerScreenshot(draftId, body), 201);
  }
  return null;
}
