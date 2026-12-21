import React from 'react';
import SheetTabBar from './SheetTabBar';
import FacLensBanner from './FacLensBanner';
import DataTable from './DataTable';

/**
 * DashboardView — 3-layer frozen header design:
 *   [1] Sheet Tabs Bar      — always visible, no scroll
 *   [2] FAC LENS Filter     — always visible, no scroll
 *   [3] Table column header — sticky within the table scroll area
 *   [4] Data rows           — ONLY this part scrolls
 *   [5] Pagination footer   — always visible below scroll area
 */
export default function DashboardView({
  tableData,
  tableColumns = [],
  tables = [],
  loading,
  filters,
  onFilterChange,
  onClearFilters,
  onRemoveFilter,
  selectedTableTab = 'acceptance',
  onSelectTableTab,
  openTabs = [],
  onAddTab,
  onCloseTab,
  pagination,
  onPageChange,
  onLimitChange,
  onRefresh,
  onExport,
  onExportAll,
  tabTitles = {},
  onRenameTab,
  onDeleteTable,
  isExporting = false,
  isExportingAll = false,
  exportAllProgress = '',
  exportNotice = null,
  onDismissExportNotice,
  onLoadMore,
  hasMore = false,
  isLoadingMore = false,
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* ① Sheet Tabs — STATIC, never moves */}
      <SheetTabBar
        tables={tables}
        selectedTab={selectedTableTab}
        onSelectTab={onSelectTableTab}
        openTabs={openTabs}
        onAddTab={onAddTab}
        onCloseTab={onCloseTab}
        onRefresh={onRefresh}
        onExport={onExport}
        onExportAll={onExportAll}
        tabTitles={tabTitles}
        onRenameTab={onRenameTab}
        onDeleteTable={onDeleteTable}
        isExporting={isExporting}
        isExportingAll={isExportingAll}
        exportAllProgress={exportAllProgress}
      />

      {exportNotice && (
        <div
          role="alert"
          style={{
            background: '#fef2f2',
            borderBottom: '1px solid #fecaca',
            color: '#991b1b',
            padding: '10px 20px',
            fontSize: '0.84rem',
            fontWeight: 500,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexShrink: 0,
          }}
        >
          <span>{exportNotice.text}</span>
          {onDismissExportNotice && (
            <button
              type="button"
              onClick={onDismissExportNotice}
              style={{
                background: 'none',
                border: 'none',
                color: '#991b1b',
                fontWeight: 700,
                cursor: 'pointer',
                fontSize: '0.9rem',
                padding: '0 4px',
              }}
              title="Tutup"
            >
              ×
            </button>
          )}
        </div>
      )}

      {openTabs.length === 0 ? (
        <div style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#64748b',
          fontSize: '1.1rem',
          fontWeight: 500,
          background: '#f8fafc',
          border: '1px dashed #cbd5e1',
          margin: '20px',
          borderRadius: '8px'
        }}>
          Tidak ada data yang ditampilkan
        </div>
      ) : (
        <>
          {/* ② FAC LENS Filter Banner — STATIC, never moves */}
          <FacLensBanner
            filters={filters}
            onFilterChange={onFilterChange}
            onClearFilters={onClearFilters}
            activeTab={selectedTableTab}
          />

          {/* ③④ Data Table — column header sticky, rows scroll with clean auto background pagination */}
          <DataTable
            data={tableData}
            columns={tableColumns}
            loading={loading}
            activeTab={selectedTableTab}
            onLoadMore={onLoadMore}
            hasMore={hasMore}
            isLoadingMore={isLoadingMore}
          />
        </>
      )}
    </div>
  );
}
