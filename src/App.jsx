import React, { useState, useEffect, useCallback, useTransition, useRef } from 'react';
import Sidebar from './components/layout/Sidebar';
import Header from './components/layout/Header';
import DashboardView from './components/dashboard/DashboardView';
import UploadStepOne from './components/upload/UploadStepOne';
import ColumnMappingView from './components/upload/ColumnMappingView';
import HistoryView from './components/history/HistoryView';
import facLensService, { TABLE_CONFIG } from './services/facLensService';
import historyService from './services/historyService';

import './styles/index.css';
import './styles/sidebar.css';
import './styles/dashboard.css';
import './styles/table.css';
import './styles/upload.css';
import './styles/mapping.css';
import './styles/history.css';

// Route detection helper for standalone URLs: /dashboard, /mapping, /upload, /history
const parseCurrentLocation = () => {
  if (typeof window === 'undefined') return { route: 'app', tab: 'dashboard' };
  const pathname = window.location.pathname.toLowerCase().replace(/\/+$/, '') || '/';
  
  if (pathname === '/dashboard') {
    return { route: 'embed-dashboard', tab: 'dashboard' };
  }
  if (pathname === '/mapping') {
    return { route: 'mapping', tab: 'mapping' };
  }
  if (pathname === '/upload') {
    return { route: 'app', tab: 'upload' };
  }
  if (pathname === '/history') {
    return { route: 'app', tab: 'history' };
  }
  return { route: 'app', tab: 'dashboard' };
};

const INITIAL_FILTERS = {
  facCode: '',
  reffNumber: '',
  companyName: '',
  broker: '',
  insuredName: '',
  insuredLossName: '',
  vesselName: '',
  vesselLossName: '',
  vesselCode: '',
  vesselLossCode: '',
  status: '',
  settledOrOs: '',
  propertyCeding: [],
  propertyBroker: [],
  propertyAcceptanceStatus: [],
  extensionCoverage: '',
  jenisAset: '',
  insurableInterest: '',
  lossCause: '',
  currency: '',
  dateOfLoss: ''
};

