import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import {
  AuditLogEntry,
  ProductRecord,
  SubmissionFieldSpec,
  SubmissionFieldType,
  SubmissionFormatConfig,
} from '../types/catalog';
import {
  buildProductJsonLd,
  enforceDoNotPredict,
  isFieldProtected,
} from './catalogLogic';

function parseDoNotPredict(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v).trim()).filter(Boolean);
  }
  const text = String(raw).trim();
  if (!text || text === '[]' || text.toLowerCase() === 'none') return [];
  if (text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        return parsed.map((v) => String(v).trim()).filter(Boolean);
      }
    } catch {
      // fall through to delimiter split
    }
  }
  return text
    .split(/[;,|]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseSpecs(raw: unknown): { obj: Record<string, string>; text: string } {
  if (!raw) return { obj: {}, text: '' };
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const obj: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        obj[k] = String(v).trim();
      }
    }
    return { obj, text: JSON.stringify(obj) };
  }
  const str = String(raw).trim();
  if (!str || str === '{}') return { obj: {}, text: '' };
  if (str.startsWith('{')) {
    try {
      const parsed = JSON.parse(str);
      if (parsed && typeof parsed === 'object') {
        const obj: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (v !== undefined && v !== null && String(v).trim() !== '') {
            obj[k] = String(v).trim();
          }
        }
        return { obj, text: str };
      }
    } catch {
      // fall through
    }
  }
  const obj: Record<string, string> = {};
  for (const part of str.split(/[;\n|]/)) {
    const idx = part.indexOf(':');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      if (k && v) obj[k] = v;
    }
  }
  return { obj, text: str };
}

function getCol(row: Record<string, unknown>, candidates: string[]): string {
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    lowerMap.set(k.trim().toLowerCase(), v);
  }
  for (const candidate of candidates) {
    const val = lowerMap.get(candidate.toLowerCase());
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return '';
}

export async function parseTestMaskedCsv(
  file: File,
  imageMapping: Record<string, string>,
  imagesMap: Record<string, string>,
): Promise<ProductRecord[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });

  return rows
    .map((row, idx): ProductRecord | null => {
      const recordId =
        getCol(row, ['record_id', 'article_id', 'sku', 'id', 'product_id']) ||
        `TM-${String(idx + 1).padStart(4, '0')}`;
      const name = getCol(row, ['name', 'title', 'product_name', 'raw_title', 'description_short']);
      const brand = getCol(row, ['brand', 'manufacturer', 'vendor']) || 'Unknown';
      const category = getCol(row, ['category', 'department', 'category_name']) || 'Health & Pharmacy';
      const sourceDescription = getCol(row, ['description', 'source_description', 'long_description']);
      const rawPackSize = getCol(row, ['pack_size', 'packsize', 'units', 'size', 'volume', 'weight']);
      const gtin = getCol(row, ['gtin', 'barcode', 'ean', 'ean13', 'gtin13']);
      const priceStr = getCol(row, ['price', 'price_zar', 'retail_price']);
      const priceZar = Number.parseFloat(priceStr.replace(/[^0-9.]/g, '')) || 0;
      const specsRaw = getCol(row, ['specs', 'specifications', 'attributes']);
      const { obj: specs, text: rawSpecsText } = parseSpecs(specsRaw);
      const doNotPredict = parseDoNotPredict(
        getCol(row, ['do_not_predict_fields', 'do_not_predict', 'locked_fields']),
      );

      if (!name && !recordId) return null;

      const mappedImgFilename =
        imageMapping[recordId] ||
        getCol(row, ['img_filename', 'image_filename', 'image']) ||
        undefined;
      const resolvedImageUrl = mappedImgFilename
        ? imagesMap[mappedImgFilename] || imagesMap[mappedImgFilename.toLowerCase()]
        : undefined;

      return enforceDoNotPredict({
        id: `tm-${recordId}-${idx}`,
        record_id: recordId,
        article_id: recordId,
        gtin,
        brand,
        name: name || recordId,
        standardizedTitle: '',
        category,
        rawPackSize,
        packSize: rawPackSize,
        priceZar,
        sourceDescription,
        specs,
        rawSpecsText,
        do_not_predict_fields: doNotPredict,
        img_filename: mappedImgFilename,
        imageUrl: resolvedImageUrl,
        imageConflict: false,
        sourceDataset: 'test_masked',
        description: sourceDescription,
        ingredients: '',
        usage: '',
        warnings: '',
        seoTitle: '',
        seoDescription: '',
        aiShoppingSummary: '',
        jsonLd: '',
        status: 'incomplete',
        aiEnriched: false,
      });
    })
    .filter((item): item is ProductRecord => item !== null);
}

