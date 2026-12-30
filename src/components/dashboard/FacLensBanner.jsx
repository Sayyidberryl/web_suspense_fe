import React, { useState, useEffect, useRef } from 'react';
import { Check, ChevronDown, RotateCcw, X } from 'lucide-react';
import facLensService from '../../services/facLensService';

// Definitions of all available filterable columns for each table tab
// Acceptance: fac code, cedant name, insured name, vessel name, vessel code
// Claim: fac code, cedant name, insured name, vessel loss name, vessel loss code, OS/SETTLED dropdown
// Property: Fac code (text), Cedant Name (checklist), Broker Name (checklist), Acceptance status (checklist),
//           Insured Name (text), Extension coverage (dropdown), Jenis aset (dropdown), Insurable interest (dropdown)
export const TABLE_COLUMN_DEFINITIONS = {
  acceptance: [
    { key: 'facCode', label: 'FAC Code', type: 'text', placeholder: 'Cari fac_code...' },
    { key: 'companyName', label: 'Cedant Name', type: 'text', placeholder: 'Nama cedant (Direct)...' },
    { key: 'insuredName', label: 'Insured Name', type: 'text', placeholder: 'Nama tertanggung...' },
    { key: 'vesselName', label: 'Vessel Name', type: 'text', placeholder: 'Nama kapal...' },
    { key: 'vesselCode', label: 'Vessel Code', type: 'text', placeholder: 'Kode kapal...' }
  ],
  claim: [
    { key: 'facCode', label: 'FAC Code', type: 'text', placeholder: 'Cari fac_code...' },
    { key: 'companyName', label: 'Cedant Name', type: 'text', placeholder: 'Nama cedant (Direct)...' },
    { key: 'insuredName', label: 'Insured Name', type: 'text', placeholder: 'Nama tertanggung...' },
    { key: 'vesselLossName', label: 'Vessel Loss Name', type: 'text', placeholder: 'Nama kapal loss...' },
    { key: 'vesselLossCode', label: 'Vessel Loss Code', type: 'text', placeholder: 'Kode kapal loss...' },
    {
      key: 'settledOrOs',
      label: 'OS / Settled',
      type: 'select',
      placeholder: 'Semua',
      options: ['OS', 'SETTLED']
    }
  ],
  property: [
    { key: 'facCode', label: 'Fac Code', type: 'text', placeholder: 'Cari fac_code...' },
    { key: 'propertyCeding', label: 'Cedant Name', type: 'checklist', placeholder: 'Pilih Cedant...', optionKey: 'ceding' },
    { key: 'propertyBroker', label: 'Broker Name', type: 'checklist', placeholder: 'Pilih Broker...', optionKey: 'broker' },
    { key: 'propertyAcceptanceStatus', label: 'Acceptance Status', type: 'checklist', placeholder: 'Pilih Status...', optionKey: 'acceptance_status' },
    { key: 'insuredName', label: 'Insured Name', type: 'text', placeholder: 'Nama tertanggung...' },
    { key: 'extensionCoverage', label: 'Extension Coverage', type: 'select', placeholder: 'Semua', optionKey: 'extension_coverage' },
    { key: 'jenisAset', label: 'Jenis Aset', type: 'select', placeholder: 'Semua', optionKey: 'jenis_aset' },
    { key: 'insurableInterest', label: 'Insurable Interest', type: 'select', placeholder: 'Semua', optionKey: 'insurable_interest' }
  ]
};

const DEFAULT_COLUMNS = {
  acceptance: ['facCode', 'companyName', 'insuredName', 'vesselName', 'vesselCode'],
  claim: ['facCode', 'companyName', 'insuredName', 'vesselLossName', 'vesselLossCode', 'settledOrOs'],
  property: [
    'facCode',
    'propertyCeding',
    'propertyBroker',
    'propertyAcceptanceStatus',
    'insuredName',
    'extensionCoverage',
    'jenisAset',
    'insurableInterest'
  ]
};

