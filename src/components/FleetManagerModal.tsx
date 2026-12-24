import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Car,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Power,
  Search,
  X,
} from 'lucide-react';
import type { FleetVehicle, Language, VehicleClass } from '../types/agreement';
import { OMAN_PLATE_CODES, VEHICLE_COLOURS } from '../data/options';
import { t } from '../i18n/translations';
import {
  ApiError,
  archiveFleetVehicle,
  createFleetVehicle,
  updateFleetVehicle,
  type FleetVehiclePayload,
} from '../utils/storage';
import { SelectWithOther } from './SelectWithOther';
import { useBodyScrollLock } from '../utils/useBodyScrollLock';

interface FleetManagerModalProps {
  lang: Language;
  vehicles: FleetVehicle[];
  loading: boolean;
  loadError: string;
  onRefresh: () => Promise<void>;
  onVehiclesChange: (next: FleetVehicle[]) => void;
  onClose: () => void;
  onSessionExpired: () => void;
  onShowToast: (text: string, tone?: 'ok' | 'err') => void;
}

type StatusFilter = 'all' | 'active' | 'inactive';

const EMPTY_FORM: FleetVehiclePayload = {
  name: '',
  plateCode: '',
  plateNumber: '',
  colour: '',
  vehicleClass: 'salon',
  dailyRateOmr: '',
  weeklyRateOmr: '',
  monthlyRateOmr: '',
  isActive: true,
};

function sanitizeRateInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length <= 2) return cleaned;
  return `${parts[0]}.${parts.slice(1).join('')}`;
}

