import { useEffect, useState } from 'react';
import {
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  ShieldCheck,
  Code2,
  Loader2,
  ArrowLeft,
  Lock,
  Image as ImageIcon,
  XCircle,
} from 'lucide-react';
import {
  AuditLogEntry,
  DISCHEM_CATEGORIES,
  DuplicateMatch,
  ProductRecord,
  SubmissionFormatConfig,
  ValidationIssue,
} from '../types/catalog';
import {
  buildProductJsonLd,
  calculateProductCompleteness,
  enforceDoNotPredict,
  isFieldProtected,
  runDeterministicDuplicateCheck,
  runDeterministicValidation,
} from '../utils/catalogLogic';

interface EnrichApprovePageProps {
  products: ProductRecord[];
  selectedProductId: string;
  submissionFormat: SubmissionFormatConfig;
  guardrailText: string;
  onSelectProductId: (id: string) => void;
  onUpdateProduct: (updated: ProductRecord) => void;
  onAppendAuditEntries: (entries: AuditLogEntry[]) => void;
  onBackToList: () => void;
}

async function resolveImageToBase64(
  imageUrl?: string,
): Promise<{ base64: string; mimeType: string } | null> {
  if (!imageUrl) return null;
  if (imageUrl.startsWith('data:')) {
    const match = imageUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return null;
    return { mimeType: match[1], base64: match[2] };
  }
  try {
    const res = await fetch(imageUrl);
    if (!res.ok) return null;
    const blob = await res.blob();
    const mimeType = blob.type || 'image/jpeg';
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    const base64 = dataUrl.split(',')[1] || '';
    return base64 ? { base64, mimeType } : null;
  } catch {
    return null;
  }
}

