import * as XLSX from 'xlsx';

/**
 * Supabase Direct Service Layer
 * Fetches data directly from Supabase PostgREST API — no backend required.
 */

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://uaoysegountarjanafbb.supabase.co';
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVhb3lzZWdvdW50YXJqYW5hZmJiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAwNDQzNzUsImV4cCI6MjEwNTYyMDM3NX0.j6y0DQ1RflMJsiUiGSyADnvjkGDQttTH4Vq5HIM2xJo';

const SUPABASE_HEADERS = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  'Content-Type': 'application/json',
  Prefer: 'count=planned',
};

// In-memory response cache to make tab-switching and pagination instantaneous (0ms)
const DATA_CACHE = new Map();
const CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutes

function getCacheKey(tab, filters, page, limit) {
  return `${tab}:${page}:${limit}:${JSON.stringify(filters || {})}`;
}

/** Table configuration registry */
export const TABLE_CONFIG = [
  {
    id: 'acceptance',
    tableName: 'FACUL_ETL_MH_AKSEPTASI',
    label: 'MH - Data Akseptasi',
    fullLabel: 'MH - Data Akseptasi',
    description: 'Tabel DWH akseptasi polis, slip penutupan, dan portofolio risiko kapal',
    count: 216401,
  },
  {
    id: 'claim',
    tableName: 'facultative_etl_settled_os',
    label: 'MH - Data Klaim',
    fullLabel: 'MH - Data Klaim',
    description: 'Tabel data klaim reasuransi fakultatif (Settled & Outstanding)',
    count: 1739,
  }
];

/** Map column key → human-readable label */
const COL_LABEL_MAP = {
  fac_code: 'FAC Code',
  reff_number: 'Ref No.',
  direct: 'Cedant (Direct)',
  broker: 'Broker',
  nama_tertanggung: 'Tertanggung',
  afiliasi_tertanggung: 'Afiliasi',
  afiliasi_tertanggung_1: 'Afiliasi 1',
  afiliasi_tertanggung_2: 'Afiliasi 2',
  afiliasi_tertanggung_3: 'Afiliasi 3',
  afiliasi_tertanggung_4: 'Afiliasi 4',
  afiliasi_tertanggung_5: 'Afiliasi 5',
  nama_tertanggung_loss: 'Tertanggung Loss',
  nama_kapal: 'Nama Kapal',
  nama_kapal_sebelumnya: 'Nama Kapal Sebelumnya',
  code_kapal: 'Kode Kapal',
  sum_insured: 'Sum Insured',
  loss_amount: 'Loss Amount',
  our_loss_amount: 'Our Loss Amount',
  currency: 'Currency',
  date_of_loss: 'Tgl Loss',
  loss_cause: 'Penyebab Loss',
  cause_of_loss: 'Penyebab Loss',
  status: 'Status',
  coverage: 'Coverage',
  start_date: 'Start Date',
  end_date: 'End Date',
  acceptance_status: 'Acceptance Status',
  type_of_vessel: 'Tipe Kapal',
  size_of_vessel: 'Ukuran Kapal',
  year_of_built: 'Thn Bangun',
  type_of_material: 'Material',
  classification: 'Klasifikasi',
  flag: 'Bendera',
  last_docking_date: 'Last Docking',
  jenis_muatan: 'Jenis Muatan',
  trading_area: 'Area Trading',
  insured_value: 'Nilai Pertanggungan',
  premium_rate: 'Premium Rate',
  premium_amount: 'Premium Amount',
  ric: 'RIC',
  riu_share: 'RIU Share',
  riu_gross_premium: 'Gross Premium',
  riu_net_premium: 'Net Premium',
  loss_detail: 'Detail Loss',
  settled_or_os: 'Settled/OS',
};

/** Determine if a table ID refers to the acceptance dataset */
function isAcceptanceTable(tableId) {
  return tableId === 'acceptance' || tableId === 'FACUL_ETL_MH_AKSEPTASI';
}

