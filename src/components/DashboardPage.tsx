import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Upload,
  FileCheck2,
} from 'lucide-react';
import { AuditLogEntry, ProductRecord } from '../types/catalog';
import {
  calculateProductCompleteness,
  isFieldProtected,
  isStandardPackSize,
  runDeterministicDuplicateCheck,
} from '../utils/catalogLogic';
import { ProductThumbnail } from './ProductThumbnail';

interface DashboardPageProps {
  products: ProductRecord[];
  auditLog: AuditLogEntry[];
  onOpenProducts: (
    filter?:
      | 'all'
      | 'incomplete'
      | 'duplicate'
      | 'missing_image'
      | 'needs_approval'
      | 'approved'
      | 'conflict',
  ) => void;
  onSelectProductForEnrich: (productId: string) => void;
  onOpenImportModal: () => void;
  onResetDemo: () => void;
}

export function DashboardPage({
  products,
  auditLog,
  onOpenProducts,
  onSelectProductForEnrich,
  onOpenImportModal,
  onResetDemo,
}: DashboardPageProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [brandFilter, setBrandFilter] = useState<string>('all');

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category.trim()) set.add(p.category.trim());
    });
    return Array.from(set).sort();
  }, [products]);

  const brands = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.brand.trim()) set.add(p.brand.trim());
    });
    return Array.from(set).sort();
  }, [products]);

  const filteredProducts = useMemo(() => {
    return products.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
      if (brandFilter !== 'all' && p.brand !== brandFilter) return false;
      return true;
    });
  }, [products, categoryFilter, brandFilter]);

  const stats = useMemo(() => {
    let scoreSum = 0;
    let missingDescription = 0;
    let missingIngredients = 0;
    let missingWarnings = 0;
    let missingPackSize = 0;
    let duplicateCount = 0;
    let missingImageCount = 0;
    let conflictCount = 0;
    let approvedCount = 0;

    const queue: Array<{
      product: ProductRecord;
      score: number;
      hasDuplicate: boolean;
      missingLabels: string[];
    }> = [];

    for (const product of filteredProducts) {
      const report = calculateProductCompleteness(product);
      scoreSum += report.score;

      const noDesc =
        !isFieldProtected(product, 'description', 'product_description') &&
        product.description.trim().length < 20;
      const noIng =
        !isFieldProtected(product, 'ingredients', 'active_ingredients') &&
        product.ingredients.trim().length < 4;
      const noWarn =
        !isFieldProtected(product, 'warnings', 'safety_warnings') &&
        product.warnings.trim().length < 8;
      const noPack =
        !isFieldProtected(product, 'pack_size', 'packsize', 'units') &&
        !isStandardPackSize(product.packSize);

      if (noDesc) missingDescription++;
      if (noIng) missingIngredients++;
      if (noWarn) missingWarnings++;
      if (noPack) missingPackSize++;

      if (!product.imageUrl) missingImageCount++;
      if (product.imageConflict && !product.imageConflictResolved) conflictCount++;
      if (product.status === 'approved') approvedCount++;

      const detDup =
        filteredProducts.length <= 250
          ? runDeterministicDuplicateCheck(product, filteredProducts)
          : [];
      const hasDup =
        product.status === 'duplicate' ||
        detDup.length > 0 ||
        (product.aiDuplicateMatches?.length ?? 0) > 0;
      if (hasDup) duplicateCount++;

      if (product.status !== 'approved' || hasDup || (product.imageConflict && !product.imageConflictResolved)) {
        queue.push({
          product,
          score: report.score,
          hasDuplicate: hasDup,
          missingLabels: report.missingFields.map((m) => m.label),
        });
      }
    }

    const total = filteredProducts.length;
    const qualityScore = total > 0 ? Math.round(scoreSum / total) : 0;

    queue.sort((a, b) => {
      const aConflict = a.product.imageConflict && !a.product.imageConflictResolved ? 1 : 0;
      const bConflict = b.product.imageConflict && !b.product.imageConflictResolved ? 1 : 0;
      if (aConflict !== bConflict) return bConflict - aConflict;
      if (a.hasDuplicate !== b.hasDuplicate) return a.hasDuplicate ? -1 : 1;
      return a.score - b.score;
    });

    return {
      total,
      qualityScore,
      missingDescription,
      missingIngredients,
      missingWarnings,
      missingPackSize,
      duplicateCount,
      missingImageCount,
      conflictCount,
      approvedCount,
      priorityQueue: queue.slice(0, 4),
    };
  }, [filteredProducts]);

  const last10Approvals = useMemo(
    () => auditLog.filter((entry) => entry.decision === 'approved').slice(0, 10),
    [auditLog],
  );

  const testMaskedLoadedCount = products.filter((p) => p.sourceDataset === 'test_masked').length;
  const nextToReview = stats.priorityQueue[0]?.product ?? filteredProducts[0];

  const missingCounters = [
    { label: 'Missing Descriptions', count: stats.missingDescription, filter: 'incomplete' as const },
    { label: 'Missing Ingredients', count: stats.missingIngredients, filter: 'incomplete' as const },
    { label: 'Missing Warnings', count: stats.missingWarnings, filter: 'incomplete' as const },
    { label: 'Missing / Unnormalized Pack Size', count: stats.missingPackSize, filter: 'incomplete' as const },
    { label: 'Duplicates', count: stats.duplicateCount, filter: 'duplicate' as const },
    { label: 'Missing Images', count: stats.missingImageCount, filter: 'missing_image' as const },
  ];

  return (
    <div className="space-y-6">
      {/* Top Filter & Dataset Bar */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:px-6 sm:py-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter dashboard by category"
              className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
            >
              <option value="all">All Categories ({categories.length})</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              value={brandFilter}
              onChange={(e) => setBrandFilter(e.target.value)}
              aria-label="Filter dashboard by brand"
              className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
            >
              <option value="all">All Brands ({brands.length})</option>
              {brands.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>

            {(categoryFilter !== 'all' || brandFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setCategoryFilter('all');
                  setBrandFilter('all');
                }}
                className="text-xs font-semibold text-[#007A33] hover:underline"
              >
                Clear filters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {testMaskedLoadedCount > 0
                ? `Test_Masked.csv: ${testMaskedLoadedCount} records`
                : `Demo catalog: ${products.length} SKUs`}
            </span>
            <button
              type="button"
              onClick={onOpenImportModal}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#007A33] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#007A33] hover:bg-emerald-50 transition-colors whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Import Challenge Files</span>
            </button>
          </div>
        </div>
      </section>

      {/* Catalog Quality Score Hero */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-semibold tracking-wide text-[#007A33]">
              Phase 1 Catalog Quality Overview
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl text-balance">
              Keep every Dis-Chem record verified, grounded, and human-approved
            </h1>
            <p className="text-sm leading-relaxed text-slate-600">
              AI drafts descriptions, ingredients, usage, warnings, and normalized pack sizes
              strictly from verified text, specs, and product images—with zero guessing.
            </p>
          </div>

          <div className="flex flex-col items-start gap-3 border-t border-slate-200 pt-5 lg:items-end lg:border-t-0 lg:pt-0">
            <div className="flex items-baseline gap-2">
              <span className="text-4xl font-bold tracking-tight text-slate-900 font-mono tabular-nums sm:text-5xl">
                {stats.qualityScore}%
              </span>
              <span className="text-sm font-medium text-slate-500">Catalog Quality Score</span>
            </div>

            <div className="w-full min-w-[220px] sm:w-64">
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-[#007A33] transition-all duration-300"
                  style={{ width: `${stats.qualityScore}%` }}
                />
              </div>
            </div>

            {nextToReview && (
              <button
                type="button"
                onClick={() => onSelectProductForEnrich(nextToReview.id)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#007A33] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#006128] transition-colors whitespace-nowrap shrink-0"
              >
                <span>Review Next ({nextToReview.record_id})</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Missing Field & Quality Counters */}
        <div className="mt-8 grid grid-cols-2 gap-4 border-t border-slate-200 pt-6 sm:grid-cols-3 lg:grid-cols-6 lg:gap-6">
          {missingCounters.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => onOpenProducts(item.filter)}
              className="text-left group focus:outline-none"
            >
              <div className="text-xs font-medium text-slate-500 group-hover:text-[#007A33] transition-colors">
                {item.label}
              </div>
              <div
                className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
                  item.count === 0
                    ? 'text-[#007A33]'
                    : item.label === 'Duplicates'
                      ? 'text-red-700'
                      : 'text-slate-900'
                }`}
              >
                {item.count}
              </div>
              <div className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums">
                of {stats.total} records
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Two-Column: Priority Queue + Last 10 Human Approvals */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Priority Queue */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Priority Review Queue</h2>
              <p className="text-xs text-slate-500">
                Image conflicts, duplicates, and lowest quality scores
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenProducts('all')}
              className="text-xs font-semibold text-[#007A33] hover:underline whitespace-nowrap"
            >
              View All ({stats.total})
            </button>
          </div>

          {stats.priorityQueue.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <CheckCircle2 className="h-10 w-10 text-[#007A33]" />
              <h3 className="mt-3 text-base font-semibold text-slate-900">
                All filtered products are approved
              </h3>
            </div>
          ) : (
            <div className="mt-2 divide-y divide-slate-200">
              {stats.priorityQueue.map(({ product, score, hasDuplicate, missingLabels }) => (
                <div
                  key={product.id}
                  className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <ProductThumbnail
                      imageUrl={product.imageUrl}
                      alt={product.standardizedTitle || product.name}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-slate-800">
                          {product.record_id}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{product.brand}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums font-medium text-slate-700">
                          {score}%
                        </span>
                      </div>
                      <h3 className="mt-0.5 truncate text-sm font-semibold text-slate-900">
                        {product.standardizedTitle || product.name}
                      </h3>
                      <p className="mt-1 text-xs text-slate-600">
                        {product.imageConflict && !product.imageConflictResolved ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>Conflict: Image vs source text mismatch</span>
                          </span>
                        ) : hasDuplicate ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-red-700">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>Duplicate candidate</span>
                          </span>
                        ) : (
                          <span>Missing: {missingLabels.join(' · ') || 'Ready for approval'}</span>
                        )}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectProductForEnrich(product.id)}
                    className="min-h-[38px] shrink-0 rounded-lg border border-[#007A33] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#007A33] hover:bg-emerald-50 transition-colors whitespace-nowrap self-start sm:self-center"
                  >
                    Enrich &amp; Approve
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-4 text-xs text-slate-500">
            <span>
              Approved: <strong className="font-mono tabular-nums text-slate-800">{stats.approvedCount}</strong> ·
              Conflicts: <strong className="font-mono tabular-nums text-red-700">{stats.conflictCount}</strong>
            </span>
            <button
              type="button"
              onClick={onResetDemo}
              className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-slate-900 transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Demo</span>
            </button>
          </div>
        </section>

        {/* Last 10 Human Approvals from Audit Log */}
        <section className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-6">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div className="flex items-center gap-2">
              <FileCheck2 className="h-4 w-4 text-[#007A33]" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Last 10 Human Approvals
                </h2>
                <p className="text-xs text-slate-500">Live entries from the audit log</p>
              </div>
            </div>
          </div>

          {last10Approvals.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              No human approvals recorded yet.
            </div>
          ) : (
            <div className="mt-2 divide-y divide-slate-100">
              {last10Approvals.map((entry) => (
                <div key={entry.id} className="py-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900 truncate">
                      <span className="font-mono text-[#007A33] mr-1.5">{entry.record_id}</span>
                      <span>{entry.productName}</span>
                    </div>
                    <span className="font-mono text-slate-500 whitespace-nowrap shrink-0">
                      {new Date(entry.timestamp).toLocaleString('en-ZA', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 text-slate-600">
                    <span className="font-mono text-slate-700">{entry.field_name}</span>
                    <span aria-hidden="true">·</span>
                    <span>Approved by {entry.who_approved}</span>
                  </div>
                  {entry.comment && (
                    <div className="mt-0.5 text-slate-500 truncate">“{entry.comment}”</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