function ChecklistFilter({ label, placeholder, options = [], selected = [], onChange }) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    function handleOutside(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    }
    function handleEsc(e) {
      if (e.key === 'Escape') setIsOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen]);

  const filteredOptions = searchTerm.trim()
    ? options.filter((opt) => opt.toLowerCase().includes(searchTerm.trim().toLowerCase()))
    : options;

  const toggleValue = (val) => {
    if (selected.includes(val)) {
      onChange(selected.filter((item) => item !== val));
    } else {
      onChange([...selected, val]);
    }
  };

  const handleSelectVisible = () => {
    const merged = Array.from(new Set([...selected, ...filteredOptions]));
    onChange(merged);
  };

  const displayText =
    selected.length === 0
      ? placeholder
      : selected.length === 1
      ? selected[0]
      : `${selected.length} dipilih (${selected.slice(0, 2).join(', ')}${selected.length > 2 ? ', ...' : ''})`;

  return (
    <div ref={wrapRef} className="banner-filter-input-wrap" style={{ position: 'relative' }}>
      <button
        type="button"
        className="banner-checklist-trigger"
        onClick={() => setIsOpen((prev) => !prev)}
        title={selected.length > 0 ? selected.join(', ') : placeholder}
      >
        <span className={`banner-checklist-text ${selected.length === 0 ? 'placeholder' : ''}`}>
          {displayText}
        </span>
      </button>

      {selected.length > 0 ? (
        <button
          type="button"
          className="banner-filter-clear-btn"
          onClick={(e) => {
            e.stopPropagation();
            onChange([]);
          }}
          title={`Hapus filter ${label}`}
        >
          <X size={13} />
        </button>
      ) : (
        <span className="banner-select-chevron">
          <ChevronDown size={14} />
        </span>
      )}

      {isOpen && (
        <div className="banner-checklist-popover">
          {options.length > 8 && (
            <input
              type="text"
              className="banner-checklist-search"
              placeholder={`Cari ${label}...`}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              autoFocus
            />
          )}

          <div className="banner-checklist-list">
            {filteredOptions.length === 0 ? (
              <div className="banner-checklist-empty">
                {options.length === 0 ? 'Memuat opsi...' : 'Tidak ada opsi yang cocok'}
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const isChecked = selected.includes(opt);
                return (
                  <label key={opt} className="column-checkbox-item">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleValue(opt)}
                    />
                    <span className="column-checkbox-custom">
                      {isChecked && <Check size={11} />}
                    </span>
                    <span className="column-checkbox-label">{opt}</span>
                  </label>
                );
              })
            )}
          </div>

          <div className="banner-checklist-footer">
            <button type="button" className="popover-btn-link" onClick={handleSelectVisible}>
              Pilih Semua
            </button>
            <button
              type="button"
              className="popover-btn-link"
              onClick={() => {
                onChange([]);
                setSearchTerm('');
              }}
            >
              Reset
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function FacLensBanner({
  filters = {},
  onFilterChange,
  onClearFilters,
  activeTab = 'acceptance'
}) {
  const availableColumns = TABLE_COLUMN_DEFINITIONS[activeTab] || TABLE_COLUMN_DEFINITIONS.acceptance;

  const [visibleColumns, setVisibleColumns] = useState(() => {
    return DEFAULT_COLUMNS[activeTab] || availableColumns.slice(0, 5).map((c) => c.key);
  });

  const [propertyOptions, setPropertyOptions] = useState({
    ceding: [],
    broker: [],
    acceptance_status: [],
    extension_coverage: [],
    jenis_aset: [],
    insurable_interest: []
  });

  // Local state for smooth, instant typing without waiting for server response
  const [localValues, setLocalValues] = useState(filters);
  const debounceTimerRef = useRef({});

  // Sync local values when filters prop changes (e.g. from Clear Filters)
  useEffect(() => {
    setLocalValues(filters);
  }, [filters]);

  // Sync visible columns when tab changes — load exact columns for active tab
  useEffect(() => {
    const cols = DEFAULT_COLUMNS[activeTab] || availableColumns.map((c) => c.key);
    setVisibleColumns(cols);
  }, [activeTab]);

  // Load distinct filter options when Property tab is active
  useEffect(() => {
    if (activeTab !== 'property') return;
    let cancelled = false;
    facLensService.getPropertyFilterOptions().then((opts) => {
      if (!cancelled && opts) {
        setPropertyOptions(opts);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  const getDisplayValue = (colKey) => {
    if (colKey === 'vesselName' || colKey === 'vesselLossName') {
      return localValues.vesselLossName || localValues.vesselName || filters.vesselLossName || filters.vesselName || '';
    }
    if (colKey === 'vesselCode' || colKey === 'vesselLossCode') {
      return localValues.vesselLossCode || localValues.vesselCode || filters.vesselLossCode || filters.vesselCode || '';
    }
    if (colKey === 'insuredName' || colKey === 'insuredLossName') {
      return localValues.insuredLossName || localValues.insuredName || filters.insuredLossName || filters.insuredName || '';
    }
    return localValues[colKey] !== undefined ? localValues[colKey] : (filters[colKey] || '');
  };

  const hasAnyFilter = availableColumns.some((col) => {
    const val = filters[col.key];
    if (col.key === 'vesselName' || col.key === 'vesselLossName') {
      return Boolean((filters.vesselLossName || filters.vesselName || '').trim());
    }
    if (col.key === 'vesselCode' || col.key === 'vesselLossCode') {
      return Boolean((filters.vesselLossCode || filters.vesselCode || '').trim());
    }
    if (col.key === 'insuredName' || col.key === 'insuredLossName') {
      return Boolean((filters.insuredLossName || filters.insuredName || '').trim());
    }
    if (Array.isArray(val)) return val.length > 0;
    return Boolean(val && typeof val === 'string' && val.trim());
  });

  const handleInputChange = (colKey, val) => {
    setLocalValues((prev) => {
      const next = { ...prev, [colKey]: val };
      if (colKey === 'vesselName' || colKey === 'vesselLossName') {
        next.vesselName = val;
        next.vesselLossName = val;
      }
      if (colKey === 'vesselCode' || colKey === 'vesselLossCode') {
        next.vesselCode = val;
        next.vesselLossCode = val;
      }
      if (colKey === 'insuredName' || colKey === 'insuredLossName') {
        next.insuredName = val;
        next.insuredLossName = val;
      }
      return next;
    });

    if (debounceTimerRef.current[colKey]) {
      clearTimeout(debounceTimerRef.current[colKey]);
    }

    debounceTimerRef.current[colKey] = setTimeout(() => {
      onFilterChange(colKey, val);
    }, 350);
  };

  const handleImmediateChange = (colKey, val) => {
    setLocalValues((prev) => ({ ...prev, [colKey]: val }));
    onFilterChange(colKey, val);
  };

  const handleClearField = (colKey, emptyVal = '') => {
    if (debounceTimerRef.current[colKey]) {
      clearTimeout(debounceTimerRef.current[colKey]);
    }
    setLocalValues((prev) => {
      const next = { ...prev, [colKey]: emptyVal };
      if (colKey === 'vesselName' || colKey === 'vesselLossName') {
        next.vesselName = '';
        next.vesselLossName = '';
      }
      if (colKey === 'vesselCode' || colKey === 'vesselLossCode') {
        next.vesselCode = '';
        next.vesselLossCode = '';
      }
      if (colKey === 'insuredName' || colKey === 'insuredLossName') {
        next.insuredName = '';
        next.insuredLossName = '';
      }
      return next;
    });
    onFilterChange(colKey, emptyVal);
  };

  const handleResetAll = () => {
    setLocalValues({});
    Object.values(debounceTimerRef.current).forEach((t) => clearTimeout(t));
    if (onClearFilters) {
      onClearFilters();
    }
  };

  const handleKeyDown = (colKey, e) => {
    if (e.key === 'Enter') {
      if (debounceTimerRef.current[colKey]) {
        clearTimeout(debounceTimerRef.current[colKey]);
      }
      onFilterChange(colKey, getDisplayValue(colKey));
    }
  };

  const gridStyle =
    activeTab === 'property'
      ? { gridTemplateColumns: 'repeat(4, minmax(180px, 1fr))' }
      : {
          gridTemplateColumns: `repeat(${Math.min(Math.max(visibleColumns.length, 1), 6)}, minmax(150px, 1fr))`
        };

  return (
    <div className="fac-lens-banner">
      {/* Banner Header — centered title, subtle Reset Filter button on the right when active */}
      <div className="banner-header-row">
        <div className="banner-title-group" style={{ flex: 1, textAlign: 'center' }}>
          <h2 className="banner-title">FAC LENS</h2>
          <p className="banner-subtitle">
            Facultative Data Intelligence &amp; Analytics Dashboard
          </p>
        </div>

        {hasAnyFilter && (
          <button
            type="button"
            className="btn-banner-reset-filters"
            onClick={handleResetAll}
            title="Reset semua filter ke kondisi awal"
          >
            <RotateCcw size={13} />
            <span>Reset Filter</span>
          </button>
        )}
      </div>

      {/* Filter Inputs Grid */}
      <div className="banner-filters-dynamic" style={gridStyle}>
        {visibleColumns.map((colKey) => {
          const colDef = availableColumns.find((c) => c.key === colKey) || {
            key: colKey,
            label: colKey,
            type: 'text',
            placeholder: `Filter ${colKey}...`
          };
          const val = getDisplayValue(colKey);
          const hasVal = Array.isArray(val)
            ? val.length > 0
            : Boolean(val && String(val).trim());

          if (colDef.type === 'checklist') {
            const opts = colDef.options || (colDef.optionKey ? propertyOptions[colDef.optionKey] || [] : []);
            const selectedArr = Array.isArray(val) ? val : [];
            return (
              <div key={colKey} className={`banner-filter-group ${hasVal ? 'has-value' : ''}`}>
                <span className="banner-filter-label">{colDef.label}</span>
                <ChecklistFilter
                  label={colDef.label}
                  placeholder={colDef.placeholder}
                  options={opts}
                  selected={selectedArr}
                  onChange={(nextArr) => handleImmediateChange(colKey, nextArr)}
                />
              </div>
            );
          }

          if (colDef.type === 'select') {
            const opts = colDef.options || (colDef.optionKey ? propertyOptions[colDef.optionKey] || [] : []);
            const strVal = typeof val === 'string' ? val : '';
            return (
              <div key={colKey} className={`banner-filter-group ${hasVal ? 'has-value' : ''}`}>
                <span className="banner-filter-label">{colDef.label}</span>
                <div className="banner-filter-input-wrap">
                  <select
                    className="banner-filter-input banner-filter-select"
                    value={strVal}
                    onChange={(e) => handleImmediateChange(colKey, e.target.value)}
                  >
                    <option value="">{colDef.placeholder || 'Semua'}</option>
                    {opts.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                  {hasVal ? (
                    <button
                      type="button"
                      className="banner-filter-clear-btn"
                      onClick={() => handleClearField(colKey, '')}
                      title={`Hapus filter ${colDef.label}`}
                    >
                      <X size={13} />
                    </button>
                  ) : (
                    <span className="banner-select-chevron">
                      <ChevronDown size={14} />
                    </span>
                  )}
                </div>
              </div>
            );
          }

          return (
            <div key={colKey} className={`banner-filter-group ${hasVal ? 'has-value' : ''}`}>
              <span className="banner-filter-label">{colDef.label}</span>
              <div className="banner-filter-input-wrap">
                <input
                  type="text"
                  className="banner-filter-input"
                  placeholder={colDef.placeholder}
                  value={typeof val === 'string' ? val : ''}
                  onChange={(e) => handleInputChange(colKey, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(colKey, e)}
                />
                {hasVal && (
                  <button
                    type="button"
                    className="banner-filter-clear-btn"
                    onClick={() => handleClearField(colKey, '')}
                    title={`Hapus filter ${colDef.label}`}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