/** Auto-generate column metadata from a sample row */
function inferColumns(sampleRow, tableId) {
  if (!sampleRow) return [];
  const isAcceptance = isAcceptanceTable(tableId);
  return Object.keys(sampleRow)
    .filter((k) => {
      if (k === 'id') return false;
      // Remove legacy `status` for acceptance (use acceptance_status instead)
      if (isAcceptance && k === 'status') return false;
      return true;
    })
    .map((k) => {
      const isAmt = /(amount|sum_insured|value|premium|insured_value|riu)/i.test(k) && !/rate/i.test(k);
      const isDate = /(date|created_at)/i.test(k);
      const isCode = /(fac_code|reff_number|code_kapal|ric)/i.test(k);
      const isVessel = /nama_kapal/i.test(k);
      return {
        key: k,
        label: COL_LABEL_MAP[k] || k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        dataType: isAmt ? 'NUMERIC' : isDate ? 'DATE' : 'TEXT',
        isAmount: isAmt,
        isDate,
        isCode,
        isVessel,
        bold: k === 'fac_code' || k === 'nama_kapal',
      };
    });
}

/** Build PostgREST filter query string from filter object */
function buildFilterParams(tableId, filters = {}) {
  const parts = [];

  const addIlike = (col, val) => {
    if (val && typeof val === 'string' && val.trim()) {
      parts.push(`${col}=ilike.*${encodeURIComponent(val.trim())}*`);
    }
  };

  // Common filters across tables
  addIlike('fac_code', filters.facCode);
  addIlike('broker', filters.broker);
  addIlike('currency', filters.currency);
  const lossCauseCol = (tableId === 'claim' || tableId === 'facultative_etl_settled_os') ? 'cause_of_loss' : 'loss_cause';
  addIlike(lossCauseCol, filters.lossCause);
  if (filters.dateOfLoss && typeof filters.dateOfLoss === 'string' && filters.dateOfLoss.trim()) {
    parts.push(`date_of_loss=eq.${encodeURIComponent(filters.dateOfLoss.trim())}`);
  }

  // Cedant (direct) - exists as 'direct' in all 4 tables
  const cedantVal = (filters.companyName || filters.direct || '').trim();
  if (cedantVal) {
    parts.push(`direct=ilike.*${encodeURIComponent(cedantVal)}*`);
  }

  // Vessel Name - exists as 'nama_kapal' in all 4 tables
  const vesselNameVal = (filters.vesselName || filters.vesselLossName || '').trim();
  if (vesselNameVal) {
    parts.push(`nama_kapal=ilike.*${encodeURIComponent(vesselNameVal)}*`);
  }

  // Vessel Code - exists as 'code_kapal' in all 4 tables
  const vesselCodeVal = (filters.vesselCode || filters.vesselLossCode || '').trim();
  if (vesselCodeVal) {
    parts.push(`code_kapal=ilike.*${encodeURIComponent(vesselCodeVal)}*`);
  }

  const isAcceptance = isAcceptanceTable(tableId) || tableId.startsWith('etl_out_');

  // Insured Name
  const insuredVal = (filters.insuredName || filters.insuredLossName || '').trim();
  if (insuredVal) {
    const encodedVal = encodeURIComponent(insuredVal);
    if (isAcceptance) {
      parts.push(`nama_tertanggung=ilike.*${encodedVal}*`);
    } else {
      // In Loss PLA and Loss SLA tables, nama_tertanggung has 202k non-null rows while nama_tertanggung_loss has 6k rows.
      // Search both columns using PostgREST OR filter so no matching records are missed.
      parts.push(`or=(nama_tertanggung.ilike.*${encodedVal}*,nama_tertanggung_loss.ilike.*${encodedVal}*)`);
    }
  }

  // Status Filter
  const statusVal = (filters.status || '').trim();
  if (statusVal && statusVal !== 'Semua' && statusVal !== 'Status: Semua') {
    const encodedStatus = encodeURIComponent(statusVal);
    if (isAcceptance) {
      parts.push(`acceptance_status=ilike.*${encodedStatus}*`);
    } else {
      parts.push(`settled_or_os=ilike.*${encodedStatus}*`);
    }
  }

  // Global search across key columns
  if (filters.globalSearch && typeof filters.globalSearch === 'string' && filters.globalSearch.trim()) {
    const gSearch = encodeURIComponent(filters.globalSearch.trim());
    if (isAcceptance) {
      parts.push(`or=(fac_code.ilike.*${gSearch}*,nama_kapal.ilike.*${gSearch}*,direct.ilike.*${gSearch}*,nama_tertanggung.ilike.*${gSearch}*)`);
    } else {
      parts.push(`or=(fac_code.ilike.*${gSearch}*,nama_kapal.ilike.*${gSearch}*,direct.ilike.*${gSearch}*,nama_tertanggung.ilike.*${gSearch}*,nama_tertanggung_loss.ilike.*${gSearch}*)`);
    }
  }

  return parts.join('&');
}

