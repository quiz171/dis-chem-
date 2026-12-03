import { useState } from 'react';
import { Download, Search, CheckCircle2, XCircle } from 'lucide-react';
import { AuditLogEntry } from '../types/catalog';
import { buildAuditLogCsvString, triggerCsvDownload } from '../utils/challengeImportExport';

interface AuditLogPageProps {
  auditLog: AuditLogEntry[];
  onOpenProductByRecordId: (recordId: string) => void;
}

export function AuditLogPage({ auditLog, onOpenProductByRecordId }: AuditLogPageProps) {
  const [search, setSearch] = useState('');
  const [decisionFilter, setDecisionFilter] = useState<'all' | 'approved' | 'rejected'>('all');

  const filtered = auditLog.filter((entry) => {
    if (decisionFilter !== 'all' && entry.decision !== decisionFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${entry.record_id} ${entry.productName} ${entry.field_name} ${entry.old_value} ${entry.new_value} ${entry.who_approved} ${entry.comment}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const handleExportAuditCsv = () => {
    const csv = buildAuditLogCsvString(filtered);
    triggerCsvDownload(csv, 'dischem_audit_log.csv');
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">Full Audit Log</h1>
            <p className="mt-1 text-sm text-slate-600">
              Complete field-level record of every human approval and rejection.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportAuditCsv}
            className="inline-flex min-h-[42px] items-center gap-2 self-start rounded-lg bg-[#007A33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#006128] transition-colors whitespace-nowrap sm:self-auto"
          >
            <Download className="h-4 w-4" />
            <span>Export Audit Log CSV</span>
          </button>
        </div>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start">
            {(['all', 'approved', 'rejected'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setDecisionFilter(tab)}
                className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                  decisionFilter === tab
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search record_id, field, reviewer, comment..."
              className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#007A33] focus:outline-none focus:ring-2 focus:ring-[#007A33]/20"
            />
          </div>
        </div>
      </section>

      {filtered.length === 0 ? (
        <section className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <h2 className="text-base font-semibold text-slate-900">No audit entries match your filter</h2>
          <p className="mt-1 text-sm text-slate-500">
            Approve or reject a product in Enrich &amp; Approve to record field-level audit events.
          </p>
        </section>
      ) : (
        <>
          {/* Desktop Table */}
          <section className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white lg:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="py-3.5 pl-6 pr-3">record_id</th>
                  <th className="px-3 py-3.5">Decision</th>
                  <th className="px-3 py-3.5">Field Name</th>
                  <th className="px-3 py-3.5">Old Value</th>
                  <th className="px-3 py-3.5">New Value</th>
                  <th className="px-3 py-3.5">Reviewer</th>
                  <th className="px-3 py-3.5">Date &amp; Time</th>
                  <th className="py-3.5 pl-3 pr-6">Comment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-emerald-50/20">
                    <td className="py-3.5 pl-6 pr-3 font-mono font-semibold text-[#007A33]">
                      <button
                        type="button"
                        onClick={() => onOpenProductByRecordId(entry.record_id)}
                        className="hover:underline"
                      >
                        {entry.record_id}
                      </button>
                    </td>
                    <td className="px-3 py-3.5 font-semibold whitespace-nowrap">
                      {entry.decision === 'approved' ? (
                        <span className="inline-flex items-center gap-1 text-[#007A33]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Approved</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-red-700">
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Rejected</span>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3.5 font-mono text-slate-800">{entry.field_name}</td>
                    <td className="px-3 py-3.5 max-w-[180px] truncate text-slate-500" title={entry.old_value}>
                      {entry.old_value || '(blank)'}
                    </td>
                    <td className="px-3 py-3.5 max-w-[180px] truncate font-medium text-slate-900" title={entry.new_value}>
                      {entry.new_value || '(blank)'}
                    </td>
                    <td className="px-3 py-3.5 text-slate-700 whitespace-nowrap">{entry.who_approved}</td>
                    <td className="px-3 py-3.5 font-mono text-slate-500 whitespace-nowrap">
                      {new Date(entry.timestamp).toLocaleString('en-ZA', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td className="py-3.5 pl-3 pr-6 max-w-[220px] text-slate-600">{entry.comment}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {/* Mobile Cards */}
          <section className="space-y-3 lg:hidden">
            {filtered.map((entry) => (
              <article
                key={entry.id}
                className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => onOpenProductByRecordId(entry.record_id)}
                    className="font-mono font-bold text-[#007A33] hover:underline"
                  >
                    {entry.record_id} · {entry.field_name}
                  </button>
                  <span
                    className={`font-semibold ${
                      entry.decision === 'approved' ? 'text-[#007A33]' : 'text-red-700'
                    }`}
                  >
                    {entry.decision === 'approved' ? 'Approved' : 'Rejected'}
                  </span>
                </div>
                <div className="text-slate-600">
                  <span className="font-medium text-slate-800">Old:</span>{' '}
                  {entry.old_value || '(blank)'}
                </div>
                <div className="text-slate-900">
                  <span className="font-medium text-slate-800">New:</span>{' '}
                  {entry.new_value || '(blank)'}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-slate-500">
                  <span>{entry.who_approved}</span>
                  <span className="font-mono">
                    {new Date(entry.timestamp).toLocaleString('en-ZA', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })}
                  </span>
                </div>
                {entry.comment && <p className="text-slate-600">Note: {entry.comment}</p>}
              </article>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