export function FleetManagerModal({
  lang,
  vehicles,
  loading,
  loadError,
  onRefresh,
  onVehiclesChange,
  onClose,
  onSessionExpired,
  onShowToast,
}: FleetManagerModalProps) {
  const copy = t(lang);
  const isAr = lang === 'ar';

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [mode, setMode] = useState<'list' | 'form'>('list');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FleetVehiclePayload>(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null);

  useBodyScrollLock(true);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mode === 'form' && !submitting) {
          setMode('list');
          setFormError('');
        } else if (!submitting) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, onClose, submitting]);

  const colourOptions = useMemo(
    () =>
      VEHICLE_COLOURS.map((c) => ({
        value: c.value,
        label: isAr ? c.labelAr : c.labelEn,
        swatch: c.swatch,
      })),
    [isAr]
  );

  const filteredVehicles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return vehicles.filter((v) => {
      if (filter === 'active' && !v.isActive) return false;
      if (filter === 'inactive' && v.isActive) return false;
      if (!q) return true;
      return [v.name, v.plateCode, v.plateNumber, v.fullPlate, v.colour, v.vehicleClass]
        .map((f) => String(f || '').toLowerCase())
        .some((f) => f.includes(q));
    });
  }, [filter, query, vehicles]);

  const activeCount = useMemo(() => vehicles.filter((v) => v.isActive).length, [vehicles]);
  const inactiveCount = vehicles.length - activeCount;

  const openAddForm = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
    setFormError('');
    setConfirmArchiveId(null);
    setMode('form');
  };

  const openEditForm = (vehicle: FleetVehicle) => {
    setEditingId(vehicle.id);
    setForm({
      name: vehicle.name,
      plateCode: vehicle.plateCode,
      plateNumber: vehicle.plateNumber,
      colour: vehicle.colour,
      vehicleClass: vehicle.vehicleClass,
      dailyRateOmr: vehicle.dailyRateOmr,
      weeklyRateOmr: vehicle.weeklyRateOmr,
      monthlyRateOmr: vehicle.monthlyRateOmr,
      isActive: vehicle.isActive,
    });
    setFormError('');
    setConfirmArchiveId(null);
    setMode('form');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const cleanName = form.name.trim();
    const cleanPlate = form.plateNumber.trim();
    if (!cleanName) {
      setFormError(isAr ? 'يرجى إدخال نوع وموديل السيارة.' : 'Please enter the vehicle make and model.');
      return;
    }
    if (!cleanPlate) {
      setFormError(isAr ? 'يرجى إدخال رقم اللوحة.' : 'Please enter the registration plate number.');
      return;
    }

    setSubmitting(true);
    try {
      const payload: FleetVehiclePayload = {
        ...form,
        name: cleanName,
        plateCode: form.plateCode.trim().toUpperCase(),
        plateNumber: cleanPlate.toUpperCase(),
        colour: form.colour.trim(),
        dailyRateOmr: form.dailyRateOmr.trim() || '0.000',
        weeklyRateOmr: form.weeklyRateOmr.trim() || '0.000',
        monthlyRateOmr: form.monthlyRateOmr.trim() || '0.000',
      };

      if (editingId) {
        const updated = await updateFleetVehicle(editingId, payload);
        onVehiclesChange(vehicles.map((v) => (v.id === updated.id ? updated : v)));
        onShowToast(copy.vehicleUpdated);
      } else {
        const created = await createFleetVehicle(payload);
        const next = [...vehicles, created].sort((a, b) => {
          if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
          return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        });
        onVehiclesChange(next);
        onShowToast(copy.vehicleAdded);
      }

      setMode('list');
      setEditingId(null);
      setForm({ ...EMPTY_FORM });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSessionExpired();
        return;
      }
      setFormError(err instanceof Error ? err.message : copy.fleetLoadError);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (vehicle: FleetVehicle) => {
    setBusyId(vehicle.id);
    try {
      const updated = await updateFleetVehicle(vehicle.id, { isActive: !vehicle.isActive });
      onVehiclesChange(vehicles.map((v) => (v.id === updated.id ? updated : v)));
      onShowToast(updated.isActive ? copy.vehicleActivated : copy.vehicleDeactivated);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSessionExpired();
        return;
      }
      onShowToast(err instanceof Error ? err.message : copy.fleetLoadError, 'err');
    } finally {
      setBusyId(null);
    }
  };

  const handleArchive = async (vehicle: FleetVehicle) => {
    setBusyId(vehicle.id);
    try {
      await archiveFleetVehicle(vehicle.id);
      onVehiclesChange(vehicles.filter((v) => v.id !== vehicle.id));
      setConfirmArchiveId(null);
      onShowToast(copy.vehicleArchived);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSessionExpired();
        return;
      }
      onShowToast(err instanceof Error ? err.message : copy.fleetLoadError, 'err');
    } finally {
      setBusyId(null);
    }
  };

  const inputCls =
    'w-full h-11 px-3 rounded-xl border border-bm-border bg-white text-base sm:text-sm text-bm-navy placeholder:text-bm-muted/60 focus:outline-none focus:ring-2 focus:ring-bm-teal/30 focus:border-bm-teal';
  const monoInputCls = `${inputCls} font-mono tabular-nums`;

  return (
    <div
      className="fixed inset-0 z-50 bg-bm-navy/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manage-fleet-title"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="w-full sm:max-w-2xl max-h-[92dvh] sm:max-h-[86dvh] bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-bm-border flex flex-col overflow-hidden"
        dir={isAr ? 'rtl' : 'ltr'}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky Header */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 bg-slate-50 border-b border-bm-border flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Car className="w-4 h-4 text-bm-teal shrink-0" />
              <h2 id="manage-fleet-title" className="text-base font-bold text-bm-navy truncate">
                {mode === 'form'
                  ? editingId
                    ? copy.editVehicle
                    : copy.addVehicle
                  : copy.manageFleet}
              </h2>
            </div>
            <p className="text-xs text-bm-muted mt-0.5 leading-snug">
              {copy.manageFleetSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label={copy.close}
            className="w-9 h-9 shrink-0 rounded-lg border border-bm-border bg-white text-bm-navy hover:bg-slate-100 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        {mode === 'form' ? (
          <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
              {formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 flex items-start gap-2 text-xs font-medium text-red-800"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-bm-muted mb-1">
                  {copy.vehicleMakeModel} <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder={copy.vehicleMakeModelPlaceholder}
                  className={inputCls}
                  maxLength={120}
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-bm-muted mb-1">
                    {copy.plateCodeLabel} &amp; {copy.plateNumberLabel} <span className="text-red-600">*</span>
                  </label>
                  <div className="flex gap-2" dir="ltr">
                    <select
                      aria-label={copy.plateCodeLabel}
                      value={form.plateCode}
                      onChange={(e) => setForm((p) => ({ ...p, plateCode: e.target.value }))}
                      className="h-11 px-2 rounded-xl border border-bm-border bg-white text-base sm:text-sm font-mono font-bold text-bm-navy focus:outline-none focus:ring-2 focus:ring-bm-teal/30 shrink-0 max-w-[104px]"
                    >
                      <option value="">{copy.plateCode}</option>
                      {OMAN_PLATE_CODES.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={form.plateNumber}
                      onChange={(e) => setForm((p) => ({ ...p, plateNumber: e.target.value }))}
                      placeholder="45678"
                      className={`${monoInputCls} min-w-0 flex-1`}
                      maxLength={24}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-bm-muted mb-1">
                    {copy.vehicleColourLabel}
                  </label>
                  <SelectWithOther
                    value={form.colour}
                    onChange={(val) => setForm((p) => ({ ...p, colour: val }))}
                    options={colourOptions}
                    placeholder={copy.selectColour}
                    otherLabel={copy.otherCustom}
                    ariaLabel={copy.vehicleColourLabel}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-bm-muted mb-1">
                    {copy.vehicleClassLabel}
                  </label>
                  <select
                    value={form.vehicleClass}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, vehicleClass: e.target.value as VehicleClass }))
                    }
                    className={inputCls}
                  >
                    <option value="salon">{copy.salonClass}</option>
                    <option value="4wd">{copy.fourWdClass}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-bm-muted mb-1">
                    {copy.statusLabel}
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, isActive: true }))}
                      className={`h-11 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                        form.isActive
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-white border-bm-border text-bm-muted hover:bg-slate-50'
                      }`}
                    >
                      {copy.statusActive}
                    </button>
                    <button
                      type="button"
                      onClick={() => setForm((p) => ({ ...p, isActive: false }))}
                      className={`h-11 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                        !form.isActive
                          ? 'bg-slate-100 border-slate-400 text-slate-800'
                          : 'bg-white border-bm-border text-bm-muted hover:bg-slate-50'
                      }`}
                    >
                      {copy.statusInactive}
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-bm-muted mb-1">
                    {copy.dailyRateOmr}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    value={form.dailyRateOmr}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, dailyRateOmr: sanitizeRateInput(e.target.value) }))
                    }
                    placeholder="20.000"
                    className={monoInputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-bm-muted mb-1">
                    {copy.weeklyRateOmr}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    value={form.weeklyRateOmr}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, weeklyRateOmr: sanitizeRateInput(e.target.value) }))
                    }
                    placeholder="120.000"
                    className={monoInputCls}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-bm-muted mb-1">
                    {copy.monthlyRateOmr}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    dir="ltr"
                    value={form.monthlyRateOmr}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, monthlyRateOmr: sanitizeRateInput(e.target.value) }))
                    }
                    placeholder="380.000"
                    className={monoInputCls}
                  />
                </div>
              </div>
            </div>

            <div className="shrink-0 px-4 sm:px-5 py-3 bg-slate-50 border-t border-bm-border flex items-center justify-end gap-2 safe-bottom">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setMode('list');
                  setFormError('');
                }}
                className="min-h-[42px] px-4 rounded-xl border border-bm-border bg-white text-sm font-semibold text-bm-navy hover:bg-slate-100 cursor-pointer disabled:opacity-50"
              >
                {copy.cancel}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[42px] px-5 rounded-xl bg-bm-teal text-white text-sm font-semibold hover:bg-bm-teal/90 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
                <span>{submitting ? copy.savingVehicle : copy.saveVehicle}</span>
              </button>
            </div>
          </form>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Search & Filters + Add button */}
            <div className="shrink-0 px-4 sm:px-5 py-3 border-b border-bm-border/70 bg-white space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-bm-muted absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={copy.fleetSearchPlaceholder}
                    className="w-full h-11 ps-9 pe-3 rounded-xl border border-bm-border bg-slate-50/70 text-base sm:text-sm text-bm-navy placeholder:text-bm-muted/70 focus:outline-none focus:ring-2 focus:ring-bm-teal/30 focus:bg-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={openAddForm}
                  className="h-11 px-4 rounded-xl bg-bm-teal text-white text-sm font-semibold hover:bg-bm-teal/90 inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>{copy.addVehicle}</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto">
                {(
                  [
                    ['all', `${copy.fleetFilterAll} (${vehicles.length})`],
                    ['active', `${copy.fleetFilterActive} (${activeCount})`],
                    ['inactive', `${copy.fleetFilterInactive} (${inactiveCount})`],
                  ] as Array<[StatusFilter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      filter === key
                        ? 'bg-bm-navy text-white border-bm-navy'
                        : 'bg-white text-bm-muted border-bm-border hover:text-bm-navy'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Vehicle List */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-2.5 safe-bottom">
              {loading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-bm-muted">
                  <Loader2 className="w-6 h-6 animate-spin text-bm-teal" />
                </div>
              ) : loadError ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 flex flex-col items-center gap-2 text-center">
                  <AlertCircle className="w-5 h-5 text-red-700" />
                  <p className="text-xs font-medium text-red-800">{loadError}</p>
                  <button
                    type="button"
                    onClick={() => void onRefresh()}
                    className="min-h-[36px] px-3 rounded-lg bg-white border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    {copy.refresh}
                  </button>
                </div>
              ) : vehicles.length === 0 ? (
                <div className="py-10 px-4 rounded-xl border border-dashed border-bm-border bg-slate-50/70 text-center space-y-2">
                  <Car className="w-8 h-8 text-bm-muted/60 mx-auto" />
                  <p className="text-sm font-bold text-bm-navy">{copy.noFleetVehicles}</p>
                  <p className="text-xs text-bm-muted max-w-sm mx-auto leading-relaxed">
                    {copy.noFleetVehiclesDesc}
                  </p>
                  <button
                    type="button"
                    onClick={openAddForm}
                    className="mt-2 min-h-[40px] px-4 rounded-xl bg-bm-teal text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-bm-teal/90 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{copy.addVehicle}</span>
                  </button>
                </div>
              ) : filteredVehicles.length === 0 ? (
                <p className="py-8 text-center text-xs font-medium text-bm-muted">
                  {copy.noFleetMatches}
                </p>
              ) : (
                filteredVehicles.map((v) => {
                  const isBusy = busyId === v.id;
                  const confirming = confirmArchiveId === v.id;
                  return (
                    <div
                      key={v.id}
                      className={`rounded-xl border p-3.5 transition-colors ${
                        v.isActive
                          ? 'bg-white border-bm-border'
                          : 'bg-slate-50/80 border-bm-border/80'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-bm-navy break-words">
                              {v.name}
                            </span>
                            <span
                              className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 border border-bm-border text-bm-navy"
                              dir="ltr"
                            >
                              {v.fullPlate}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                                v.isActive
                                  ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                                  : 'text-slate-600 bg-slate-100 border-slate-300'
                              }`}
                            >
                              {v.isActive && <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />}
                              <span>{v.isActive ? copy.statusActive : copy.statusInactive}</span>
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-bm-muted">
                            <span>{v.vehicleClass === '4wd' ? copy.fourWdClass : copy.salonClass}</span>
                            {v.colour && <span>• {v.colour}</span>}
                            <span className="font-mono text-bm-navy font-semibold" dir="ltr">
                              {v.dailyRateOmr} OMR/d · {v.weeklyRateOmr}/w · {v.monthlyRateOmr}/m
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openEditForm(v)}
                            className="min-h-[38px] px-2.5 rounded-lg border border-bm-border bg-white text-bm-navy hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Pencil className="w-3.5 h-3.5 shrink-0" />
                            <span>{isAr ? 'تعديل' : 'Edit'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleActive(v)}
                            title={v.isActive ? copy.deactivateVehicle : copy.activateVehicle}
                            className={`min-h-[38px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                              v.isActive
                                ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100/80'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/80'
                            }`}
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                            ) : (
                              <Power className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>{v.isActive ? copy.deactivateVehicle : copy.activateVehicle}</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmArchiveId(confirming ? null : v.id)}
                            aria-label={copy.archiveVehicle}
                            title={copy.archiveVehicle}
                            className="min-h-[38px] min-w-[38px] px-2 rounded-lg border border-red-200 bg-red-50/70 text-red-700 hover:bg-red-100/80 inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                          >
                            <Archive className="w-3.5 h-3.5 shrink-0" />
                          </button>
                        </div>
                      </div>

                      {confirming && (
                        <div className="mt-3 pt-2.5 border-t border-red-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <p className="text-xs font-medium text-red-800">
                            {copy.confirmArchiveVehicle}
                          </p>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => setConfirmArchiveId(null)}
                              className="min-h-[36px] px-3 rounded-lg border border-bm-border bg-white text-xs font-semibold text-bm-navy cursor-pointer"
                            >
                              {copy.cancel}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleArchive(v)}
                              className="min-h-[36px] px-3 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                            >
                              {isBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              <span>{copy.archiveVehicle}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
