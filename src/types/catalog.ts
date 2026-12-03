export type CatalogPage = 'dashboard' | 'products' | 'enrich' | 'audit';

export type ProductStatus =
  | 'incomplete'
  | 'needs_approval'
  | 'approved'
  | 'rejected'
  | 'duplicate'
  | 'conflict';

export const DISCHEM_CATEGORIES = [
  'Vitamins & Supplements',
  'Skincare & Beauty',
  'Health & Pharmacy',
  'Baby & Toddler',
  'Personal Care',
  'Sports Nutrition',
] as const;

export type DischemCategory = (typeof DISCHEM_CATEGORIES)[number];

export interface ValidationIssue {
  field: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface DuplicateMatch {
  matchedId: string;
  matchedRecordId: string;
  matchedTitle: string;
  reason: string;
  confidence: 'high' | 'medium';
}

export interface ProductRecord {
  id: string;
  record_id: string;
  article_id: string;
  gtin: string;
  brand: string;
  name: string;
  standardizedTitle: string;
  category: string;
  rawPackSize: string;
  packSize: string;
  priceZar: number;
  sourceDescription: string;
  specs: Record<string, string>;
  rawSpecsText?: string;
  do_not_predict_fields: string[];
  img_filename?: string;
  imageUrl?: string;
  imageConflict: boolean;
  imageConflictReason?: string;
  imageConflictResolved?: boolean;
  sourceDataset: 'demo' | 'test_masked';

  // AI / Human-reviewed output fields
  description: string;
  ingredients: string;
  usage: string;
  warnings: string;
  seoTitle: string;
  seoDescription: string;
  aiShoppingSummary: string;
  jsonLd: string;
  extraOutputFields?: Record<string, unknown>;

  status: ProductStatus;
  aiEnriched: boolean;
  lastEnrichedAt?: string;
  approvedBy?: string;
  approvedAt?: string;
  reviewNotes?: string;
  duplicateAcknowledgeNote?: string;
  aiDuplicateMatches?: DuplicateMatch[];
  aiValidationIssues?: ValidationIssue[];
}

export interface AuditLogEntry {
  id: string;
  record_id: string;
  productName: string;
  decision: 'approved' | 'rejected';
  field_name: string;
  old_value: string;
  new_value: string;
  who_approved: string;
  timestamp: string;
  comment: string;
}

export type SubmissionFieldType = 'string' | 'array' | 'object' | 'number' | 'boolean';

export interface SubmissionFieldSpec {
  key: string;
  type: SubmissionFieldType;
  emptyValue: unknown;
}

export interface SubmissionFormatConfig {
  fileName?: string;
  fields: SubmissionFieldSpec[];
}

export type FieldKey =
  | 'standardizedTitle'
  | 'category'
  | 'packSize'
  | 'description'
  | 'ingredients'
  | 'usage'
  | 'warnings'
  | 'seoJsonLd';

export interface CompletenessReport {
  score: number;
  completedCount: number;
  totalChecks: number;
  missingFields: { key: FieldKey; label: string }[];
  checks: { key: FieldKey; label: string; passed: boolean; excluded: boolean }[];
}
