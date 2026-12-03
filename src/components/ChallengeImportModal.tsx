import { useState } from 'react';
import { X, Upload, CheckCircle2, FileSpreadsheet, FileArchive, FileJson, FileText, Loader2 } from 'lucide-react';
import { ProductRecord, SubmissionFormatConfig } from '../types/catalog';
import {
  parseImageMappingXlsx,
  parseProductImagesZip,
  parseSubmissionFormatJson,
  parseTestMaskedCsv,
} from '../utils/challengeImportExport';

interface ChallengeImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  testMaskedCount: number;
  imageMapping: Record<string, string>;
  imagesMap: Record<string, string>;
  submissionFormat: SubmissionFormatConfig;
  guardrailText: string;
  onImportTestMasked: (records: ProductRecord[]) => void;
  onImportImageMapping: (mapping: Record<string, string>) => void;
  onImportImagesZip: (images: Record<string, string>) => void;
  onImportSubmissionFormat: (config: SubmissionFormatConfig) => void;
  onImportGuardrailText: (text: string) => void;
  onExportSubmissionCsv: () => void;
  onExportPreviewCsv: () => void;
  exportWarning?: string;
}

export function ChallengeImportModal({
  isOpen,
  onClose,
  testMaskedCount,
  imageMapping,
  imagesMap,
  submissionFormat,
  guardrailText,
  onImportTestMasked,
  onImportImageMapping,
  onImportImagesZip,
  onImportSubmissionFormat,
  onImportGuardrailText,
  onExportSubmissionCsv,
  onExportPreviewCsv,
  exportWarning,
}: ChallengeImportModalProps) {
  const [busyStep, setBusyStep] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const uniqueImageCount = Object.keys(imagesMap).filter(
    (k) => k === k.toLowerCase(),
  ).length;

  const handleCsvUpload = async (file: File) => {
    setBusyStep('csv');
    setError('');
    setNotice('');
    try {
      const records = await parseTestMaskedCsv(file, imageMapping, imagesMap);
      onImportTestMasked(records);
      setNotice(`Loaded ${records.length} records from ${file.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse CSV file.');
    } finally {
      setBusyStep(null);
    }
  };

  const handleMappingUpload = async (file: File) => {
    setBusyStep('xlsx');
    setError('');
    setNotice('');
    try {
      const mapping = await parseImageMappingXlsx(file);
      onImportImageMapping(mapping);
      setNotice(`Loaded ${Object.keys(mapping).length} record-to-image mappings from ${file.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse image_mapping.xlsx.');
    } finally {
      setBusyStep(null);
    }
  };

  const handleZipUpload = async (file: File) => {
    setBusyStep('zip');
    setError('');
    setNotice('');
    try {
      const extracted = await parseProductImagesZip(file);
      onImportImagesZip(extracted);
      const count = Object.keys(extracted).filter((k) => k === k.toLowerCase()).length;
      setNotice(`Extracted ${count} product images from ${file.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extract product_images.zip.');
    } finally {
      setBusyStep(null);
    }
  };

  const handleSubmissionJsonUpload = async (file: File) => {
    setBusyStep('json');
    setError('');
    setNotice('');
    try {
      const config = await parseSubmissionFormatJson(file);
      onImportSubmissionFormat(config);
      setNotice(
        `Loaded ${config.fields.length} output fields from ${file.name}: ${config.fields
          .map((f) => f.key)
          .join(', ')}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse submission_format.json.');
    } finally {
      setBusyStep(null);
    }
  };

  const handleGuardrailPdfUpload = async (file: File) => {
    setBusyStep('pdf');
    setError('');
    setNotice('');
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.byteLength; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      const pdfBase64 = btoa(binary);

      const response = await fetch('/api/parse-guardrail', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pdfBase64 }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'Could not parse guardrail PDF.');
      }
      onImportGuardrailText(payload.guardrailText || '');
      setNotice(`Extracted guardrail rules from ${file.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse guardrail PDF.');
    } finally {
      setBusyStep(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-challenge-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="import-challenge-title" className="text-lg font-semibold text-slate-900">
              Challenge Dataset &amp; Format Files
            </h2>
            <p className="text-xs text-slate-500">
              Upload your Phase 1 dataset, image mapping, ZIP images, submission format, and
              guardrail PDF.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          {exportWarning && testMaskedCount === 0 && !notice && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
              {exportWarning}
            </div>
          )}
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-[#007A33]">
              {notice}
            </div>
          )}

          {/* 1. Test_Masked.csv */}
          <div className="flex flex-col gap-3 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-[#007A33]" />
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  Test_Masked.csv
                  {testMaskedCount > 0 && (
                    <span className="ml-2 font-mono text-xs font-semibold text-[#007A33]">
                      ({testMaskedCount} records loaded)
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  Imports the masked evaluation records with specs and do_not_predict_fields.
                </p>
              </div>
            </div>
            <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0">
              {busyStep === 'csv' ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#007A33]" />
              ) : (
                <Upload className="h-4 w-4 text-[#007A33]" />
              )}
              <span>Upload CSV</span>
              <input
                type="file"
                accept=".csv"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleCsvUpload(f);
                }}
              />
            </label>
          </div>

          {/* 2. image_mapping.xlsx */}
          <div className="flex flex-col gap-3 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <FileSpreadsheet className="mt-0.5 h-5 w-5 shrink-0 text-[#007A33]" />
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  image_mapping.xlsx
                  {Object.keys(imageMapping).length > 0 && (
                    <span className="ml-2 font-mono text-xs font-semibold text-[#007A33]">
                      ({Object.keys(imageMapping).length} mapped)
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  Maps each record_id to its img_filename inside product_images.zip.
                </p>
              </div>
            </div>
            <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0">
              {busyStep === 'xlsx' ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#007A33]" />
              ) : (
                <Upload className="h-4 w-4 text-[#007A33]" />
              )}
              <span>Upload XLSX</span>
              <input
                type="file"
                accept=".xlsx,.xls"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleMappingUpload(f);
                }}
              />
            </label>
          </div>

          {/* 3. product_images.zip */}
          <div className="flex flex-col gap-3 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <FileArchive className="mt-0.5 h-5 w-5 shrink-0 text-[#007A33]" />
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  product_images.zip
                  {uniqueImageCount > 0 && (
                    <span className="ml-2 font-mono text-xs font-semibold text-[#007A33]">
                      ({uniqueImageCount} images extracted)
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  Extracts product images locally so reviewers &amp; AI can inspect pack labels.
                </p>
              </div>
            </div>
            <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0">
              {busyStep === 'zip' ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#007A33]" />
              ) : (
                <Upload className="h-4 w-4 text-[#007A33]" />
              )}
              <span>Upload ZIP</span>
              <input
                type="file"
                accept=".zip"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleZipUpload(f);
                }}
              />
            </label>
          </div>

          {/* 4. submission_format.json */}
          <div className="flex flex-col gap-3 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <FileJson className="mt-0.5 h-5 w-5 shrink-0 text-[#007A33]" />
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  submission_format.json
                  <span className="ml-2 font-mono text-xs font-medium text-slate-600">
                    ({submissionFormat.fields.length} fields · {submissionFormat.fileName || 'default'})
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Enforces exact column names and empty types ([], {'{}'}, blank) for CSV export.
                </p>
              </div>
            </div>
            <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0">
              {busyStep === 'json' ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#007A33]" />
              ) : (
                <Upload className="h-4 w-4 text-[#007A33]" />
              )}
              <span>Upload JSON</span>
              <input
                type="file"
                accept=".json"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleSubmissionJsonUpload(f);
                }}
              />
            </label>
          </div>

          {/* 5. product_enrichment_guardrail.pdf */}
          <div className="flex flex-col gap-3 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <FileText className="mt-0.5 h-5 w-5 shrink-0 text-[#007A33]" />
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <span>product_enrichment_guardrail.pdf</span>
                  {guardrailText && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#007A33]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Active</span>
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500">
                  Extracts guardrail instructions and injects them into every AI Enrichment call.
                </p>
              </div>
            </div>
            <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0">
              {busyStep === 'pdf' ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#007A33]" />
              ) : (
                <Upload className="h-4 w-4 text-[#007A33]" />
              )}
              <span>Upload PDF</span>
              <input
                type="file"
                accept=".pdf"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleGuardrailPdfUpload(f);
                }}
              />
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-4">
          <div className="flex flex-wrap items-center gap-2">
            {testMaskedCount > 0 ? (
              <button
                type="button"
                onClick={() => {
                  onExportSubmissionCsv();
                  setNotice(`Exported submission.csv (${testMaskedCount} Test_Masked rows).`);
                }}
                className="min-h-[40px] rounded-lg border border-[#007A33] bg-white px-4 py-2 text-xs font-semibold text-[#007A33] hover:bg-emerald-50 transition-colors"
              >
                Export Submission CSV ({testMaskedCount} Test_Masked rows)
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onExportPreviewCsv();
                  setNotice('Exported submission_preview.csv using current catalog items.');
                }}
                className="min-h-[40px] rounded-lg border border-[#007A33] bg-white px-4 py-2 text-xs font-semibold text-[#007A33] hover:bg-emerald-50 transition-colors"
              >
                Download Preview CSV (Demo Rows)
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-lg bg-[#007A33] px-5 py-2 text-xs font-semibold text-white hover:bg-[#006128] transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
