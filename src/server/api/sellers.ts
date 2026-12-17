import { z } from 'zod';
import { sellerSignals, watchlistSellers } from '../../lib/watchlist';
import { AppError } from '../repository';
import { saveSellerSale } from '../seller-sales';
import {
  deleteSeller,
  editSeller,
  listSellerWatch,
  refreshSeller,
  registerSeller,
  removeListingReference,
  researchSellerListing,
  saveListingReference,
  saveSellerListingToWatchlist,
  setSellerListingStatus,
} from '../seller-watch';
import { importWatchlist, listWatchlist, promoteWatchlist, updateWatchlist } from '../watchlist';
import { json, type ApiSegments } from './http';

export async function handleSellersGet([area, id]: ApiSegments): Promise<Response | null> {
  if (area === 'seller-watch' && !id) return json(listSellerWatch());
  if (area === 'watchlist' && !id) return json({ items: listWatchlist() });
  if (area === 'watchlist' && id === 'sellers') {
    const items = listWatchlist();
    return json({ sellers: watchlistSellers(items), signals: sellerSignals(items) });
  }
  return null;
}

export async function handleSellersPost(
  [area, id, action, childId]: ApiSegments,
  body: unknown
): Promise<Response | null> {
  if (area === 'seller-watch') {
    if (!id) return json(registerSeller(body), 201);
    if (id === 'listings') {
      const listingId = z.uuid().parse(action);
      if (childId === 'research') return json(await researchSellerListing(listingId, body));
      if (childId === 'reference') return json(saveListingReference(listingId));
      if (childId === 'unreference') return json(removeListingReference(listingId));
      if (childId === 'save') return json(saveSellerListingToWatchlist(listingId));
      if (childId === 'ignore') return json(setSellerListingStatus(listingId, 'IGNORED'));
      if (childId === 'restore') return json(setSellerListingStatus(listingId, 'ACTIVE'));
      return null;
    }
    const sellerId = z.uuid().parse(id);
    if (action === 'sales') return json(saveSellerSale(sellerId, body));
    if (action === 'refresh') return json(await refreshSeller(sellerId));
    if (action === 'edit') return json(editSeller(sellerId, body));
    if (action === 'delete') return json(deleteSeller(sellerId));
  }
  if (area === 'watchlist') {
    if (id === 'import' && !action) return json(await importWatchlist(body));
    if (id === 'sync' && !action)
      throw new AppError(
        'eBayアカウント同期には追加設定が必要です。現在は商品URLから取り込めます',
        409
      );
    const watchId = z.uuid().parse(id);
    if (action === 'promote') return json(promoteWatchlist(watchId, body));
    if (action === 'edit') return json(updateWatchlist(watchId, body));
    if (action === 'ignore') return json(updateWatchlist(watchId, { status: 'ignored' }));
    if (action === 'review') return json(updateWatchlist(watchId, { status: 'reviewing' }));
  }
  return null;
}
