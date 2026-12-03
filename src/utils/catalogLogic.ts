import {
  CompletenessReport,
  DISCHEM_CATEGORIES,
  DuplicateMatch,
  FieldKey,
  ProductRecord,
  SubmissionFormatConfig,
  ValidationIssue,
} from '../types/catalog';

export const DEFAULT_SUBMISSION_FORMAT: SubmissionFormatConfig = {
  fileName: 'default_10_fields',
  fields: [
    { key: 'article_id', type: 'string', emptyValue: '' },
    { key: 'standardized_title', type: 'string', emptyValue: '' },
    { key: 'category', type: 'string', emptyValue: '' },
    { key: 'pack_size', type: 'string', emptyValue: '' },
    { key: 'description', type: 'string', emptyValue: '' },
    { key: 'ingredients', type: 'array', emptyValue: [] },
    { key: 'usage', type: 'string', emptyValue: '' },
    { key: 'warnings', type: 'string', emptyValue: '' },
    { key: 'seo_metadata', type: 'object', emptyValue: {} },
    { key: 'json_ld', type: 'object', emptyValue: {} },
  ],
};

const STANDARD_UNIT_PATTERN =
  /^\d+(\.\d+)?\s+(ml|l|g|kg|mg|mcg|Capsules|Softgels|Vegicaps|Tablets|Sachets|Drops|Chewables|Patches|Wipes|Pack|Caplets|Lozenges|Bars|Units)$/i;

export function isStandardPackSize(packSize: string): boolean {
  const trimmed = packSize.trim();
  if (!trimmed) return false;
  return STANDARD_UNIT_PATTERN.test(trimmed);
}

export function isStandardCategory(category: string): boolean {
  return (DISCHEM_CATEGORIES as readonly string[]).includes(category.trim());
}

export function isStandardTitle(title: string): boolean {
  const trimmed = title.trim();
  if (trimmed.length < 6) return false;
  if (trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed)) return false;
  return true;
}

export function isValidJsonLd(jsonLd: string): boolean {
  if (!jsonLd.trim()) return false;
  try {
    const parsed = JSON.parse(jsonLd);
    return (
      parsed &&
      parsed['@context'] === 'https://schema.org' &&
      parsed['@type'] === 'Product' &&
      Boolean(parsed.name)
    );
  } catch {
    return false;
  }
}

export function isFieldProtected(product: ProductRecord, ...aliases: string[]): boolean {
  const protectedSet = new Set(
    (product.do_not_predict_fields ?? []).map((f) => f.trim().toLowerCase()),
  );
  return aliases.some((a) => protectedSet.has(a.toLowerCase()));
}

export function enforceDoNotPredict(product: ProductRecord): ProductRecord {
  const protectedList = (product.do_not_predict_fields ?? []).map((f) => f.trim().toLowerCase());
  if (protectedList.length === 0) return product;

  const next = { ...product };
  if (protectedList.some((f) => ['description', 'product_description'].includes(f))) {
    next.description = '';
  }
  if (protectedList.some((f) => ['ingredients', 'active_ingredients'].includes(f))) {
    next.ingredients = '';
  }
  if (protectedList.some((f) => ['usage', 'directions', 'usage_instructions'].includes(f))) {
    next.usage = '';
  }
  if (protectedList.some((f) => ['warnings', 'safety_warnings', 'cautions'].includes(f))) {
    next.warnings = '';
  }
  if (protectedList.some((f) => ['pack_size', 'packsize', 'units', 'normalized_pack_size'].includes(f))) {
    next.packSize = '';
  }
  if (protectedList.some((f) => ['standardized_title', 'title', 'name'].includes(f))) {
    next.standardizedTitle = '';
  }
  if (protectedList.some((f) => ['category'].includes(f))) {
    next.category = '';
  }
  if (protectedList.some((f) => ['seo', 'seo_metadata', 'json_ld', 'seo_title'].includes(f))) {
    next.seoTitle = '';
    next.seoDescription = '';
    next.aiShoppingSummary = '';
    next.jsonLd = '';
  }
  return next;
}

