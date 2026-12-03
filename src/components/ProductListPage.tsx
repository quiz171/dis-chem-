import { useMemo, useState } from 'react';
import {
  Search,
  AlertTriangle,
  CheckCircle2,
  Clock,
  XCircle,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { ProductRecord } from '../types/catalog';
import {
  calculateProductCompleteness,
  runDeterministicDuplicateCheck,
} from '../utils/catalogLogic';
import { ProductThumbnail } from './ProductThumbnail';

export type ProductFilterTab =
  | 'all'
  | 'incomplete'
  | 'duplicate'
  | 'missing_image'
  | 'needs_approval'
  | 'approved'
  | 'conflict';

interface ProductListPageProps {
  products: ProductRecord[];
  activeFilter: ProductFilterTab;
  onFilterChange: (filter: ProductFilterTab) => void;
  onSelectProduct: (productId: string) => void;
  onOpenAddModal: () => void;
}

const PAGE_SIZE = 50;

export function ProductListPage({
  products,
  activeFilter,
  onFilterChange,
  onSelectProduct,
  onOpenAddModal,
}: ProductListPageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const enrichedRows = useMemo(() => {
    const checkDuplicates = products.length <= 250;
    return products.map((product) => {
      const report = calculateProductCompleteness(product);
      const detDups = checkDuplicates
        ? runDeterministicDuplicateCheck(product, products)
        : [];
      const isDuplicate =
        product.status === 'duplicate' ||
        detDups.length > 0 ||
        (product.aiDuplicateMatches?.length ?? 0) > 0;
      const isConflict = product.imageConflict && !product.imageConflictResolved;
      const isMissingImage = !product.imageUrl;
      return {
        product,
        report,
        isDuplicate,
        isConflict,
        isMissingImage,
      };
    });
  }, [products]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedRows.filter(({ product, report, isDuplicate, isConflict, isMissingImage }) => {
      if (activeFilter === 'incomplete' && report.score === 100) return false;
      if (activeFilter === 'duplicate' && !isDuplicate) return false;
      if (activeFilter === 'missing_image' && !isMissingImage) return false;
      if (
        activeFilter === 'needs_approval' &&
        product.status !== 'needs_approval' &&
        !(report.score === 100 && product.status !== 'approved')
      ) {
        return false;
      }
      if (activeFilter === 'approved' && product.status !== 'approved') return false;
      if (activeFilter === 'conflict' && !isConflict) return false;

      if (q) {
        const hay = `${product.record_id} ${product.name} ${product.standardizedTitle} ${product.brand}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrichedRows, activeFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const tabs: Array<{ id: ProductFilterTab; label: string; count: number }> = [
    { id: 'all', label: 'All', count: enrichedRows.length },
    {
      id: 'incomplete',
      label: 'Incomplete',
      count: enrichedRows.filter((r) => r.report.score < 100).length,
    },
    {
      id: 'duplicate',
      label: 'Duplicate',
      count: enrichedRows.filter((r) => r.isDuplicate).length,
    },
    {
      id: 'missing_image',
      label: 'Missing Image',
      count: enrichedRows.filter((r) => r.isMissingImage).length,
    },
    {
      id: 'needs_approval',
      label: 'Needs Approval',
      count: enrichedRows.filter(
        (r) =>
          r.product.status === 'needs_approval' ||
          (r.report.score === 100 && r.product.status !== 'approved'),
      ).length,
    },
    {
      id: 'approved',
      label: 'Approved',
      count: enrichedRows.filter((r) => r.product.status === 'approved').length,
    },
    {
      id: 'conflict',
      label: 'Conflict',
      count: enrichedRows.filter((r) => r.isConflict).length,
    },
  ];

  const renderStatus = (product: ProductRecord, isConflict: boolean, isDuplicate: boolean) => {
    if (isConflict || product.status === 'conflict') {
      return (
        <span className="inline-flex items-center gap-1.5 text-red-700 font-semibold">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>Conflict</span>
        </span>
      );
    }
    if (product.status === 'approved') {
      return (
        <span className="inline-flex items-center gap-1.5 text-[#007A33] font-semibold">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>Approved</span>
        </span>
      );
    }
    if (product.status === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1.5 text-red-700 font-semibold">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>Rejected</span>
        </span>
      );
    }
    if (isDuplicate || product.status === 'duplicate') {
      return (
        <span className="inline-flex items-center gap-1.5 text-red-700 font-semibold">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>Duplicate</span>
        </span>
      );
    }
    if (product.status === 'needs_approval') {
      return (
        <span className="inline-flex items-center gap-1.5 text-amber-700 font-semibold">
          <Clock className="h-4 w-4 shrink-0" />
          <span>Needs Approval</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium">
        <Clock className="h-4 w-4 shrink-0" />
        <span>Incomplete</span>
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">Products</h1>
            <p className="mt-1 text-sm text-slate-600">
              Search by name, brand, or record_id. Click any product to inspect source text, specs,
              image, and AI draft.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAddModal}
            className="min-h-[40px] self-start rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap sm:self-auto"
          >
            + Add Product
          </button>
        </div>

        <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-slate-100 p-1">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  onFilterChange(tab.id);
                  setPage(1);
                }}
                className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search name, brand, record_id..."
              className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
            />
          </div>
        </div>
      </section>

      {filteredRows.length === 0 ? (
        <section className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <h2 className="text-base font-semibold text-slate-900">No matching products found</h2>
          <p className="mt-1 text-sm text-slate-500">
            Clear your search or switch the filter tab above.
          </p>
        </section>
      ) : (
        <>
          {/* Desktop Table */}
          <section className="hidden overflow-hidden rounded-xl border border-slate-200 bg-white lg:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3.5 pl-6 pr-3">Image</th>
                  <th className="px-4 py-3.5">Name &amp; record_id</th>
                  <th className="px-4 py-3.5">Brand</th>
                  <th className="px-4 py-3.5">Pack Size</th>
                  <th className="px-4 py-3.5 text-right">Quality</th>
                  <th className="py-3.5 pl-4 pr-6">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {pagedRows.map(({ product, report, isConflict, isDuplicate }) => (
                  <tr
                    key={product.id}
                    onClick={() => onSelectProduct(product.id)}
                    className="cursor-pointer hover:bg-emerald-50/35 transition-colors"
                  >
                    <td className="py-3.5 pl-6 pr-3">
                      <ProductThumbnail
                        imageUrl={product.imageUrl}
                        alt={product.standardizedTitle || product.name}
                        size="sm"
                      />
                    </td>
                    <td className="px-4 py-3.5 max-w-md">
                      <div className="font-semibold text-slate-900 truncate">
                        {product.standardizedTitle || product.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-slate-700">
                          {product.record_id}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{product.category}</span>
                        {product.img_filename && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono truncate max-w-[140px]">
                              {product.img_filename}
                            </span>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-sm text-slate-800 whitespace-nowrap">
                      {product.brand}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {product.packSize || product.rawPackSize || '—'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs font-bold tabular-nums text-slate-900">
                      {report.score}%
                    </td>
                    <td className="py-3.5 pl-4 pr-6 text-xs whitespace-nowrap">
                      {renderStatus(product, isConflict, isDuplicate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Mobile Cards */}
          <section className="space-y-3 lg:hidden">
            {pagedRows.map(({ product, report, isConflict, isDuplicate }) => (
              <button
                key={product.id}
                type="button"
                onClick={() => onSelectProduct(product.id)}
                className="w-full text-left rounded-xl border border-slate-200 bg-white p-4 hover:border-[#007A33] transition-colors"
              >
                <div className="flex items-start gap-3">
                  <ProductThumbnail
                    imageUrl={product.imageUrl}
                    alt={product.standardizedTitle || product.name}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold text-slate-700">
                        {product.record_id}
                      </span>
                      {renderStatus(product, isConflict, isDuplicate)}
                    </div>
                    <h2 className="mt-1 text-sm font-semibold text-slate-900">
                      {product.standardizedTitle || product.name}
                    </h2>
                    <div className="mt-1 text-xs text-slate-600">
                      {product.brand} · {product.packSize || product.rawPackSize || 'No pack size'} ·{' '}
                      <span className="font-mono font-semibold tabular-nums">{report.score}%</span>
                    </div>
                  </div>
                </div>
              </button>
            ))}
          </section>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-5 py-3 text-xs text-slate-600">
              <span className="font-mono tabular-nums">
                Showing {(safePage - 1) * PAGE_SIZE + 1}–
                {Math.min(safePage * PAGE_SIZE, filteredRows.length)} of {filteredRows.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                  <span>Prev</span>
                </button>
                <span className="font-mono tabular-nums font-semibold">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <span>Next</span>
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
