import React, { useCallback, useEffect, useState } from 'react';
import { Bookmark, Flag, ImagePlus, MapPin, MessageSquare, Plus, Search, Trash2 } from 'lucide-react';
import type {
  AuthenticatedSessionUser,
  MarketplaceCategory,
  MarketplaceListingView,
  University,
} from '../../shared/types.ts';
import { api } from '../services/api.ts';
import { useDebouncedValue } from '../hooks/useDebouncedValue.ts';
import { appStore } from '../store/appStore.ts';
import { ResilientImage } from './Avatar.tsx';

interface MarketplaceViewProps {
  currentUser: AuthenticatedSessionUser | null;
  universities: University[];
  onRequireAuth: () => void;
  onContactSeller: (sellerId: string) => void;
}

export const MarketplaceView: React.FC<MarketplaceViewProps> = ({
  currentUser,
  universities,
  onRequireAuth,
  onContactSeller,
}) => {
  const [categories, setCategories] = useState<MarketplaceCategory[]>([]);
  const [listings, setListings] = useState<MarketplaceListingView[]>([]);
  const [universityId, setUniversityId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [q, setQ] = useState('');
  const debouncedQ = useDebouncedValue(q, 250);
  const [savedOnly, setSavedOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [newCategoryId, setNewCategoryId] = useState('cat_tech');
  const [priceNgn, setPriceNgn] = useState('25000');
  const [condition, setCondition] = useState<'new' | 'fairly_used' | 'used'>('fairly_used');
  const [campusLocation, setCampusLocation] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [reportingId, setReportingId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.getMarketplace(
        {
          universityId: universityId || undefined,
          categoryId: categoryId || undefined,
          q: debouncedQ || undefined,
          saved: savedOnly,
        },
        signal,
      );
      if (signal?.aborted) return;
      setCategories(res.categories);
      setListings(res.listings);
    } catch (err) {
      if ((err instanceof DOMException && err.name === 'AbortError') || signal?.aborted) return;
      setError(err instanceof Error ? err.message : 'Unable to load marketplace.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [universityId, categoryId, debouncedQ, savedOnly]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await api.createListing({
        title,
        description,
        categoryId: newCategoryId,
        priceNgn: Number(priceNgn) || 0,
        condition,
        campusLocation,
        imageUrl: imageUrl.trim() || undefined,
      });
      setListings((prev) => [res.listing, ...prev]);
      setShowCreate(false);
      setTitle('');
      setDescription('');
      setCampusLocation('');
      setImageUrl('');
      appStore.toast('Listing published to Marketplace.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to publish listing.';
      setError(msg);
      appStore.toast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleSave = async (id: string) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const res = await api.toggleSaveListing(id);
      setListings((prev) => prev.map((l) => (l.id === id ? res.listing : l)));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save listing.';
      setError(msg);
      appStore.toast(msg, 'error');
    }
  };

  const handleStatusChange = async (id: string, status: 'active' | 'reserved' | 'expired') => {
    try {
      const res = await api.updateListing(id, { status });
      setListings((prev) => prev.map((l) => (l.id === id ? res.listing : l)));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Update failed.';
      setError(msg);
      appStore.toast(msg, 'error');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteListing(id);
      setListings((prev) => prev.filter((l) => l.id !== id));
      appStore.toast('Listing removed.', 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delete failed.';
      setError(msg);
      appStore.toast(msg, 'error');
    }
  };

  const handleReport = async (id: string) => {
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      await api.submitReport({ targetType: 'listing', targetId: id, reason: reportReason });
      setReportingId(null);
      setReportReason('');
      appStore.toast('Report submitted for moderation.', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Report failed.';
      setError(msg);
      appStore.toast(msg, 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-neutral-200 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-xl font-bold text-neutral-950">Student Marketplace</h1>
            <p className="text-xs text-neutral-500 mt-1">
              Peer-to-peer campus listings with meetup locations. Inspect items physically on campus before exchange.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (!currentUser) {
                onRequireAuth();
                return;
              }
              setShowCreate((s) => !s);
            }}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-semibold rounded-xl whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Post Listing</span>
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search laptops, books, hostels..."
              className="w-full min-h-[40px] pl-9 pr-3 py-1.5 text-xs border border-neutral-200 rounded-xl"
            />
          </div>

          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="min-h-[40px] px-3 py-1.5 text-xs bg-white border border-neutral-200 rounded-xl"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={universityId}
            onChange={(e) => setUniversityId(e.target.value)}
            className="min-h-[40px] px-3 py-1.5 text-xs bg-white border border-neutral-200 rounded-xl"
          >
            <option value="">All Campuses</option>
            {universities.map((u) => (
              <option key={u.id} value={u.id}>
                {u.shortName} — {u.city}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              if (!currentUser) {
                onRequireAuth();
                return;
              }
              setSavedOnly((s) => !s);
            }}
            className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl border transition-colors ${
              savedOnly ? 'bg-neutral-900 text-white border-neutral-900' : 'bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>Saved Listings</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
      )}

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-4">
          <h2 className="font-display text-base font-bold text-neutral-950">Create Campus Listing</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Item title (e.g. HP EliteBook 840 G6)"
              className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
            />
            <select
              value={newCategoryId}
              onChange={(e) => setNewCategoryId(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              required
              min={0}
              value={priceNgn}
              onChange={(e) => setPriceNgn(e.target.value)}
              placeholder="Price in NGN"
              className="px-3 py-2 text-xs font-mono border border-neutral-300 rounded-xl"
            />
            <select
              value={condition}
              onChange={(e) => setCondition(e.target.value as 'new' | 'fairly_used' | 'used')}
              className="px-3 py-2 text-xs bg-white border border-neutral-300 rounded-xl"
            >
              <option value="new">Brand New</option>
              <option value="fairly_used">Fairly Used</option>
              <option value="used">Used</option>
            </select>
            <input
              type="text"
              required
              value={campusLocation}
              onChange={(e) => setCampusLocation(e.target.value)}
              placeholder="Campus meetup spot (e.g. Mellanby Hall, UI)"
              className="px-3 py-2 text-xs border border-neutral-300 rounded-xl"
            />
            <div className="flex gap-2">
              <input
                type="url"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="Image URL or upload from device"
                className="flex-1 px-3 py-2 text-xs border border-neutral-300 rounded-xl"
              />
              <label className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-2 border border-neutral-300 rounded-xl text-xs font-semibold cursor-pointer hover:bg-neutral-50 shrink-0">
                <ImagePlus className="w-4 h-4 text-emerald-800" />
                <span>{uploadingPhoto ? 'Uploading...' : 'Photo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setUploadingPhoto(true);
                    setError('');
                    try {
                      const uploaded = await api.uploadMedia(file, file.name);
                      setImageUrl(uploaded.url);
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Unable to upload photo.');
                    } finally {
                      setUploadingPhoto(false);
                    }
                  }}
                />
              </label>
            </div>
          </div>
          {imageUrl && (
            <ResilientImage
              src={imageUrl}
              alt="Listing preview"
              className="h-32 w-48 object-cover rounded-xl border border-neutral-200"
            />
          )}
          <textarea
            rows={3}
            required
            minLength={10}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe item condition, specifications, and inspection hours..."
            className="w-full p-3 text-xs border border-neutral-300 rounded-xl"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-3 py-2 text-xs text-neutral-600">
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 bg-emerald-800 text-white text-xs font-semibold rounded-xl"
            >
              {submitting ? 'Publishing...' : 'Publish Listing'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="bg-white border border-neutral-200 rounded-2xl p-4 animate-pulse space-y-3">
              <div className="h-40 bg-neutral-200 rounded-xl" />
              <div className="h-4 w-3/4 bg-neutral-200 rounded" />
              <div className="h-3 w-1/2 bg-neutral-100 rounded" />
            </div>
          ))}
        </div>
      ) : listings.length === 0 ? (
        <div className="bg-white border border-neutral-200 rounded-2xl p-8 text-center">
          <h3 className="font-display text-base font-semibold text-neutral-900">No marketplace items found</h3>
          <p className="text-xs text-neutral-500 mt-1">Adjust your filters or list a textbook, laptop, or hostel item.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {listings.map((item) => {
            const isSeller = currentUser?.id === item.seller.id;
            return (
              <article key={item.id} className="bg-white border border-neutral-200 rounded-2xl overflow-hidden flex flex-col justify-between">
                <div>
                  <ResilientImage
                    src={item.imageUrl}
                    alt={item.title}
                    className="w-full h-44 object-cover border-b border-neutral-200"
                  />
                  <div className="p-4">
                    <p className="text-xs text-neutral-500">
                      {item.categoryName} · {item.condition.replace('_', ' ')} · {item.status}
                    </p>
                    <h3 className="font-display text-sm font-bold text-neutral-950 mt-1 line-clamp-2">{item.title}</h3>
                    <p className="font-mono text-base font-bold text-emerald-800 mt-1.5 tabular-nums">
                      ₦{item.priceNgn.toLocaleString()}
                    </p>
                    <p className="text-xs text-neutral-600 mt-2 line-clamp-2">{item.description}</p>
                    <p className="text-xs text-neutral-500 mt-2.5 flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {item.campusLocation} · {item.universityShortName}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="px-4 pb-4 pt-3 border-t border-neutral-100 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs text-neutral-600">
                    <span className="truncate">Seller: {item.seller.displayName}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleToggleSave(item.id)}
                        className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg ${
                          item.isSaved ? 'text-emerald-800 bg-emerald-50' : 'text-neutral-500 hover:bg-neutral-100'
                        }`}
                        aria-label="Save listing"
                      >
                        <Bookmark className="w-4 h-4" />
                      </button>
                      {!isSeller && (
                        <button
                          type="button"
                          onClick={() => setReportingId(reportingId === item.id ? null : item.id)}
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-neutral-400 hover:bg-neutral-100"
                          aria-label="Report listing"
                        >
                          <Flag className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {reportingId === item.id && (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={reportReason}
                        onChange={(e) => setReportReason(e.target.value)}
                        placeholder="Report reason..."
                        className="flex-1 px-2.5 py-1 text-xs border border-neutral-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => void handleReport(item.id)}
                        className="px-2.5 py-1 bg-neutral-900 text-white text-xs rounded-lg"
                      >
                        Send
                      </button>
                    </div>
                  )}

                  {isSeller ? (
                    <div className="flex items-center gap-2">
                      <select
                        value={item.status}
                        onChange={(e) =>
                          void handleStatusChange(item.id, e.target.value as 'active' | 'reserved' | 'expired')
                        }
                        className="flex-1 min-h-[38px] px-2.5 text-xs bg-neutral-50 border border-neutral-200 rounded-xl"
                      >
                        <option value="active">Active</option>
                        <option value="reserved">Reserved</option>
                        <option value="expired">Expired</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item.id)}
                        className="min-h-[38px] px-3 text-xs text-red-700 border border-red-200 rounded-xl hover:bg-red-50 inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        if (!currentUser) {
                          onRequireAuth();
                          return;
                        }
                        onContactSeller(item.seller.id);
                      }}
                      className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold rounded-xl"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Contact Seller</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
