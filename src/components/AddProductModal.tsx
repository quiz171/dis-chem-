import { useState, FormEvent } from 'react';
import { X } from 'lucide-react';
import { DISCHEM_CATEGORIES, ProductRecord } from '../types/catalog';

interface AddProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAdd: (product: ProductRecord) => void;
}

export function AddProductModal({ isOpen, onClose, onAdd }: AddProductModalProps) {
  const [recordId, setRecordId] = useState('');
  const [brand, setBrand] = useState('');
  const [name, setName] = useState('');
  const [gtin, setGtin] = useState('');
  const [rawPackSize, setRawPackSize] = useState('');
  const [category, setCategory] = useState<string>(DISCHEM_CATEGORIES[0]);
  const [sourceDescription, setSourceDescription] = useState('');
  const [doNotPredict, setDoNotPredict] = useState('');
  const [priceZar, setPriceZar] = useState('149.95');
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!recordId.trim() || !brand.trim() || !name.trim()) {
      setError('record_id, Brand, and Product Name are required.');
      return;
    }

    const cleanRecordId = recordId.trim();
    const parsedPrice = Number.parseFloat(priceZar);
    const protectedFields = doNotPredict
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean);

    const newProduct: ProductRecord = {
      id: `prod-${Date.now()}`,
      record_id: cleanRecordId,
      article_id: cleanRecordId,
      gtin: gtin.trim(),
      brand: brand.trim(),
      name: name.trim(),
      standardizedTitle: '',
      category,
      rawPackSize: rawPackSize.trim(),
      packSize: rawPackSize.trim(),
      priceZar: Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : 0,
      sourceDescription: sourceDescription.trim(),
      specs: rawPackSize.trim() ? { 'Pack Size': rawPackSize.trim() } : {},
      do_not_predict_fields: protectedFields,
      imageConflict: false,
      sourceDataset: 'demo',
      description: '',
      ingredients: '',
      usage: '',
      warnings: '',
      seoTitle: '',
      seoDescription: '',
      aiShoppingSummary: '',
      jsonLd: '',
      status: 'incomplete',
      aiEnriched: false,
    };

    onAdd(newProduct);
    setRecordId('');
    setBrand('');
    setName('');
    setGtin('');
    setRawPackSize('');
    setSourceDescription('');
    setDoNotPredict('');
    setError('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-sku-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 id="add-sku-title" className="text-lg font-semibold text-slate-900">
            Add Raw Product Record
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6">
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                record_id (article_id) *
              </label>
              <input
                type="text"
                value={recordId}
                onChange={(e) => setRecordId(e.target.value)}
                placeholder="e.g. DC-1310"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Brand *</label>
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="e.g. Vital"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Source Name / Title *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. VITAL OMEGA 3 CONCENTRATE 1000MG 60S"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Raw Pack Size
              </label>
              <input
                type="text"
                value={rawPackSize}
                onChange={(e) => setRawPackSize(e.target.value)}
                placeholder="e.g. 60s"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Price (ZAR)
              </label>
              <input
                type="number"
                step="0.01"
                value={priceZar}
                onChange={(e) => setPriceZar(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">GTIN</label>
              <input
                type="text"
                value={gtin}
                onChange={(e) => setGtin(e.target.value)}
                placeholder="600..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              Source Description / Specs
            </label>
            <textarea
              rows={2}
              value={sourceDescription}
              onChange={(e) => setSourceDescription(e.target.value)}
              placeholder="Paste verifiable supplier source text or specs..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
              >
                {DISCHEM_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                do_not_predict_fields (comma-separated)
              </label>
              <input
                type="text"
                value={doNotPredict}
                onChange={(e) => setDoNotPredict(e.target.value)}
                placeholder="e.g. warnings, ingredients"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[42px] rounded-lg bg-[#007A33] px-5 py-2 text-sm font-semibold text-white hover:bg-[#006128] transition-colors"
            >
              Add &amp; Open Enrichment
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