const MAX_BROWSER_XLSX_ROWS = 25000;
const FULL_AKSEPTASI_EXPORT_URL = `${SUPABASE_URL}/storage/v1/object/public/exports/MH_Data_Akseptasi_FULL.xlsx`;

/** Shared helper to format rows into an .xlsx workbook and trigger browser download */
function buildAndDownloadExcel(rowsToExport, tableId, title, fallbackLabel = 'Data') {
  const isAcceptance = isAcceptanceTable(tableId);
  const keys = Object.keys(rowsToExport[0]).filter(
    (k) => k !== 'id' && !(isAcceptance && k === 'status')
  );

  const formattedData = rowsToExport.map((row) => {
    const rowObj = {};
    keys.forEach((k) => {
      const colHeader =
        COL_LABEL_MAP[k] ||
        k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      rowObj[colHeader] =
        row[k] !== null && row[k] !== undefined ? row[k] : '';
    });
    return rowObj;
  });

  const worksheet = XLSX.utils.json_to_sheet(formattedData);

  const colWidths = keys.map((k) => {
    const headerLabel =
      COL_LABEL_MAP[k] ||
      k.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const maxDataLen = Math.max(
      headerLabel.length,
      ...rowsToExport
        .slice(0, 50)
        .map((r) => (r[k] !== null && r[k] !== undefined ? String(r[k]).length : 0))
    );
    return { wch: Math.min(Math.max(maxDataLen + 4, 12), 45) };
  });
  worksheet['!cols'] = colWidths;

  const workbook = XLSX.utils.book_new();
  const cleanSheetName = (title || fallbackLabel || 'Data')
    .replace(/[\\/?*[\]:]/g, '_')
    .slice(0, 31);
  XLSX.utils.book_append_sheet(workbook, worksheet, cleanSheetName);

  const dateStr = new Date().toISOString().slice(0, 10);
  const filename = `${cleanSheetName}_${dateStr}.xlsx`;
  XLSX.writeFile(workbook, filename);
}