export async function parseImageMappingXlsx(file: File): Promise<Record<string, string>> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });

  const mapping: Record<string, string> = {};
  for (const row of rows) {
    const recordId = getCol(row, ['record_id', 'article_id', 'id', 'sku']);
    const imgFilename = getCol(row, ['img_filename', 'image_filename', 'filename', 'image', 'file']);
    if (recordId && imgFilename) {
      mapping[recordId] = imgFilename;
    }
  }
  return mapping;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function parseProductImagesZip(file: File): Promise<Record<string, string>> {
  const zip = await JSZip.loadAsync(file);
  const imagesMap: Record<string, string> = {};

  const entries = Object.values(zip.files).filter(
    (entry) =>
      !entry.dir && /\.(png|jpe?g|webp|gif)$/i.test(entry.name) && !entry.name.startsWith('__MACOSX'),
  );

  for (const entry of entries) {
    const blob = await entry.async('blob');
    const dataUrl = await blobToDataUrl(blob);
    const basename = entry.name.split('/').pop() || entry.name;
    imagesMap[basename] = dataUrl;
    imagesMap[basename.toLowerCase()] = dataUrl;
  }

  return imagesMap;
}

function inferFieldType(sample: unknown): SubmissionFieldSpec['type'] {
  if (Array.isArray(sample)) return 'array';
  if (sample !== null && typeof sample === 'object') return 'object';
  if (typeof sample === 'number') return 'number';
  if (typeof sample === 'boolean') return 'boolean';
  return 'string';
}

function emptyForType(type: SubmissionFieldType): unknown {
  if (type === 'array') return [];
  if (type === 'object') return {};
  return '';
}

export async function parseSubmissionFormatJson(file: File): Promise<SubmissionFormatConfig> {
  const text = await file.text();
  const parsed = JSON.parse(text);

  let sampleObj: Record<string, unknown> | null = null;
  if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === 'object') {
    sampleObj = parsed[0] as Record<string, unknown>;
  } else if (parsed && typeof parsed === 'object') {
    if (parsed.properties && typeof parsed.properties === 'object') {
      sampleObj = {};
      for (const [k, def] of Object.entries(parsed.properties as Record<string, { type?: string }>)) {
        const t = def?.type;
        sampleObj[k] = t === 'array' ? [] : t === 'object' ? {} : '';
      }
    } else if (Array.isArray(parsed.fields)) {
      const fields: SubmissionFieldSpec[] = parsed.fields.map((f: string | { name?: string; key?: string; type?: SubmissionFieldType }) => {
        if (typeof f === 'string') {
          return { key: f, type: 'string', emptyValue: '' };
        }
        const key = f.key || f.name || 'field';
        const type = f.type || 'string';
        return { key, type, emptyValue: emptyForType(type) };
      });
      return { fileName: file.name, fields };
    } else {
      sampleObj = parsed as Record<string, unknown>;
    }
  }

  if (!sampleObj) {
    throw new Error('Could not detect output fields in submission_format.json');
  }

  const fields: SubmissionFieldSpec[] = Object.entries(sampleObj).map(([key, value]) => {
    const type = inferFieldType(value);
    return { key, type, emptyValue: emptyForType(type) };
  });

  return { fileName: file.name, fields };
}