export function EnrichApprovePage({
  products,
  selectedProductId,
  submissionFormat,
  guardrailText,
  onSelectProductId,
  onUpdateProduct,
  onAppendAuditEntries,
  onBackToList,
}: EnrichApprovePageProps) {
  const sourceProduct = products.find((p) => p.id === selectedProductId) ?? products[0];

  const [draft, setDraft] = useState<ProductRecord>(sourceProduct);
  const [baseline, setBaseline] = useState<ProductRecord>(sourceProduct);
  const [reviewerName, setReviewerName] = useState(
    sourceProduct?.approvedBy || 'N. Govender (Catalog Pharmacist)',
  );
  const [comment, setComment] = useState(sourceProduct?.reviewNotes || '');
  const [isEnriching, setIsEnriching] = useState(false);
  const [apiError, setApiError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  const [copiedJsonLd, setCopiedJsonLd] = useState(false);
  const [showJsonLd, setShowJsonLd] = useState(true);
  const [ackDuplicate, setAckDuplicate] = useState(false);

  useEffect(() => {
    if (!sourceProduct) return;
    setDraft(sourceProduct);
    setBaseline(sourceProduct);
    setReviewerName(sourceProduct.approvedBy || 'N. Govender (Catalog Pharmacist)');
    setComment(sourceProduct.reviewNotes || '');
    setApiError('');
    setStatusNotice('');
    setAckDuplicate(Boolean(sourceProduct.duplicateAcknowledgeNote));
  }, [sourceProduct]);

  if (!draft) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <p className="text-sm text-slate-600">No products available in the catalog.</p>
      </div>
    );
  }

  const liveJsonLd = buildProductJsonLd(draft);
  const draftWithLiveJsonLd: ProductRecord = enforceDoNotPredict({
    ...draft,
    article_id: draft.record_id,
    jsonLd: draft.jsonLd.trim() ? liveJsonLd : '',
  });

  const completeness = calculateProductCompleteness(draftWithLiveJsonLd);
  const deterministicDuplicates =
    products.length <= 250
      ? runDeterministicDuplicateCheck(draftWithLiveJsonLd, products)
      : [];
  const deterministicValidations = runDeterministicValidation(draftWithLiveJsonLd);

  const allDuplicates: DuplicateMatch[] = [...deterministicDuplicates];
  if (draft.aiDuplicateMatches) {
    for (const aiMatch of draft.aiDuplicateMatches) {
      if (!allDuplicates.some((d) => d.matchedRecordId === aiMatch.matchedRecordId)) {
        allDuplicates.push(aiMatch);
      }
    }
  }

  const taggedDeterministicValidations = deterministicValidations.map((v) => ({
    ...v,
    source: 'rule' as const,
    aiIndex: -1,
  }));

  const taggedAiValidations: Array<ValidationIssue & { source: 'ai'; aiIndex: number }> = [];
  if (draft.aiValidationIssues) {
    draft.aiValidationIssues.forEach((aiIssue, aiIndex) => {
      if (
        !taggedDeterministicValidations.some(
          (v) => v.field === aiIssue.field && v.message === aiIssue.message,
        )
      ) {
        taggedAiValidations.push({ ...aiIssue, source: 'ai', aiIndex });
      }
    });
  }

  const allValidations = [...taggedDeterministicValidations, ...taggedAiValidations];

  const hasUnresolvedConflict = draft.imageConflict && !draft.imageConflictResolved;
  const hasBlockingErrors = allValidations.some((v) => v.severity === 'error');
  const hasUnacknowledgedDuplicates = allDuplicates.length > 0 && !ackDuplicate;

  // Notice: under strict anti-hallucination rules, if a detail cannot be verified it stays blank,
  // so Human Approval requires: no unresolved Conflict, no unresolved Duplicates, no blocking errors,
  // and a named reviewer!
  const canApproveAndPublish =
    !hasUnresolvedConflict &&
    !hasBlockingErrors &&
    !hasUnacknowledgedDuplicates &&
    reviewerName.trim().length > 1;

  const updateField = <K extends keyof ProductRecord>(key: K, value: ProductRecord[K]) => {
    setDraft((prev) => {
      const next = { ...prev, [key]: value };
      if (prev.jsonLd.trim()) {
        next.jsonLd = buildProductJsonLd(next);
      }
      return enforceDoNotPredict(next);
    });
    setStatusNotice('');
  };

  const handleEnrichWithAI = async () => {
    setIsEnriching(true);
    setApiError('');
    setStatusNotice('');

    try {
      const imagePayload = await resolveImageToBase64(draft.imageUrl);
      const catalogSummary = products
        .filter((p) => p.id !== draft.id)
        .slice(0, 60)
        .map((p) => ({
          id: p.id,
          record_id: p.record_id,
          gtin: p.gtin,
          brand: p.brand,
          name: p.standardizedTitle || p.name,
          packSize: p.packSize || p.rawPackSize,
          category: p.category,
        }));

      const response = await fetch('/api/enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product: draft,
          catalogSummary,
          imageBase64: imagePayload?.base64,
          imageMimeType: imagePayload?.mimeType,
          guardrailText,
          submissionFormatFields: submissionFormat.fields.map((f) => f.key),
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || 'AI Enrichment failed.');
      }

      const enriched = payload.enriched;
      const imageConflictDetected = Boolean(enriched.imageConflict);

      let updatedDraft: ProductRecord = {
        ...draft,
        article_id: draft.record_id,
        standardizedTitle: enriched.standardizedTitle || draft.standardizedTitle,
        category: enriched.standardizedCategory || draft.category,
        packSize: enriched.packSize ?? draft.packSize,
        description: enriched.description ?? draft.description,
        ingredients: enriched.ingredients ?? draft.ingredients,
        usage: enriched.usage ?? draft.usage,
        warnings: enriched.warnings ?? draft.warnings,
        seoTitle: enriched.seoTitle ?? draft.seoTitle,
        seoDescription: enriched.seoDescription ?? draft.seoDescription,
        aiShoppingSummary: enriched.aiShoppingSummary ?? draft.aiShoppingSummary,
        imageConflict: imageConflictDetected || draft.imageConflict,
        imageConflictReason:
          enriched.imageConflictReason || draft.imageConflictReason || '',
        imageConflictResolved: imageConflictDetected ? false : draft.imageConflictResolved,
        aiEnriched: true,
        lastEnrichedAt: new Date().toISOString(),
        aiDuplicateMatches: Array.isArray(enriched.duplicateMatches)
          ? enriched.duplicateMatches
          : [],
        aiValidationIssues: Array.isArray(enriched.validationIssues)
          ? enriched.validationIssues
          : [],
        status: imageConflictDetected
          ? 'conflict'
          : (enriched.duplicateMatches?.length ?? 0) > 0
            ? 'duplicate'
            : 'needs_approval',
      };

      updatedDraft = enforceDoNotPredict(updatedDraft);
      if (
        updatedDraft.seoTitle.trim() ||
        updatedDraft.description.trim() ||
        updatedDraft.standardizedTitle.trim()
      ) {
        updatedDraft.jsonLd = buildProductJsonLd(updatedDraft);
      }

      setDraft(updatedDraft);
      onUpdateProduct(updatedDraft);
      setStatusNotice(
        imageConflictDetected
          ? 'AI detected an Image vs Text Conflict. Please review before approving.'
          : 'AI draft ready. Unverified fields were left blank per guardrail rules.',
      );
    } catch (err: unknown) {
      setApiError(
        err instanceof Error ? err.message : 'Unable to reach AI enrichment service.',
      );
    } finally {
      setIsEnriching(false);
    }
  };

  const buildAuditDiffEntries = (
    decision: 'approved' | 'rejected',
    nextProduct: ProductRecord,
    reviewComment: string,
  ): AuditLogEntry[] => {
    const now = new Date().toISOString();
    const trackedFields: Array<{ key: keyof ProductRecord; label: string }> = [
      { key: 'standardizedTitle', label: 'standardizedTitle' },
      { key: 'category', label: 'category' },
      { key: 'packSize', label: 'packSize' },
      { key: 'description', label: 'description' },
      { key: 'ingredients', label: 'ingredients' },
      { key: 'usage', label: 'usage' },
      { key: 'warnings', label: 'warnings' },
      { key: 'seoTitle', label: 'seoTitle' },
      { key: 'seoDescription', label: 'seoDescription' },
      { key: 'status', label: 'status' },
    ];

    const entries: AuditLogEntry[] = [];
    for (const f of trackedFields) {
      const oldVal = String(baseline[f.key] ?? '');
      const newVal = String(nextProduct[f.key] ?? '');
      if (oldVal !== newVal) {
        entries.push({
          id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          record_id: nextProduct.record_id,
          productName: nextProduct.standardizedTitle || nextProduct.name,
          decision,
          field_name: f.label,
          old_value: oldVal,
          new_value: newVal,
          who_approved: reviewerName.trim(),
          timestamp: now,
          comment: reviewComment,
        });
      }
    }

    if (entries.length === 0) {
      entries.push({
        id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        record_id: nextProduct.record_id,
        productName: nextProduct.standardizedTitle || nextProduct.name,
        decision,
        field_name: 'record_decision',
        old_value: baseline.status,
        new_value: nextProduct.status,
        who_approved: reviewerName.trim(),
        timestamp: now,
        comment: reviewComment,
      });
    }

    return entries;
  };

  const handleApproveAndPublish = () => {
    if (!canApproveAndPublish) return;
    const next: ProductRecord = enforceDoNotPredict({
      ...draft,
      article_id: draft.record_id,
      jsonLd: liveJsonLd,
      aiValidationIssues: [],
      status: 'approved',
      approvedBy: reviewerName.trim(),
      approvedAt: new Date().toISOString(),
      reviewNotes: comment.trim(),
      duplicateAcknowledgeNote: ackDuplicate ? 'Confirmed distinct by reviewer' : undefined,
    });

    const auditEntries = buildAuditDiffEntries(
      'approved',
      next,
      comment.trim() || 'Verified and approved by human reviewer.',
    );

    setDraft(next);
    setBaseline(next);
    onUpdateProduct(next);
    onAppendAuditEntries(auditEntries);
    setStatusNotice(`Approved & published by ${reviewerName.trim()} (${auditEntries.length} audit entries logged).`);
  };

  const handleReject = () => {
    if (!comment.trim()) {
      setApiError('Please enter a review comment explaining why this record is being rejected.');
      return;
    }
    setApiError('');
    const next: ProductRecord = {
      ...draft,
      status: 'rejected',
      reviewNotes: comment.trim(),
    };
    const auditEntries = buildAuditDiffEntries('rejected', next, comment.trim());
    setDraft(next);
    setBaseline(next);
    onUpdateProduct(next);
    onAppendAuditEntries(auditEntries);
    setStatusNotice(`Rejected and logged to Audit Log by ${reviewerName.trim()}.`);
  };

  const handleSaveDraft = () => {
    const next: ProductRecord = enforceDoNotPredict({
      ...draft,
      article_id: draft.record_id,
      jsonLd: draft.jsonLd.trim() ? liveJsonLd : '',
      reviewNotes: comment.trim(),
      status: draft.imageConflict && !draft.imageConflictResolved ? 'conflict' : 'needs_approval',
    });
    setDraft(next);
    onUpdateProduct(next);
    setStatusNotice('Draft saved locally (not yet published).');
  };

  const handleToggleConflictResolved = () => {
    const next: ProductRecord = {
      ...draft,
      imageConflict: true,
      imageConflictResolved: !draft.imageConflictResolved,
      status: !draft.imageConflictResolved ? 'needs_approval' : 'conflict',
    };
    setDraft(next);
    onUpdateProduct(next);
  };

  const handleFlagManualConflict = () => {
    const next: ProductRecord = {
      ...draft,
      imageConflict: true,
      imageConflictResolved: false,
      imageConflictReason:
        draft.imageConflictReason || 'Flagged manually by human reviewer: image conflicts with text/specs.',
      status: 'conflict',
    };
    setDraft(next);
    onUpdateProduct(next);
    setStatusNotice('Flagged as Image/Text Conflict. Approval blocked until resolved.');
  };

  const handleDismissAiValidation = (aiIndex: number) => {
    const nextIssues = (draft.aiValidationIssues ?? []).filter((_, idx) => idx !== aiIndex);
    const next = { ...draft, aiValidationIssues: nextIssues };
    setDraft(next);
    onUpdateProduct(next);
  };

  const handleCopyJsonLd = async () => {
    try {
      await navigator.clipboard.writeText(liveJsonLd);
      setCopiedJsonLd(true);
      setTimeout(() => setCopiedJsonLd(false), 2000);
    } catch {
      // ignore
    }
  };

  const specEntries = Object.entries(draft.specs || {});
  const descLocked = isFieldProtected(draft, 'description', 'product_description');
  const ingLocked = isFieldProtected(draft, 'ingredients', 'active_ingredients');
  const usageLocked = isFieldProtected(draft, 'usage', 'directions', 'usage_instructions');
  const warnLocked = isFieldProtected(draft, 'warnings', 'safety_warnings');
  const packLocked = isFieldProtected(draft, 'pack_size', 'packsize', 'units');

  return (
    <div className="space-y-6">
      {/* Top Product Switcher & AI Trigger */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <button
                type="button"
                onClick={onBackToList}
                className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-[#007A33]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Products</span>
              </button>
              <span aria-hidden="true">/</span>
              <span className="font-mono font-semibold text-slate-800">
                record_id: {draft.record_id}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums font-semibold text-[#007A33]">
                {completeness.score}% quality
              </span>
            </div>

            <select
              value={draft.id}
              onChange={(e) => onSelectProductId(e.target.value)}
              aria-label="Select product"
              className="min-h-[40px] w-full max-w-xl rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
            >
              {products.slice(0, 200).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.record_id} — {p.standardizedTitle || p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleEnrichWithAI}
              disabled={isEnriching}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#007A33] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#006128] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {isEnriching ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Enriching with AI...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Enrich with AI</span>
                </>
              )}
            </button>
          </div>
        </div>

        {apiError && (
          <div className="mt-4 flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 sm:flex-row sm:items-center sm:justify-between">
            <span>{apiError}</span>
            <button
              type="button"
              onClick={handleEnrichWithAI}
              disabled={isEnriching}
              className="min-h-[34px] shrink-0 self-start rounded-md border border-red-300 bg-white px-3 py-1 text-xs font-semibold text-red-800 hover:bg-red-50 sm:self-auto"
            >
              Retry AI Enrichment
            </button>
          </div>
        )}

        {statusNotice && (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-[#007A33]">
            {statusNotice}
          </div>
        )}
      </section>

      {/* Side-by-Side: Product Image + Source Text & Specs */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-[#007A33]" />
            <h2 className="text-base font-semibold text-slate-900">
              Source Text, Specs &amp; Image Verification
            </h2>
          </div>
          <button
            type="button"
            onClick={handleFlagManualConflict}
            className="min-h-[32px] rounded-md border border-red-200 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
          >
            Flag Image Conflict
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-12">
          {/* Product Image Viewer */}
          <div className="md:col-span-4 flex flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50/50 p-4">
            {draft.imageUrl ? (
              <img
                src={draft.imageUrl}
                alt={draft.standardizedTitle || draft.name}
                referrerPolicy="no-referrer"
                className="max-h-56 w-auto rounded-lg object-contain"
              />
            ) : (
              <div className="flex h-44 flex-col items-center justify-center text-center text-xs text-slate-500">
                <ImageIcon className="h-8 w-8 text-slate-400 mb-2" />
                <span>No mapped image for {draft.record_id}</span>
              </div>
            )}
            <div className="mt-2 text-center font-mono text-xs text-slate-500">
              {draft.img_filename || 'No img_filename mapped'}
            </div>
          </div>

          {/* Source Text, Specs & Guardrail Locks */}
          <div className="md:col-span-8 space-y-3 text-xs">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div>
                <span className="font-semibold text-slate-500">article_id (preserved):</span>{' '}
                <span className="font-mono font-semibold text-slate-900">{draft.article_id}</span>
              </div>
              <div>
                <span className="font-semibold text-slate-500">Raw Pack Size:</span>{' '}
                <span className="font-mono text-slate-900">{draft.rawPackSize || '—'}</span>
              </div>
            </div>

            <div>
              <span className="font-semibold text-slate-500">Source Name:</span>{' '}
              <span className="font-mono text-slate-900">{draft.name}</span>
            </div>

            <div>
              <span className="font-semibold text-slate-500">Source Description:</span>
              <p className="mt-0.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-slate-800 leading-relaxed">
                {draft.sourceDescription || 'No source description provided.'}
              </p>
            </div>

            {specEntries.length > 0 && (
              <div>
                <span className="font-semibold text-slate-500">Source Specs:</span>
                <div className="mt-1 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {specEntries.map(([k, v]) => (
                    <div
                      key={k}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5"
                    >
                      <span className="font-semibold text-slate-700">{k}:</span>{' '}
                      <span className="text-slate-800">{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {draft.do_not_predict_fields.length > 0 && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                <Lock className="h-4 w-4 shrink-0" />
                <span>
                  <strong>do_not_predict_fields:</strong>{' '}
                  <span className="font-mono">{draft.do_not_predict_fields.join(', ')}</span> —
                  must remain blank.
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Image vs Text Conflict Alert */}
        {draft.imageConflict && (
          <div
            className={`mt-4 flex flex-col gap-3 rounded-lg border p-4 text-xs sm:flex-row sm:items-center sm:justify-between ${
              draft.imageConflictResolved
                ? 'border-emerald-200 bg-emerald-50 text-[#007A33]'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-bold">
                  {draft.imageConflictResolved
                    ? 'Conflict Resolved by Human Reviewer'
                    : 'Conflict: Product Image vs Source Text/Specs'}
                </div>
                <p className="mt-0.5">{draft.imageConflictReason}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleConflictResolved}
              className="min-h-[34px] shrink-0 self-start rounded-md border border-slate-300 bg-white px-3 py-1 font-semibold text-slate-800 hover:bg-slate-50 sm:self-auto"
            >
              {draft.imageConflictResolved ? 'Re-open Conflict' : 'Mark Conflict Resolved'}
            </button>
          </div>
        )}
      </section>

      {/* Main Two-Column Review Form & Approval Gate */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <div className="space-y-6 lg:col-span-8">
          {/* Duplicate & Validation Check */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#007A33]" />
                <h2 className="text-base font-semibold text-slate-900">
                  Duplicate &amp; Validation Check
                </h2>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {allDuplicates.length} duplicate · {allValidations.length} notes
              </span>
            </div>

            {allDuplicates.length === 0 && allValidations.length === 0 ? (
              <div className="mt-4 flex items-center gap-2 text-sm font-medium text-[#007A33]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>No duplicate records or validation errors detected.</span>
              </div>
            ) : (
              <div className="mt-4 space-y-2.5">
                {allDuplicates.map((dup) => (
                  <div
                    key={`${dup.matchedRecordId}-${dup.reason}`}
                    className="rounded-lg border border-red-200 bg-red-50/70 p-3.5 text-xs text-red-800"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <span className="font-semibold">
                        Duplicate Match: {dup.matchedRecordId} ({dup.confidence})
                      </span>
                      <button
                        type="button"
                        onClick={() => setAckDuplicate((v) => !v)}
                        className="min-h-[32px] self-start rounded-md border border-red-300 bg-white px-2.5 py-1 font-semibold text-red-800 hover:bg-red-50"
                      >
                        {ackDuplicate ? 'Distinct Record Confirmed' : 'Confirm Distinct Record'}
                      </button>
                    </div>
                    <p className="mt-1">
                      {dup.matchedTitle} — {dup.reason}
                    </p>
                  </div>
                ))}

                {allValidations.map((issue, idx) => (
                  <div
                    key={`${issue.field}-${idx}`}
                    className={`flex items-start justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs ${
                      issue.severity === 'error'
                        ? 'border-red-200 bg-red-50/60 text-red-800'
                        : 'border-amber-200 bg-amber-50/60 text-amber-800'
                    }`}
                  >
                    <div>
                      <span className="font-semibold">{issue.field}:</span> {issue.message}
                    </div>
                    {issue.source === 'ai' && (
                      <button
                        type="button"
                        onClick={() => handleDismissAiValidation(issue.aiIndex)}
                        className="shrink-0 rounded border border-slate-300 bg-white px-2 py-0.5 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Verify
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* AI Draft Fields */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <h2 className="border-b border-slate-200 pb-3 text-base font-semibold text-slate-900">
              AI Draft &amp; Standardized Output Fields
            </h2>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  article_id (Locked to record_id)
                </label>
                <input
                  type="text"
                  value={draft.article_id}
                  readOnly
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-mono text-slate-600"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  Normalized Pack Size {packLocked && '(do_not_predict — locked blank)'}
                </label>
                <input
                  type="text"
                  value={draft.packSize}
                  disabled={packLocked}
                  onChange={(e) => updateField('packSize', e.target.value)}
                  placeholder="e.g. 90 Softgels"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 disabled:bg-slate-100 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Standardized Title
              </label>
              <input
                type="text"
                value={draft.standardizedTitle}
                onChange={(e) => updateField('standardizedTitle', e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">Category</label>
                <select
                  value={draft.category}
                  onChange={(e) => updateField('category', e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
                >
                  {!DISCHEM_CATEGORIES.includes(draft.category as never) && (
                    <option value={draft.category}>{draft.category}</option>
                  )}
                  {DISCHEM_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">Brand</label>
                <input
                  type="text"
                  value={draft.brand}
                  onChange={(e) => updateField('brand', e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Description {descLocked && '(do_not_predict — locked blank)'}
              </label>
              <textarea
                rows={3}
                value={draft.description}
                disabled={descLocked}
                onChange={(e) => updateField('description', e.target.value)}
                placeholder="Verified facts only — left blank if not verifiable."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Ingredients {ingLocked && '(do_not_predict — locked blank)'}
              </label>
              <textarea
                rows={2}
                value={draft.ingredients}
                disabled={ingLocked}
                onChange={(e) => updateField('ingredients', e.target.value)}
                placeholder="Verified active ingredients only — left blank if not verifiable."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Usage {usageLocked && '(do_not_predict — locked blank)'}
              </label>
              <textarea
                rows={2}
                value={draft.usage}
                disabled={usageLocked}
                onChange={(e) => updateField('usage', e.target.value)}
                placeholder="Verified usage instructions only — left blank if not verifiable."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Warnings {warnLocked && '(do_not_predict — locked blank)'}
              </label>
              <textarea
                rows={2}
                value={draft.warnings}
                disabled={warnLocked}
                onChange={(e) => updateField('warnings', e.target.value)}
                placeholder="Verified safety warnings only — left blank if not verifiable."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
              />
            </div>
          </section>

          {/* SEO + JSON-LD */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <Code2 className="h-5 w-5 text-[#007A33]" />
                <h2 className="text-base font-semibold text-slate-900">
                  SEO &amp; Structured JSON-LD
                </h2>
              </div>
              <button
                type="button"
                onClick={handleCopyJsonLd}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {copiedJsonLd ? <Check className="h-3.5 w-3.5 text-[#007A33]" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedJsonLd ? 'Copied' : 'Copy JSON-LD'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  SEO Title ({draft.seoTitle.length}/60)
                </label>
                <input
                  type="text"
                  value={draft.seoTitle}
                  onChange={(e) => updateField('seoTitle', e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  AI Shopping Summary
                </label>
                <input
                  type="text"
                  value={draft.aiShoppingSummary}
                  onChange={(e) => updateField('aiShoppingSummary', e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                SEO Meta Description ({draft.seoDescription.length}/155)
              </label>
              <textarea
                rows={2}
                value={draft.seoDescription}
                onChange={(e) => updateField('seoDescription', e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
              />
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowJsonLd((v) => !v)}
                className="mb-2 text-xs font-semibold text-[#007A33] hover:underline"
              >
                {showJsonLd ? 'Hide' : 'Show'} JSON-LD Preview
              </button>
              {showJsonLd && (
                <pre className="max-h-60 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-xs text-emerald-300">
                  {liveJsonLd}
                </pre>
              )}
            </div>
          </section>
        </div>

        {/* Right: Human Approval Gate */}
        <aside className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4 lg:sticky lg:top-6 lg:col-span-4">
          <div className="border-b border-slate-200 pb-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Human Approval Gate</h2>
              <span className="font-mono text-sm font-bold tabular-nums text-[#007A33]">
                {completeness.score}%
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              No auto-publish. Every approval or rejection is written to the Audit Log.
            </p>
          </div>

          <ul className="space-y-2 text-xs">
            {completeness.checks.map((item) => (
              <li key={item.key} className="flex items-center justify-between">
                <span className={item.excluded ? 'text-slate-400' : 'text-slate-800'}>
                  {item.label}
                </span>
                {item.excluded ? (
                  <span className="font-mono text-slate-500">do_not_predict</span>
                ) : item.passed ? (
                  <span className="font-semibold text-[#007A33]">Verified</span>
                ) : (
                  <span className="font-medium text-amber-700">Blank</span>
                )}
              </li>
            ))}
          </ul>

          <div className="border-t border-slate-200 pt-4 space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Reviewer Name &amp; Role *
              </label>
              <input
                type="text"
                value={reviewerName}
                onChange={(e) => setReviewerName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Audit Comment (required for Reject)
              </label>
              <textarea
                rows={2}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Verified against packaging / source specs..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
              />
            </div>
          </div>

          {!canApproveAndPublish && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {hasUnresolvedConflict
                ? 'Resolve the Image vs Text Conflict before approving.'
                : hasUnacknowledgedDuplicates
                  ? 'Confirm or resolve the Duplicate match before approving.'
                  : 'Enter reviewer name and clear blocking errors to approve.'}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleApproveAndPublish}
              disabled={!canApproveAndPublish}
              className="w-full min-h-[46px] rounded-lg bg-[#007A33] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#006128] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 transition-colors"
            >
              Approve &amp; Publish
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleSaveDraft}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Save Draft
              </button>
              <button
                type="button"
                onClick={handleReject}
                className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
              >
                <XCircle className="h-3.5 w-3.5" />
                <span>Reject</span>
              </button>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