export const facLensService = {
  /**
   * Get list of available DWH tables with live row counts
   */
  async getTables() {
    let dynamicTables = [];
    try {
      const genRes = await fetch(
        `${SUPABASE_URL}/rest/v1/generated_tables?select=*&order=created_at.desc`,
        { headers: SUPABASE_HEADERS }
      );
      if (genRes.ok) {
        const genData = await genRes.json();
        dynamicTables = genData.map((g) => ({
          id: g.table_name,
          tableName: g.table_name,
          label: g.label || g.table_name,
          fullLabel: g.label || g.table_name,
          description: g.description,
          source_table: g.source_table,
          count: g.row_count || 0,
          isEtlOutput: true,
        }));
      }
    } catch (err) {
      console.warn('Could not fetch generated_tables', err);
    }

    // Static tables have instant cached counts in TABLE_CONFIG — no heavy parallel queries needed
    return [...TABLE_CONFIG, ...dynamicTables];
  },

  /**
   * Fetch paginated data from a given DWH table directly via Supabase.
   * Supports both static TABLE_CONFIG entries and dynamic ETL output tables.
   * Returns full columns (no hardcoding), inferred from the first row.
   */
  async getTableData({ tab = 'acceptance', filters = {}, page = 1, limit = 50 } = {}) {
    const safeLimit = (limit === 'all' || !Number.isFinite(Number(limit)) || Number(limit) <= 0) ? 50 : Math.min(Number(limit), 200);
    const offset = (limit === 'all') ? 0 : (page - 1) * safeLimit;

    // 1. Check in-memory cache first for instant sub-millisecond response
    const cacheKey = getCacheKey(tab, filters, page, safeLimit);
    const cached = DATA_CACHE.get(cacheKey);
    if (cached && (Date.now() - cached.timestamp < CACHE_TTL_MS)) {
      return { ...cached.data, error: null };
    }

    // Look up in static config first, then dynamic generated tables
    let cfg = TABLE_CONFIG.find((t) => t.id === tab);
    if (!cfg) {
      // Dynamic table: tab IS the tableName (e.g. "etl_out_..._123456")
      cfg = { id: tab, tableName: tab, label: tab, fullLabel: tab, count: 0 };
    }
    const tableName = cfg.tableName;

    const filterQuery = buildFilterParams(tab, filters);
    const paginationClause = `limit=${safeLimit}&offset=${offset}`;

    // Exclude order=id.asc on huge tables to avoid full in-memory sorting
    const queryParts = [
      'select=*',
      paginationClause,
      filterQuery,
    ].filter(Boolean);

    const url = `${SUPABASE_URL}/rest/v1/${tableName}?${queryParts.join('&')}`;

    // Prefer planned count: PostgreSQL returns estimated total in 0.01s without locking or scanning 200k rows
    const requestHeaders = {
      ...SUPABASE_HEADERS,
      Prefer: 'count=planned',
    };

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000); // 10s timeout

      const res = await fetch(url, { headers: requestHeaders, signal: controller.signal });
      clearTimeout(timeoutId);

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Supabase error ${res.status}: ${errText}`);
      }

      const contentRange = res.headers.get('content-range') || '';
      let total = contentRange.includes('/')
        ? parseInt(contentRange.split('/')[1], 10)
        : NaN;
      if (isNaN(total)) {
        total = cfg.count || 0;
      }

      const data = await res.json();
      const columns = inferColumns(data[0] || null, tab);

      const result = {
        data,
        columns,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
        tableName,
        tableId: tab,
        error: null,
      };

      // Store in memory cache
      DATA_CACHE.set(cacheKey, { timestamp: Date.now(), data: result });

      return result;
    } catch (err) {
      console.warn('Supabase fast fetch failed or timed out, trying backend fallback:', err.message);

      // Robust fallback to backend API (superetlapi.vercel.app)
      try {
        const envUrl = import.meta.env.VITE_API_BASE_URL || 'https://superetlapi.vercel.app';
        let base = envUrl.replace(/\/+$/, '');
        if (base.endsWith('/api')) base = base.slice(0, -4);

        const params = new URLSearchParams({
          table: tab,
          tab: tab,
          page: String(page),
          limit: String(safeLimit),
        });
        if (filters.facCode) params.append('fac_code', filters.facCode);
        if (filters.companyName || filters.direct) params.append('company_name', filters.companyName || filters.direct);
        if (filters.vesselName || filters.vesselLossName) params.append('vessel_name', filters.vesselName || filters.vesselLossName);
        if (filters.vesselCode || filters.vesselLossCode) params.append('vessel_code', filters.vesselCode || filters.vesselLossCode);
        if (filters.insuredName || filters.insuredLossName) params.append('insured_name', filters.insuredName || filters.insuredLossName);
        if (filters.status) params.append('status', filters.status);

        const backendController = new AbortController();
        const backendTimeout = setTimeout(() => backendController.abort(), 6000); // 6s backend timeout

        const backendRes = await fetch(`${base}/api/table-data?${params.toString()}`, { signal: backendController.signal });
        clearTimeout(backendTimeout);

        if (backendRes.ok) {
          const backendData = await backendRes.json();
          const fallbackCols = backendData.columns && backendData.columns.length > 0 
            ? backendData.columns 
            : inferColumns(backendData.data[0] || null, tab);

          const result = {
            data: backendData.data || [],
            columns: fallbackCols,
            total: backendData.total || (backendData.data || []).length || cfg.count || 202578,
            page: backendData.page || page,
            limit: backendData.limit || safeLimit,
            totalPages: backendData.totalPages || Math.max(1, Math.ceil((backendData.total || 202578) / safeLimit)),
            tableName,
            tableId: tab,
            error: null,
          };

          DATA_CACHE.set(cacheKey, { timestamp: Date.now(), data: result });
          return result;
        }
      } catch (backendErr) {
        console.error('Backend fallback also failed:', backendErr);
      }

      return {
        data: [],
        columns: [],
        total: cfg.count || 0,
        page,
        limit,
        totalPages: 1,
        tableName,
        tableId: tab,
        error: err.message || 'Gagal terhubung ke Supabase',
      };
    }
  },

  /**
   * Export current data to CSV — fetches ALL rows for the active table (up to 5000).
   */
  async exportToCsv(tableId = 'acceptance', filename, filters = {}) {
    const cfg = TABLE_CONFIG.find((t) => t.id === tableId) || TABLE_CONFIG[0];
    const csvFilename = filename || `export_${tableId}_${new Date().toISOString().slice(0, 10)}.csv`;

    try {
      const filterQuery = buildFilterParams(tableId, filters);
      const queryParts = ['select=*', 'limit=5000', filterQuery].filter(Boolean);
      const url = `${SUPABASE_URL}/rest/v1/${cfg.tableName}?${queryParts.join('&')}`;
      const res = await fetch(url, { headers: SUPABASE_HEADERS });
      const data = await res.json();

      if (!data || !data.length) return;

      const isAcceptance = isAcceptanceTable(tableId);
      const keys = Object.keys(data[0]).filter(
        (k) => k !== 'id' && !(isAcceptance && k === 'status')
      );
      const headerLabels = keys.map(
        (k) => COL_LABEL_MAP[k] || k.replace(/_/g, ' ').toUpperCase()
      );

      const rows = data.map((item) =>
        keys.map((k) => {
          const val = item[k];
          if (val === null || val === undefined) return '""';
          return `"${String(val).replace(/"/g, '""')}"`;
        })
      );

      const csvContent =
        'data:text/csv;charset=utf-8,\uFEFF' +
        [headerLabels.join(','), ...rows.map((r) => r.join(','))].join('\n');

      const link = document.createElement('a');
      link.setAttribute('href', encodeURI(csvContent));
      link.setAttribute('download', csvFilename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error('Export failed:', err);
    }
  },

  /**
   * Export current data to Excel (.xlsx)
   * Fetches all filtered rows from Supabase (or uses in-memory data), formats columns, and downloads .xlsx
   */
  async exportToExcel({
    tableId = 'acceptance',
    title = 'MH - Data Akseptasi',
    filters = {},
    inMemoryData = null,
  } = {}) {
    // Support both static and dynamic ETL output tables
    let cfg = TABLE_CONFIG.find((t) => t.id === tableId);
    if (!cfg) {
      cfg = { id: tableId, tableName: tableId, label: title };
    }
    let rowsToExport = [];

    try {
      if (inMemoryData && inMemoryData.length > 0) {
        rowsToExport = inMemoryData;
      } else {
        const filterQuery = buildFilterParams(tableId, filters);
        const queryParts = ['select=*', 'limit=5000', filterQuery].filter(Boolean);
        const url = `${SUPABASE_URL}/rest/v1/${cfg.tableName}?${queryParts.join('&')}`;
        const res = await fetch(url, { headers: SUPABASE_HEADERS });
        if (res.ok) {
          rowsToExport = await res.json();
        }
      }

      if (!rowsToExport || rowsToExport.length === 0) {
        return { ok: false, message: 'Tidak ada data yang dapat diunduh.' };
      }

      buildAndDownloadExcel(rowsToExport, tableId, title, cfg.label);
      return { ok: true, count: rowsToExport.length };
    } catch (err) {
      console.error('Export to Excel failed:', err);
      return { ok: false, message: 'Gagal mengunduh berkas Excel: ' + (err.message || 'Kesalahan jaringan') };
    }
  },

  /**
   * Hybrid full-data Excel export:
   * - Unfiltered acceptance (216k+ rows): streams pre-generated .xlsx from Supabase Storage as same-origin Blob.
   * - Claim table or filtered queries (<= 25,000 rows): paginated batch fetch from Supabase -> .xlsx.
   */
  async exportAllToExcel({
    tableId = 'acceptance',
    title = 'MH - Data Akseptasi',
    filters = {},
    onProgress = null,
  } = {}) {
    let cfg = TABLE_CONFIG.find((t) => t.id === tableId);
    if (!cfg) {
      cfg = { id: tableId, tableName: tableId, label: title };
    }

    const hasActiveFilters = Object.entries(filters || {}).some(([k, v]) => {
      if (k === 'selectedFile') return false;
      if (k === 'status' && (v === 'Semua' || v === 'Status: Semua')) return false;
      return Boolean(v && typeof v === 'string' && v.trim());
    });

    try {
      // Unfiltered Acceptance (216k+ rows): stream pre-generated file from Supabase Storage into Blob
      if (!hasActiveFilters && isAcceptanceTable(tableId)) {
        const dateStr = new Date().toISOString().slice(0, 10);
        const filename = `MH - Data Akseptasi_${dateStr}.xlsx`;
        onProgress?.({ label: '0%' });

        const res = await fetch(FULL_AKSEPTASI_EXPORT_URL);
        if (!res.ok) {
          throw new Error(`Gagal mengunduh file Excel penuh (${res.status})`);
        }

        const expectedBytes = parseInt(res.headers.get('content-length') || '0', 10) || 28114134;
        let blob;
        if (res.body && typeof res.body.getReader === 'function') {
          const reader = res.body.getReader();
          const chunks = [];
          let received = 0;
          let lastPct = -1;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              chunks.push(value);
              received += value.byteLength;
              const pct = Math.min(99, Math.round((received / expectedBytes) * 100));
              if (pct !== lastPct) {
                lastPct = pct;
                onProgress?.({ label: `${pct}%` });
              }
            }
          }
          onProgress?.({ label: '100%' });
          blob = new Blob(chunks, {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          });
        } else {
          blob = await res.blob();
        }

        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        setTimeout(() => {
          link.remove();
          URL.revokeObjectURL(blobUrl);
        }, 60000);
        return { ok: true };
      }

      const filterQuery = buildFilterParams(tableId, filters);
      const batchSize = 1000;
      const exactHeaders = { ...SUPABASE_HEADERS, Prefer: 'count=exact' };

      const fetchPage = async (offset, includeOrder = true, headers = SUPABASE_HEADERS) => {
        const parts = [
          'select=*',
          includeOrder ? 'order=id.asc' : null,
          `limit=${batchSize}`,
          `offset=${offset}`,
          filterQuery,
        ].filter(Boolean);
        return fetch(`${SUPABASE_URL}/rest/v1/${cfg.tableName}?${parts.join('&')}`, { headers });
      };

      let useOrder = true;
      let firstRes = await fetchPage(0, true, exactHeaders);
      if (firstRes.status === 400) {
        useOrder = false;
        firstRes = await fetchPage(0, false, exactHeaders);
      }
      if (!firstRes.ok) {
        throw new Error(`Supabase error ${firstRes.status}: ${await firstRes.text()}`);
      }

      const contentRange = firstRes.headers.get('content-range') || '';
      const firstRows = await firstRes.json();
      let totalCount = contentRange.includes('/')
        ? parseInt(contentRange.split('/')[1], 10)
        : firstRows.length;
      if (isNaN(totalCount)) {
        totalCount = firstRows.length;
      }

      if (!firstRows.length || totalCount === 0) {
        return { ok: false, message: 'Tidak ada data yang cocok dengan filter untuk diunduh.' };
      }

      if (totalCount > MAX_BROWSER_XLSX_ROWS) {
        return {
          ok: false,
          message: `Hasil filter berjumlah ${totalCount.toLocaleString('id-ID')} baris (melebihi batas aman ${MAX_BROWSER_XLSX_ROWS.toLocaleString('id-ID')} baris untuk ekspor Excel di browser). Silakan persempit filter, atau kosongkan filter untuk mengunduh file Excel lengkap.`,
        };
      }

      const allRows = [...firstRows];
      onProgress?.({
        label: `${allRows.length.toLocaleString('id-ID')}/${totalCount.toLocaleString('id-ID')}`,
      });

      const remainingOffsets = [];
      for (let off = batchSize; off < totalCount; off += batchSize) {
        remainingOffsets.push(off);
      }

      // Fetch remaining pages in small concurrent waves of 3
      const concurrency = 3;
      for (let i = 0; i < remainingOffsets.length; i += concurrency) {
        const wave = remainingOffsets.slice(i, i + concurrency);
        const waveResults = await Promise.all(
          wave.map(async (off) => {
            const res = await fetchPage(off, useOrder, SUPABASE_HEADERS);
            if (!res.ok) {
              throw new Error(`Supabase batch error ${res.status}`);
            }
            return res.json();
          })
        );
        waveResults.forEach((rows) => {
          if (Array.isArray(rows) && rows.length > 0) {
            allRows.push(...rows);
          }
        });
        onProgress?.({
          label: `${Math.min(allRows.length, totalCount).toLocaleString('id-ID')}/${totalCount.toLocaleString('id-ID')}`,
        });
      }

      buildAndDownloadExcel(allRows, tableId, title, cfg.label);
      return { ok: true, count: allRows.length };
    } catch (err) {
      console.error('Export all to Excel failed:', err);
      return { ok: false, message: 'Gagal mengunduh semua data Excel: ' + (err.message || 'Kesalahan jaringan') };
    }
  },



  /**
   * Jalankan ETL lookup via backend API:
   * extract fac_codes dari file → match ke tabel sumber → buat tabel baru di DB.
   * Menggunakan backend /api/etl-lookup (bukan Supabase RPC).
   */
  async createEtlTableRpc(facCodes, baseTableId, outputTitle, fileName) {
    const cfg = TABLE_CONFIG.find(t => t.id === baseTableId) || TABLE_CONFIG[0];
    const envUrl = import.meta.env.VITE_API_BASE_URL || 'https://superetlapi.vercel.app';
    let base = envUrl.replace(/\/+$/, '');
    if (base.endsWith('/api')) base = base.slice(0, -4);

    const payload = {
      fac_codes: facCodes,
      target_table: cfg.tableName,
      output_title: outputTitle,
      file_name: fileName,
    };

    const res = await fetch(`${base}/api/etl-lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`ETL lookup failed: ${res.status} - ${errText}`);
    }

    const data = await res.json();
    return { 
      success: true, 
      tableName: data.table_name,
      matchedCount: data.matched_count,
      totalInput: data.total_input
    };
  },

  /**
   * Rename an ETL output table label.
   * Calls backend PATCH /api/tables/{table_name}, falls back to Supabase direct PATCH.
   */
  async renameGeneratedTable(tableName, newLabel) {
    const envUrl = import.meta.env.VITE_API_BASE_URL || 'https://superetlapi.vercel.app';
    let base = envUrl.replace(/\/+$/, '');
    if (base.endsWith('/api')) base = base.slice(0, -4);

    try {
      const res = await fetch(`${base}/api/tables/${encodeURIComponent(tableName)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: newLabel }),
      });
      if (res.ok) return { success: true };
      throw new Error(`Backend rename failed: ${res.status}`);
    } catch (err) {
      console.warn('Backend rename failed, trying Supabase direct:', err.message);
      // Fallback: Supabase PostgREST direct update
      const res2 = await fetch(
        `${SUPABASE_URL}/rest/v1/generated_tables?table_name=eq.${encodeURIComponent(tableName)}`,
        {
          method: 'PATCH',
          headers: { ...SUPABASE_HEADERS, 'Content-Type': 'application/json' },
          body: JSON.stringify({ label: newLabel }),
        }
      );
      if (!res2.ok) throw new Error(`Supabase rename failed: ${await res2.text()}`);
      return { success: true };
    }
  },

  /**
   * Delete an ETL output table (drops physical table + removes from generated_tables registry).
   * Calls backend DELETE /api/tables/{table_name}, falls back to Supabase direct DELETE.
   */
  async deleteGeneratedTable(tableName) {
    const envUrl = import.meta.env.VITE_API_BASE_URL || 'https://superetlapi.vercel.app';
    let base = envUrl.replace(/\/+$/, '');
    if (base.endsWith('/api')) base = base.slice(0, -4);

    try {
      const res = await fetch(`${base}/api/tables/${encodeURIComponent(tableName)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
      });
      if (res.ok) return { success: true };
      throw new Error(`Backend delete failed: ${res.status}`);
    } catch (err) {
      console.warn('Backend delete failed, trying Supabase direct:', err.message);
      // Fallback: Supabase PostgREST direct delete (only removes registry entry, not physical table)
      const res2 = await fetch(
        `${SUPABASE_URL}/rest/v1/generated_tables?table_name=eq.${encodeURIComponent(tableName)}`,
        { method: 'DELETE', headers: SUPABASE_HEADERS }
      );
      if (!res2.ok) throw new Error(`Supabase delete failed: ${await res2.text()}`);
      return { success: true };
    }
  },

  /**
   * Clear in-memory response cache
   */
  clearCache() {
    DATA_CACHE.clear();
  },
};

export default facLensService;