export function calculateProductCompleteness(product: ProductRecord): CompletenessReport {
  const rawChecks: { key: FieldKey; label: string; passed: boolean; excluded: boolean }[] = [
    {
      key: 'standardizedTitle',
      label: 'Standardized Title',
      excluded: isFieldProtected(product, 'standardized_title', 'title'),
      passed: isStandardTitle(product.standardizedTitle),
    },
    {
      key: 'category',
      label: 'Standard Category',
      excluded: isFieldProtected(product, 'category'),
      passed: isStandardCategory(product.category),
    },
    {
      key: 'packSize',
      label: 'Normalized Pack Size',
      excluded: isFieldProtected(product, 'pack_size', 'packsize', 'units', 'normalized_pack_size'),
      passed: isStandardPackSize(product.packSize),
    },
    {
      key: 'description',
      label: 'Description',
      excluded: isFieldProtected(product, 'description', 'product_description'),
      passed: product.description.trim().length >= 20,
    },
    {
      key: 'ingredients',
      label: 'Ingredients',
      excluded: isFieldProtected(product, 'ingredients', 'active_ingredients'),
      passed: product.ingredients.trim().length >= 4,
    },
    {
      key: 'usage',
      label: 'Usage Instructions',
      excluded: isFieldProtected(product, 'usage', 'directions', 'usage_instructions'),
      passed: product.usage.trim().length >= 8,
    },
    {
      key: 'warnings',
      label: 'Safety Warnings',
      excluded: isFieldProtected(product, 'warnings', 'safety_warnings'),
      passed: product.warnings.trim().length >= 8,
    },
    {
      key: 'seoJsonLd',
      label: 'SEO + JSON-LD',
      excluded: isFieldProtected(product, 'seo', 'seo_metadata', 'json_ld'),
      passed:
        product.seoTitle.trim().length >= 8 &&
        product.seoDescription.trim().length >= 20 &&
        isValidJsonLd(product.jsonLd),
    },
  ];

  const activeChecks = rawChecks.filter((c) => !c.excluded);
  const completedCount = activeChecks.filter((c) => c.passed).length;
  const totalChecks = activeChecks.length || 1;
  const score = Math.round((completedCount / totalChecks) * 100);
  const missingFields = activeChecks
    .filter((c) => !c.passed)
    .map(({ key, label }) => ({ key, label }));

  return {
    score,
    completedCount,
    totalChecks,
    missingFields,
    checks: rawChecks,
  };
}

export function buildProductJsonLd(product: ProductRecord): string {
  const displayName = product.standardizedTitle.trim() || product.name.trim() || 'Dis-Chem Product';

  const additionalProperty: Array<{ '@type': string; name: string; value: string }> = [];
  if (product.ingredients.trim()) {
    additionalProperty.push({
      '@type': 'PropertyValue',
      name: 'Active Ingredients',
      value: product.ingredients.trim(),
    });
  }
  if (product.usage.trim()) {
    additionalProperty.push({
      '@type': 'PropertyValue',
      name: 'Usage Instructions',
      value: product.usage.trim(),
    });
  }
  if (product.warnings.trim()) {
    additionalProperty.push({
      '@type': 'PropertyValue',
      name: 'Safety Warnings',
      value: product.warnings.trim(),
    });
  }
  if (product.aiShoppingSummary.trim()) {
    additionalProperty.push({
      '@type': 'PropertyValue',
      name: 'AI Shopping Summary',
      value: product.aiShoppingSummary.trim(),
    });
  }

  const schemaObj = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: displayName,
    sku: product.record_id,
    productID: product.article_id || product.record_id,
    gtin13: product.gtin || undefined,
    brand: product.brand
      ? {
          '@type': 'Brand',
          name: product.brand,
        }
      : undefined,
    category: product.category || undefined,
    description: product.description.trim() || undefined,
    size: product.packSize.trim() || undefined,
    offers:
      product.priceZar > 0
        ? {
            '@type': 'Offer',
            priceCurrency: 'ZAR',
            price: Number(product.priceZar).toFixed(2),
            availability: 'https://schema.org/InStock',
            seller: {
              '@type': 'Organization',
              name: 'Dis-Chem Pharmacies',
            },
          }
        : undefined,
    ...(additionalProperty.length > 0 ? { additionalProperty } : {}),
  };

  return JSON.stringify(schemaObj, null, 2);
}