function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function resolveOutputValue(
  product: ProductRecord,
  spec: SubmissionFieldSpec,
): unknown {
  const key = spec.key.trim();
  const lower = key.toLowerCase();

  if (lower === 'article_id' || lower === 'record_id') {
    return product.record_id;
  }

  if (isFieldProtected(product, key)) {
    return spec.emptyValue;
  }

  const normalizedIngredientsList = product.ingredients
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (lower === 'standardized_title' || lower === 'title' || lower === 'name') {
    return product.standardizedTitle.trim() || '';
  }
  if (lower === 'brand') {
    return product.brand.trim() || '';
  }
  if (lower === 'category') {
    return product.category.trim() || '';
  }
  if (lower === 'pack_size' || lower === 'packsize' || lower === 'units' || lower === 'normalized_pack_size') {
    return product.packSize.trim() || '';
  }
  if (lower === 'description' || lower === 'product_description') {
    return product.description.trim() || '';
  }
  if (lower === 'ingredients' || lower === 'active_ingredients') {
    if (spec.type === 'array') {
      return normalizedIngredientsList.length > 0 ? normalizedIngredientsList : [];
    }
    return product.ingredients.trim() || '';
  }
  if (lower === 'usage' || lower === 'directions' || lower === 'usage_instructions') {
    if (spec.type === 'array') {
      const list = product.usage.split(/\n/).map((s) => s.trim()).filter(Boolean);
      return list.length > 0 ? list : [];
    }
    return product.usage.trim() || '';
  }
  if (lower === 'warnings' || lower === 'safety_warnings' || lower === 'cautions') {
    if (spec.type === 'array') {
      const list = product.warnings.split(/\n/).map((s) => s.trim()).filter(Boolean);
      return list.length > 0 ? list : [];
    }
    return product.warnings.trim() || '';
  }
  if (lower === 'seo_metadata' || lower === 'seo') {
    if (!product.seoTitle.trim() && !product.seoDescription.trim() && !product.aiShoppingSummary.trim()) {
      return spec.type === 'object' ? {} : '';
    }
    const obj = {
      title: product.seoTitle.trim(),
      description: product.seoDescription.trim(),
      ai_summary: product.aiShoppingSummary.trim(),
    };
    return spec.type === 'object' ? obj : JSON.stringify(obj);
  }
  if (lower === 'json_ld' || lower === 'jsonld' || lower === 'structured_data') {
    if (!product.jsonLd.trim()) {
      return spec.type === 'object' ? {} : '';
    }
    try {
      const parsed = JSON.parse(buildProductJsonLd(product));
      return spec.type === 'object' ? parsed : JSON.stringify(parsed);
    } catch {
      return spec.type === 'object' ? {} : '';
    }
  }

  const extra = product.extraOutputFields?.[key];
  if (extra !== undefined && extra !== null && String(extra).trim() !== '') {
    return extra;
  }

  return spec.emptyValue;
}

export function serializeCellForCsv(val: unknown, type: SubmissionFieldType): string {
  if (type === 'array') {
    return JSON.stringify(Array.isArray(val) ? val : []);
  }
  if (type === 'object') {
    return JSON.stringify(val && typeof val === 'object' && !Array.isArray(val) ? val : {});
  }
  if (val === undefined || val === null) return '';
  return String(val);
}

export function buildSubmissionCsvString(
  products: ProductRecord[],
  submissionFormat: SubmissionFormatConfig,
  onlyTestMasked: boolean = true,
): { csv: string; rowCount: number } {
  const rows = onlyTestMasked
    ? products.filter((p) => p.sourceDataset === 'test_masked')
    : products;

  const headers = submissionFormat.fields.map((f) => f.key);
  const lines: string[] = [headers.map(csvEscape).join(',')];

  for (const product of rows) {
    const cleanProduct = enforceDoNotPredict(product);
    const cells = submissionFormat.fields.map((spec) => {
      const val = resolveOutputValue(cleanProduct, spec);
      return csvEscape(serializeCellForCsv(val, spec.type));
    });
    lines.push(cells.join(','));
  }

  return { csv: lines.join('\n'), rowCount: rows.length };
}

export function buildAuditLogCsvString(entries: AuditLogEntry[]): string {
  const headers = [
    'record_id',
    'product_name',
    'decision',
    'field_name',
    'old_value',
    'new_value',
    'who_approved',
    'date_time',
    'comment',
  ];
  const lines = [headers.join(',')];
  for (const e of entries) {
    lines.push(
      [
        e.record_id,
        e.productName,
        e.decision,
        e.field_name,
        e.old_value,
        e.new_value,
        e.who_approved,
        e.timestamp,
        e.comment,
      ]
        .map((v) => csvEscape(String(v ?? '')))
        .join(','),
    );
  }
  return lines.join('\n');
}

export function triggerCsvDownload(csvContent: string, filename: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}
