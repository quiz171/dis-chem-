import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { INITIAL_AUDIT_LOG, INITIAL_PRODUCTS } from './data/initialProducts';
import {
  AuditLogEntry,
  CatalogPage,
  ProductRecord,
  SubmissionFormatConfig,
} from './types/catalog';
import { DEFAULT_SUBMISSION_FORMAT } from './utils/catalogLogic';
import {
  buildSubmissionCsvString,
  triggerCsvDownload,
} from './utils/challengeImportExport';
import { storage } from './utils/storage';
import { DashboardPage } from './components/DashboardPage';
import { ProductFilterTab, ProductListPage } from './components/ProductListPage';
import { EnrichApprovePage } from './components/EnrichApprovePage';
import { AuditLogPage } from './components/AuditLogPage';
import { AddProductModal } from './components/AddProductModal';
import { ChallengeImportModal } from './components/ChallengeImportModal';

export default function App() {
  const [products, setProducts] = useState<ProductRecord[]>(INITIAL_PRODUCTS);
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>(INITIAL_AUDIT_LOG);
  const [imageMapping, setImageMapping] = useState<Record<string, string>>({});
  const [imagesMap, setImagesMap] = useState<Record<string, string>>({});
  const [submissionFormat, setSubmissionFormat] = useState<SubmissionFormatConfig>(
    DEFAULT_SUBMISSION_FORMAT,
  );
  const [guardrailText, setGuardrailText] = useState('');
  const [hydrated, setHydrated] = useState(false);

  const [activePage, setActivePage] = useState<CatalogPage>('dashboard');
  const [productFilter, setProductFilter] = useState<ProductFilterTab>('all');
  const [selectedProductId, setSelectedProductId] = useState<string>(
    INITIAL_PRODUCTS[0].id,
  );
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [exportWarning, setExportWarning] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [
        savedProducts,
        savedAudit,
        savedMapping,
        savedImages,
        savedFormat,
        savedGuardrail,
      ] = await Promise.all([
        storage.loadProducts(),
        storage.loadAuditLog(),
        storage.loadImageMapping(),
        storage.loadImagesMap(),
        storage.loadSubmissionFormat(),
        storage.loadGuardrailText(),
      ]);
      if (cancelled) return;

      if (savedProducts && savedProducts.length > 0) {
        setProducts(savedProducts);
        setSelectedProductId(savedProducts[0].id);
      }
      if (savedAudit) setAuditLog(savedAudit);
      if (savedMapping) setImageMapping(savedMapping);
      if (savedImages) setImagesMap(savedImages);
      if (savedFormat) setSubmissionFormat(savedFormat);
      if (savedGuardrail) setGuardrailText(savedGuardrail);
      setHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    storage.saveProducts(products);
  }, [products, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    storage.saveAuditLog(auditLog);
  }, [auditLog, hydrated]);

  const handleOpenProducts = (filter: ProductFilterTab = 'all') => {
    setProductFilter(filter);
    setActivePage('products');
  };

  const handleSelectProductForEnrich = (productId: string) => {
    setSelectedProductId(productId);
    setActivePage('enrich');
  };

  const handleOpenProductByRecordId = (recordId: string) => {
    const found = products.find((p) => p.record_id === recordId);
    if (found) {
      setSelectedProductId(found.id);
      setActivePage('enrich');
    }
  };

  const handleUpdateProduct = (updated: ProductRecord) => {
    setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  };

  const handleAppendAuditEntries = (entries: AuditLogEntry[]) => {
    setAuditLog((prev) => [...entries, ...prev]);
  };

  const handleAddProduct = (newProduct: ProductRecord) => {
    setProducts((prev) => [newProduct, ...prev]);
    setSelectedProductId(newProduct.id);
    setActivePage('enrich');
  };

  const handleImportTestMasked = (records: ProductRecord[]) => {
    setProducts(records);
    if (records[0]) setSelectedProductId(records[0].id);
    storage.saveProducts(records);
  };

  const handleImportImageMapping = (mapping: Record<string, string>) => {
    setImageMapping(mapping);
    storage.saveImageMapping(mapping);
    // Remap existing products
    setProducts((prev) =>
      prev.map((p) => {
        const mappedFile = mapping[p.record_id] || p.img_filename;
        const resolvedUrl = mappedFile
          ? imagesMap[mappedFile] || imagesMap[mappedFile.toLowerCase()] || p.imageUrl
          : p.imageUrl;
        return { ...p, img_filename: mappedFile, imageUrl: resolvedUrl };
      }),
    );
  };

  const handleImportImagesZip = (extracted: Record<string, string>) => {
    const merged = { ...imagesMap, ...extracted };
    setImagesMap(merged);
    storage.saveImagesMap(merged);
    // Attach resolved image URLs to products
    setProducts((prev) =>
      prev.map((p) => {
        const mappedFile = imageMapping[p.record_id] || p.img_filename;
        const resolvedUrl = mappedFile
          ? merged[mappedFile] || merged[mappedFile.toLowerCase()] || p.imageUrl
          : p.imageUrl;
        return { ...p, img_filename: mappedFile, imageUrl: resolvedUrl };
      }),
    );
  };

  const handleImportSubmissionFormat = (config: SubmissionFormatConfig) => {
    setSubmissionFormat(config);
    storage.saveSubmissionFormat(config);
  };

  const handleImportGuardrailText = (text: string) => {
    setGuardrailText(text);
    storage.saveGuardrailText(text);
  };

  const handleExportSubmissionCsv = () => {
    const testMaskedRows = products.filter((p) => p.sourceDataset === 'test_masked');
    if (testMaskedRows.length === 0) {
      setExportWarning(
        'Test_Masked.csv has not been uploaded yet. Upload Test_Masked.csv below to export the 1,157 official submission records, or download a preview CSV from the current catalog.',
      );
      setIsImportModalOpen(true);
      return;
    }
    setExportWarning('');
    const { csv } = buildSubmissionCsvString(products, submissionFormat, true);
    triggerCsvDownload(csv, 'submission.csv');
  };

  const handleExportPreviewCsv = () => {
    const { csv } = buildSubmissionCsvString(products, submissionFormat, false);
    triggerCsvDownload(csv, 'submission_preview.csv');
  };

  const handleResetDemo = async () => {
    await storage.clearAll();
    setProducts(INITIAL_PRODUCTS);
    setAuditLog(INITIAL_AUDIT_LOG);
    setImageMapping({});
    setImagesMap({});
    setSubmissionFormat(DEFAULT_SUBMISSION_FORMAT);
    setGuardrailText('');
    setSelectedProductId(INITIAL_PRODUCTS[0].id);
  };

  const testMaskedCount = products.filter((p) => p.sourceDataset === 'test_masked').length;

  const navItems: Array<{ id: CatalogPage; label: string }> = [
    { id: 'dashboard', label: 'Dashboard' },
    { id: 'products', label: 'Products' },
    { id: 'enrich', label: 'Enrich & Approve' },
    { id: 'audit', label: 'Audit Log' },
  ];

  return (
    <div className="min-h-screen bg-[#f8faf9] text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:gap-8 sm:px-6">
          <button
            type="button"
            onClick={() => setActivePage('dashboard')}
            className="flex items-center gap-2 text-base font-bold tracking-tight text-[#007A33] whitespace-nowrap shrink-0 sm:text-lg"
          >
            <svg
              className="h-5 w-5 shrink-0 text-[#007A33]"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M9.5 3h5v6.5H21v5h-6.5V21h-5v-6.5H3v-5h6.5V3z" />
            </svg>
            <span>Dis-Chem Catalog</span>
          </button>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
          >
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActivePage(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors ${
                  activePage === item.id
                    ? 'font-semibold text-[#007A33] after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-[#007A33]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleExportSubmissionCsv}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#007A33] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#006128] transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" />
              <span>Export Submission CSV</span>
            </button>
          </div>
        </div>

        <nav
          aria-label="Mobile page navigation"
          className="grid grid-cols-4 border-t border-slate-100 bg-white md:hidden"
        >
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActivePage(item.id)}
              className={`min-h-[42px] px-1.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${
                activePage === item.id
                  ? 'border-b-2 border-[#007A33] text-[#007A33] bg-emerald-50/40'
                  : 'text-slate-600'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        {activePage === 'dashboard' && (
          <DashboardPage
            products={products}
            auditLog={auditLog}
            onOpenProducts={handleOpenProducts}
            onSelectProductForEnrich={handleSelectProductForEnrich}
            onOpenImportModal={() => setIsImportModalOpen(true)}
            onResetDemo={handleResetDemo}
          />
        )}

        {activePage === 'products' && (
          <ProductListPage
            products={products}
            activeFilter={productFilter}
            onFilterChange={setProductFilter}
            onSelectProduct={handleSelectProductForEnrich}
            onOpenAddModal={() => setIsAddModalOpen(true)}
          />
        )}

        {activePage === 'enrich' && (
          <EnrichApprovePage
            products={products}
            selectedProductId={selectedProductId}
            submissionFormat={submissionFormat}
            guardrailText={guardrailText}
            onSelectProductId={setSelectedProductId}
            onUpdateProduct={handleUpdateProduct}
            onAppendAuditEntries={handleAppendAuditEntries}
            onBackToList={() => handleOpenProducts('all')}
          />
        )}

        {activePage === 'audit' && (
          <AuditLogPage
            auditLog={auditLog}
            onOpenProductByRecordId={handleOpenProductByRecordId}
          />
        )}
      </main>

      <AddProductModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onAdd={handleAddProduct}
      />

      <ChallengeImportModal
        isOpen={isImportModalOpen}
        onClose={() => {
          setIsImportModalOpen(false);
          setExportWarning('');
        }}
        testMaskedCount={testMaskedCount}
        imageMapping={imageMapping}
        imagesMap={imagesMap}
        submissionFormat={submissionFormat}
        guardrailText={guardrailText}
        onImportTestMasked={handleImportTestMasked}
        onImportImageMapping={handleImportImageMapping}
        onImportImagesZip={handleImportImagesZip}
        onImportSubmissionFormat={handleImportSubmissionFormat}
        onImportGuardrailText={handleImportGuardrailText}
        onExportSubmissionCsv={handleExportSubmissionCsv}
        onExportPreviewCsv={handleExportPreviewCsv}
        exportWarning={exportWarning}
      />
    </div>
  );
}