function tokenizeTitle(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1);
}

export function runDeterministicDuplicateCheck(
  target: ProductRecord,
  catalog: ProductRecord[],
): DuplicateMatch[] {
  const matches: DuplicateMatch[] = [];
  const targetTitle = (target.standardizedTitle || target.name).trim();
  const targetTokens = new Set(tokenizeTitle(targetTitle));

  for (const other of catalog) {
    if (other.id === target.id) continue;

    if (target.gtin.trim() && other.gtin.trim() && target.gtin.trim() === other.gtin.trim()) {
      matches.push({
        matchedId: other.id,
        matchedRecordId: other.record_id,
        matchedTitle: other.standardizedTitle || other.name,
        reason: `Identical barcode (GTIN ${target.gtin}) already assigned to ${other.record_id}.`,
        confidence: 'high',
      });
      continue;
    }

    const otherTitle = (other.standardizedTitle || other.name).trim();
    const otherTokens = new Set(tokenizeTitle(otherTitle));
    if (targetTokens.size >= 3 && otherTokens.size >= 3) {
      let overlap = 0;
      for (const t of targetTokens) {
        if (otherTokens.has(t)) overlap++;
      }
      const union = new Set([...targetTokens, ...otherTokens]).size;
      const jaccard = union > 0 ? overlap / union : 0;

      if (jaccard >= 0.68 && target.brand.toLowerCase() === other.brand.toLowerCase()) {
        matches.push({
          matchedId: other.id,
          matchedRecordId: other.record_id,
          matchedTitle: otherTitle,
          reason: `Very similar ${target.brand} product name and pack specification (${Math.round(
            jaccard * 100,
          )}% token match).`,
          confidence: jaccard >= 0.82 ? 'high' : 'medium',
        });
      }
    }
  }

  return matches;
}

export function runDeterministicValidation(product: ProductRecord): ValidationIssue[] {
  const issues: ValidationIssue[] = [];

  if (!isFieldProtected(product, 'standardized_title', 'title') && !isStandardTitle(product.standardizedTitle)) {
    issues.push({
      field: 'standardizedTitle',
      severity: 'warning',
      message: 'Title is missing or still in ALL CAPS supplier format.',
    });
  }

  if (
    !isFieldProtected(product, 'pack_size', 'packsize', 'units') &&
    product.packSize.trim() &&
    !isStandardPackSize(product.packSize)
  ) {
    issues.push({
      field: 'packSize',
      severity: 'warning',
      message: `Pack size "${product.packSize}" is non-standard. Use a space and full unit (e.g., "90 Softgels" or "200 ml").`,
    });
  }

  if (product.imageConflict && !product.imageConflictResolved) {
    issues.push({
      field: 'imageConflict',
      severity: 'error',
      message:
        product.imageConflictReason ||
        'Product image conflicts with source text/specs. Human verification required.',
    });
  }

  if (product.gtin && !/^\d{8,14}$/.test(product.gtin.trim())) {
    issues.push({
      field: 'gtin',
      severity: 'warning',
      message: 'Barcode (GTIN) should be 8 to 14 numeric digits.',
    });
  }

  if (product.seoTitle.trim().length > 65) {
    issues.push({
      field: 'seoTitle',
      severity: 'warning',
      message: `SEO title is ${product.seoTitle.trim().length} characters (recommended <= 60 chars).`,
    });
  }

  return issues;
}