export default function App() {
  const initialRoute = parseCurrentLocation();
  // 'app' (default with sidebar) | 'embed-dashboard' (SAS Viya embed: full screen, no sidebar) | 'mapping'
  const [currentRoute, setCurrentRoute] = useState(initialRoute.route);
  const [activeTab, setActiveTab] = useState(initialRoute.tab); // 'dashboard' | 'mapping' | 'upload' | 'upload-mapping' | 'history'
  
  // Tab switcher for the DWH tables:
  // 'acceptance' -> FACUL_ETL_MH_AKSEPTASI (MH - Data Akseptasi)
  // 'claim'      -> facultative_etl_settled_os (MH - Data Klaim)
  // 'property'   -> etl_property_output (Property - Data Akseptasi)
  const [selectedTableTab, setSelectedTableTab] = useState('acceptance');

  // Dynamic titles for sheet tabs (synced with table and file titles)
  const [tabTitles, setTabTitles] = useState({
    acceptance: 'MH - Data Akseptasi',
    claim: 'MH - Data Klaim',
    property: 'Property - Data Akseptasi'
  });

  const [isExporting, setIsExporting] = useState(false);
  const [isExportingAll, setIsExportingAll] = useState(false);
  const [exportAllProgress, setExportAllProgress] = useState('');
  const [exportNotice, setExportNotice] = useState(null);

  // Dynamic Pagination — default 50 rows per page
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 50,
    total: 216401,
    totalPages: 4329,
    isAll: false
  });

  // Filters for Dashboard FAC LENS (supports all table columns dynamically)
  const [filters, setFilters] = useState(() => ({ ...INITIAL_FILTERS }));

  const [tableData, setTableData] = useState([]);
  const [tableColumns, setTableColumns] = useState([]);
  const [availableTables, setAvailableTables] = useState(TABLE_CONFIG);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [connectionError, setConnectionError] = useState(null);
  const [, startTransition] = useTransition();

  // Dashboard Dynamic Tabs State
  const [openTabs, setOpenTabs] = useState(['acceptance', 'claim', 'property']);

  const handleAddTab = (tabId) => {
    if (!openTabs.includes(tabId)) {
      setOpenTabs((prev) => [...prev, tabId]);
    }
    setSelectedTableTab(tabId);
  };

  const handleCloseTab = (tabId) => {
    setOpenTabs((prev) => {
      const newTabs = prev.filter((id) => id !== tabId);
      if (tabId === selectedTableTab && newTabs.length > 0) {
        setSelectedTableTab(newTabs[newTabs.length - 1]);
      } else if (newTabs.length === 0) {
        setSelectedTableTab('acceptance');
      }
      return newTabs;
    });
  };

  const handleRenameTab = async (tabId, newTitle) => {
    if (!newTitle || !newTitle.trim()) return;
    const trimmed = newTitle.trim();
    setTabTitles((prev) => ({
      ...prev,
      [tabId]: trimmed
    }));

    if (tabId && (tabId.startsWith('etl_out_') || availableTables.some((t) => t.tableName === tabId))) {
      try {
        await facLensService.renameGeneratedTable(tabId, trimmed);
        await loadAvailableTables();
      } catch (err) {
        console.warn('Failed to update table name in database:', err);
      }
    }
  };

  const handleDeleteTable = async (tabId) => {
    const tableNameToDisplay = tabTitles[tabId] || tabId;
    if (!window.confirm(`Hapus tabel '${tableNameToDisplay}' secara permanen dari database?`)) {
      return;
    }
    setLoading(true);
    try {
      await facLensService.deleteGeneratedTable(tabId);
      handleCloseTab(tabId);
      await loadAvailableTables();
      if (selectedTableTab === tabId) {
        setSelectedTableTab('acceptance');
      }
    } catch (err) {
      alert('Gagal menghapus tabel: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  // Upload & Mapping Flow State
  const [currentUploadFile, setCurrentUploadFile] = useState({
    fileName: 'Data_Mentah_MarineHull.xlsx',
    outputTitle: 'MH - Data Akseptasi',
    fileSize: '14.2 KB',
    cob: 'Marine Hull',
    mappingTemplate: 'Template Akseptasi (Marine Hull)',
    detectedColumns: ['fac_code', 'fac_risk', 'fac_desc', 'fac_old_ref', 'fac_cedant', 'fac_broker', 'fac_insured', 'currency', 'fac_totsi', 'fac_our_amt']
  });

  const [backgroundProcessing, setBackgroundProcessing] = useState(null);

  // Selected file for history detail modal from Dashboard RecentOutput
  const [selectedHistoryDetail, setSelectedHistoryDetail] = useState(null);

  // Load available DWH tables
  const loadAvailableTables = useCallback(async () => {
    try {
      const list = await facLensService.getTables();
      if (list && list.length > 0) {
        setAvailableTables(list);
      }
    } catch (err) {
      console.warn('Could not load tables:', err);
    }
  }, []);

  useEffect(() => {
    loadAvailableTables();
  }, [loadAvailableTables]);

  // Listen for browser navigation (back/forward)
  useEffect(() => {
    const handlePopState = () => {
      const loc = parseCurrentLocation();
      setCurrentRoute(loc.route);
      setActiveTab(loc.tab);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const handleTabChange = (tab, path) => {
    setSelectedHistoryDetail(null);
    setActiveTab(tab);

    const targetPath = path || (tab === 'dashboard' ? '/' : `/${tab}`);
    window.history.pushState(null, '', targetPath);

    if (targetPath === '/dashboard') {
      setCurrentRoute('embed-dashboard');
    } else if (targetPath === '/mapping' || tab === 'mapping') {
      setCurrentRoute('mapping');
    } else {
      setCurrentRoute('app');
    }
  };

  // Tracking request ID to prevent race conditions when typing or switching tabs quickly
  const requestIdRef = useRef(0);

  const loadData = useCallback(async () => {
    const currentRequestId = ++requestIdRef.current;
    setLoading(true);
    try {
      const response = await facLensService.getTableData({
        tab: selectedTableTab,
        filters,
        page: 1,
        limit: 50,
      });

      // Discard stale out-of-order responses if a newer request was dispatched
      if (currentRequestId !== requestIdRef.current) {
        return;
      }

      if (response.error) {
        setConnectionError(response.error);
      } else {
        setConnectionError(null);
      }

      startTransition(() => {
        const rows = response.data || [];
        setTableData(rows);
        setTableColumns(response.columns || []);
        setHasMore(rows.length >= 50);
        setPagination((prev) => ({
          ...prev,
          page: 1,
          total: response.total || 0,
          totalPages: response.totalPages || 1,
        }));
      });
    } catch (err) {
      if (currentRequestId === requestIdRef.current) {
        console.error('Failed to load table data:', err);
      }
    } finally {
      if (currentRequestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [selectedTableTab, filters]);

  // Seamless background pagination: loads next 50 rows when scrolling near bottom
  const loadMore = useCallback(async () => {
    if (loading || isLoadingMore || !hasMore) return;
    const currentRequestId = requestIdRef.current;
    setIsLoadingMore(true);
    try {
      const nextPage = Math.floor(tableData.length / 50) + 1;
      const response = await facLensService.getTableData({
        tab: selectedTableTab,
        filters,
        page: nextPage,
        limit: 50,
      });

      if (currentRequestId !== requestIdRef.current) {
        return;
      }

      const newRows = response.data || [];
      if (newRows.length > 0) {
        startTransition(() => {
          setTableData((prev) => [...prev, ...newRows]);
          setHasMore(newRows.length >= 50);
        });
      } else {
        setHasMore(false);
      }
    } catch (err) {
      if (currentRequestId === requestIdRef.current) {
        console.warn('Auto background load failed:', err);
      }
    } finally {
      if (currentRequestId === requestIdRef.current) {
        setIsLoadingMore(false);
      }
    }
  }, [loading, isLoadingMore, hasMore, tableData.length, selectedTableTab, filters]);

  useEffect(() => {
    if (activeTab === 'dashboard') {
      loadData();
    }
  }, [activeTab, loadData]);

  const handleFilterChange = (field, value) => {
    setFilters((prev) => {
      const updated = { ...prev, [field]: value };
      // Keep equivalent keys synchronized across table tab views
      if (field === 'vesselName' || field === 'vesselLossName') {
        updated.vesselName = value;
        updated.vesselLossName = value;
      }
      if (field === 'vesselCode' || field === 'vesselLossCode') {
        updated.vesselCode = value;
        updated.vesselLossCode = value;
      }
      if (field === 'insuredName' || field === 'insuredLossName') {
        updated.insuredName = value;
        updated.insuredLossName = value;
      }
      return updated;
    });
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const handleClearFilters = () => {
    setFilters({ ...INITIAL_FILTERS });
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const handleRemoveFilter = (key) => {
    setFilters((prev) => {
      const emptyVal = Array.isArray(INITIAL_FILTERS[key]) ? [] : '';
      const updated = { ...prev, [key]: emptyVal };
      if (key === 'vesselName' || key === 'vesselLossName') {
        updated.vesselName = '';
        updated.vesselLossName = '';
      }
      if (key === 'vesselCode' || key === 'vesselLossCode') {
        updated.vesselCode = '';
        updated.vesselLossCode = '';
      }
      if (key === 'insuredName' || key === 'insuredLossName') {
        updated.insuredName = '';
        updated.insuredLossName = '';
      }
      return updated;
    });
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const handleSelectTableTab = (newTab) => {
    setSelectedTableTab(newTab);
    setExportNotice(null);
    setTableData([]);
    setTableColumns([]);
    setLoading(true);
    setPagination((prev) => ({ ...prev, page: 1 }));
  };

  const handlePageChange = (newPage) => {
    setPagination((prev) => ({ ...prev, page: newPage }));
  };

  const handleLimitChange = (newLimit) => {
    if (newLimit === 'all') {
      setPagination((prev) => ({ ...prev, limit: 2000, isAll: true, page: 1 }));
    } else {
      setPagination((prev) => ({ ...prev, limit: Number(newLimit), isAll: false, page: 1 }));
    }
  };

  const handleExportData = async () => {
    const currentTitle =
      tabTitles[selectedTableTab] ||
      availableTables.find((t) => t.id === selectedTableTab)?.label ||
      'MH - Data Akseptasi';
    setExportNotice(null);
    setIsExporting(true);
    try {
      const res = await facLensService.exportToExcel({
        tableId: selectedTableTab,
        title: currentTitle,
        filters,
        inMemoryData: tableData
      });
      if (res && !res.ok && res.message) {
        setExportNotice({ type: 'error', text: res.message });
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportAllData = async () => {
    const currentTitle =
      tabTitles[selectedTableTab] ||
      availableTables.find((t) => t.id === selectedTableTab)?.label ||
      'MH - Data Akseptasi';
    setExportNotice(null);
    setIsExportingAll(true);
    setExportAllProgress('Menyiapkan...');
    try {
      const res = await facLensService.exportAllToExcel({
        tableId: selectedTableTab,
        title: currentTitle,
        filters,
        onProgress: ({ label, loaded, total }) => {
          if (label) {
            setExportAllProgress(label);
          } else if (loaded !== undefined && total !== undefined) {
            setExportAllProgress(`${loaded.toLocaleString('id-ID')}/${total.toLocaleString('id-ID')}`);
          }
        }
      });
      if (res && !res.ok && res.message) {
        setExportNotice({ type: 'error', text: res.message });
      }
    } finally {
      setIsExportingAll(false);
      setExportAllProgress('');
    }
  };

  // Upload -> Mapping Navigation
  const handleProceedToMapping = (fileData) => {
    setCurrentUploadFile(fileData);
    handleTabChange('upload-mapping', '/mapping');
  };



  // Background processing trigger
  const handleRunInBackground = (fileInfo) => {
    setBackgroundProcessing({
      fileName: fileInfo.fileName,
      progress: 74
    });
    // Auto clear after 8 seconds
    setTimeout(() => {
      setBackgroundProcessing(null);
    }, 8000);
  };

  const handleStartParsing = (mappingData, skipNavigation = false) => {
    return handleEtlComplete(mappingData, skipNavigation);
  };

  // ETL Process Complete: extract fac_codes dari file -> call RPC to create table
  const handleEtlComplete = async (mappingData, skipNavigation = false) => {

    // Gunakan mappingData yang dipass dari handleStartParsing, fallback ke currentUploadFile
    const mData = mappingData || currentUploadFile || {};
    const fileInfo = mData.fileInfo || mData || {};
    
    const outputTitle = fileInfo.outputTitle ||
      fileInfo.fileName?.replace(/\.[^/.]+$/, '') || 'Hasil ETL';
    const template = mData.templateName || fileInfo.mappingTemplate || '';
    const fileRows = mData.fileRows || fileInfo.fileRows || [];
    const mappings = mData.mappings || fileInfo.mappings || [];
    const fileName = fileInfo.fileName || 'upload.xlsx';


    // Tentukan target base table
    let tableId = 'acceptance';
    if (
      template.includes('Klaim') ||
      template.includes('PLA') ||
      template.includes('SLA') ||
      template.includes('Settle') ||
      outputTitle.toLowerCase().includes('klaim') ||
      outputTitle.toLowerCase().includes('pla') ||
      outputTitle.toLowerCase().includes('sla')
    ) {
      tableId = 'claim';
    }

    // Robust detection of the column holding fac_code / policy reference
    let facCodeSourceCol = null;
    if (mappings && mappings.length > 0) {
      const facMap = mappings.find(m => 
        m.field_db === 'fac_code' || 
        m.field_db === 'kode_fac' ||
        m.standard_name?.toLowerCase().includes('fac code') || 
        m.standard_name?.toLowerCase().includes('kode fac')
      );
      if (facMap && facMap.excel_col && facMap.excel_col !== '-- Pilih Kolom Excel --') {
        facCodeSourceCol = facMap.excel_col;
      }
    }

    // If not explicitly mapped, inspect fileRows keys directly
    if (!facCodeSourceCol && fileRows.length > 0) {
      const firstRow = fileRows[0] || {};
      const rowKeys = Object.keys(firstRow);
      // Priority 1: common fac code identifiers
      const exactMatch = rowKeys.find(k => {
        const clean = k.toLowerCase().replace(/[\s_-]/g, '');
        return ['faccode', 'kodefac', 'faccd', 'nofac', 'facno', 'ccosrefcode1', 'ccosrefcode'].includes(clean);
      });
      // Priority 2: partial match on fac + code
      const partialMatch = rowKeys.find(k => {
        const lk = k.toLowerCase();
        return lk.includes('fac') && (lk.includes('code') || lk.includes('cd') || lk.includes('kode'));
      });
      // Priority 3: reference or policy
      const refMatch = rowKeys.find(k => {
        const lk = k.toLowerCase();
        return lk.includes('ref') || lk.includes('polis') || lk.includes('policy') || lk.includes('slip');
      });

      facCodeSourceCol = exactMatch || partialMatch || refMatch || (rowKeys.length === 1 ? rowKeys[0] : 'fac_code');
    }

    let facCodes = [];
    if (fileRows.length > 0 && facCodeSourceCol) {
      // PRESERVE EXACT ROW ORDER & ALL ROWS (NO DEDUPLICATION VIA SET)
      const targetLower = facCodeSourceCol.toLowerCase();
      facCodes = fileRows
        .map(row => {
          let val = row[facCodeSourceCol];
          if (val === undefined || val === null || val === '') {
            const matchedKey = Object.keys(row).find(k => k.toLowerCase() === targetLower);
            if (matchedKey) val = row[matchedKey];
          }
          return val !== undefined && val !== null ? String(val).trim() : '';
        })
        .filter(Boolean);
    }

    // ── STEP 1: Buat Physical Table via RPC ──
    setLoading(true);
    let newTabKey = tableId; // fallback jika gagal
    let etlResult = null;
    try {
      if (facCodes.length > 0) {
        etlResult = await facLensService.createEtlTableRpc(facCodes, tableId, outputTitle, fileName);
        if (etlResult.success && etlResult.tableName) {
          newTabKey = etlResult.tableName; // Pakai nama tabel yg baru dibuat
        }
      }
    } catch (err) {
      console.error('Failed to create ETL table:', err);
    }

    // Refresh daftar tabel (termasuk yang baru dibuat dari GENERATED_TABLES)
    await loadAvailableTables();

    const matchedCount = etlResult?.matchedCount ?? facCodes.length;
    const totalInput = etlResult?.totalInput ?? facCodes.length;

    // ── STEP 2: Register tab baru & navigasi ke dashboard ──
    const newTableConfig = {
      id: newTabKey,
      label: outputTitle,
      tableName: newTabKey,
      count: matchedCount,
      columnsCount: 0
    };
    setAvailableTables(prev => {
      if (!prev.some(t => t.id === newTabKey)) {
        return [...prev, newTableConfig];
      }
      return prev;
    });

    setTabTitles(prev => ({ ...prev, [newTabKey]: outputTitle }));
    setOpenTabs(prev => prev.includes(newTabKey) ? prev : [...prev, newTabKey]);
    setSelectedTableTab(newTabKey);
    
    if (!skipNavigation) {
      handleTabChange('dashboard', '/');
    }
    
    setLoading(false);

    // Simpan ke history
    historyService?.createHistory?.({
      file_name: fileName,
      file_size: currentUploadFile.fileSize || '0 KB',
      file_type: 'XLSX',
      cedant: currentUploadFile.cedant || '-',
      cob: currentUploadFile.cob || 'Marine Hull',
      status: 'Berhasil Dimuat',
      records_count: matchedCount,
      schema_accuracy: 100.0,
      duration_seconds: 3.5,
      log_message: `Tabel ETL fisik (${newTabKey}) berhasil dibuat dengan ${matchedCount} data cocok dari ${totalInput} input.`,
    }).catch(() => {});
    
    return { 
      newTabKey, 
      outputTitle, 
      facCodesCount: facCodes.length,
      matchedCount,
      totalInput
    };
  };

  // From Recent Output on Dashboard to History Detail
  const handleSelectRecentDetail = (file) => {
    setSelectedHistoryDetail(file);
    handleTabChange('history', '/history');
  };

  const isEmbedMode = currentRoute === 'embed-dashboard';

  // Header Titles
  let headerTitle = 'Dashboard';
  let headerSubtitle = '';
  if (isEmbedMode) {
    headerTitle = 'Dashboard';
    headerSubtitle = '';
  } else if (activeTab === 'mapping' || activeTab === 'upload-mapping') {
    headerTitle = 'Mapping';
    headerSubtitle = 'Konfigurasi Pemetaan Kolom COB Marine Hull (MR11 Raw)';
  } else if (activeTab === 'upload') {
    headerTitle = 'Upload';
  } else if (activeTab === 'history') {
    headerTitle = 'History';
    headerSubtitle = 'Log Eksekusi & Riwayat Berkas Reasuransi';
  }

  return (
    <div className={`app-layout ${isEmbedMode ? 'embed-dashboard' : ''}`}>
      {/* Sidebar navigation: Hidden completely in SAS Viya embed mode */}
      {!isEmbedMode && (
        <Sidebar
          activeTab={activeTab === 'upload-mapping' ? 'mapping' : activeTab}
          onTabChange={handleTabChange}
        />
      )}

      <div className={`main-content-wrapper ${isEmbedMode ? 'embed-mode' : ''}`}>
        <Header title={headerTitle} subtitle={headerSubtitle} />

        {/* Global background processing banner indicator if running in background */}
        {backgroundProcessing && (
          <div style={{
            background: '#f0fdf4',
            borderBottom: '1px solid #bbf7d0',
            padding: '10px 32px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '0.82rem',
            color: '#166534'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: '#10b981',
                boxShadow: '0 0 6px #10b981'
              }} />
              <span>
                <strong>Pemrosesan Berkas:</strong> Sedang memvalidasi skema berkas <em>{backgroundProcessing.fileName}</em>
              </span>
            </div>
          </div>
        )}

        <main className={`page-container ${isEmbedMode ? 'embed-mode' : ''} ${activeTab === 'history' ? 'history-page' : ''}`}>
          {/* 1. Dashboard View (Standard or SAS Viya Embed Mode) */}
          {activeTab === 'dashboard' && (
            <DashboardView
              tableData={tableData}
              tableColumns={tableColumns}
              tables={availableTables}
              loading={loading}
              filters={filters}
              onFilterChange={handleFilterChange}
              onClearFilters={handleClearFilters}
              onRemoveFilter={handleRemoveFilter}
              selectedTableTab={selectedTableTab}
              onSelectTableTab={(newTab) => {
                handleSelectTableTab(newTab);
              }}
              openTabs={openTabs}
              onAddTab={handleAddTab}
              onCloseTab={handleCloseTab}
              pagination={pagination}
              onPageChange={handlePageChange}
              onLimitChange={handleLimitChange}
              onRefresh={() => {
                loadData();
                loadAvailableTables();
              }}
              onExport={handleExportData}
              onExportAll={handleExportAllData}
              tabTitles={tabTitles}
              onRenameTab={handleRenameTab}
              onDeleteTable={handleDeleteTable}
              isExporting={isExporting}
              isExportingAll={isExportingAll}
              exportAllProgress={exportAllProgress}
              exportNotice={exportNotice}
              onDismissExportNotice={() => setExportNotice(null)}
              onLoadMore={loadMore}
              hasMore={hasMore}
              isLoadingMore={isLoadingMore}
            />
          )}

          {/* 2. Mapping View (Halaman /mapping) */}
          {(activeTab === 'mapping' || activeTab === 'upload-mapping') && (
            <ColumnMappingView
              fileInfo={currentUploadFile}
              onBack={() => handleTabChange('dashboard', '/')}
              onCancel={() => handleTabChange('dashboard', '/')}
              onStartParsing={handleStartParsing}
              onNavigateToDashboard={(tabKey, title) => {
                const targetKey = tabKey || 'acceptance';
                const resolvedTitle = title || currentUploadFile.outputTitle || 'Hasil ETL';
                setTabTitles((prev) => ({
                  ...prev,
                  [targetKey]: resolvedTitle
                }));
                handleAddTab(targetKey);
                setSelectedTableTab(targetKey);
                loadAvailableTables();
                handleTabChange('dashboard', '/');
              }}
            />
          )}

          {/* 3. Upload Step 1 (Halaman /upload) */}
          {activeTab === 'upload' && (
            <UploadStepOne
              onProceedToMapping={handleProceedToMapping}
            />
          )}

          {/* 4. History View (Halaman /history) */}
          {activeTab === 'history' && (
            <HistoryView
              initialFileDetail={selectedHistoryDetail}
            />
          )}
        </main>
      </div>
    </div>
  );
}
