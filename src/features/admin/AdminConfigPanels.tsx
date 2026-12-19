import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CalendarOff,
  Car,
  Clock,
  Layers,
  MapPin,
  Plus,
  RefreshCw,
  Save,
  Settings2,
  Tag,
  X,
} from 'lucide-react';
import * as parkingData from './parkingConfigData';
import type {
  CategoryRow,
  ClosureRow,
  FacilityRow,
  HoursRow,
  SlotRow,
  ZoneRow,
} from './parkingConfigData';
import { useToast } from '../../components/Toast';
import {
  ActionButton,
  EmptyState,
  PanelCard,
  StatusPill,
  SurfaceCard,
} from '../../components/ui/SlotixUI';
import { formatDateTime } from '../../utils/format';
import { HoldToDelete } from '../../components/HoldToDelete';
import { GlassDatePicker, GlassTimePicker } from '../../components/GlassDateRangePicker';
import { GlassSelect } from '../../components/GlassSelect';
import { StaggerView } from '../../components/StaggerView';

const inputClass =
  'w-full rounded-lg border border-[#2e323c] bg-[#13151b] px-3 py-2 text-xs text-[#f8fafc] outline-none focus:border-[#e07a5f]';
const labelClass =
  'block text-[10px] font-semibold uppercase tracking-[0.08em] text-[#64748b] mb-1';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// Manual entry reads Monday → Sunday.
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

const rupees = (cents: number) => `₹${(Number(cents || 0) / 100).toLocaleString('en-IN')}`;
const toCents = (value: string) => Math.max(0, Math.round(Number(value || 0) * 100));
const toRupees = (cents: number) => (Number(cents || 0) / 100).toString();

interface LocationOption {
  id: number;
  name: string;
  code: string;
}

const EMPTY_FACILITY = {
  name: '',
  address: '',
  city: '',
  latitude: '',
  longitude: '',
  totalCapacity: '0',
  rate: '50',
  contactPhone: '',
  status: 'active',
};

const EMPTY_PRICING = {
  currency: 'INR',
  graceMinutes: '10',
  overstayRate: '0',
  advanceWindow: '24',
  advanceUnit: 'hours',
  minDuration: '30',
  allowWalkin: true,
};

const EMPTY_CATEGORY = {
  code: '',
  name: '',
  vehicleType: 'car',
  rate: '20',
  capacity: '0',
  description: '',
};

const EMPTY_ZONE = {
  name: '',
  floor: '',
  capacity: '0',
  rate: '',
  status: 'open',
  description: '',
};

const CLAIM_REASONS = ['Maintenance', 'Festival', 'VIP Event', 'Fumigation', 'Other'];

export function AdminParkingConfigPanel({ locations }: { locations: LocationOption[] }) {
  const { notify } = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  const [facilities, setFacilities] = useState<FacilityRow[]>([]);
  const [locationId, setLocationId] = useState('');
  const [facilityDrawer, setFacilityDrawer] = useState<'add' | 'edit' | null>(null);
  const [facilityForm, setFacilityForm] = useState({ ...EMPTY_FACILITY });

  const [pricing, setPricing] = useState({ ...EMPTY_PRICING });

  const [hours, setHours] = useState<HoursRow[]>([]);
  const [isOpen247, setIsOpen247] = useState(false);
  const [bulkHours, setBulkHours] = useState({ openTime: '09:00', closeTime: '21:00' });

  const [closures, setClosures] = useState<ClosureRow[]>([]);
  const [closureForm, setClosureForm] = useState({
    startsAt: '',
    endsAt: '',
    reason: 'Maintenance',
    zoneId: '',
  });

  const [zones, setZones] = useState<ZoneRow[]>([]);
  const [slots, setSlots] = useState<SlotRow[]>([]);
  const [zoneForm, setZoneForm] = useState({ ...EMPTY_ZONE });
  const [zoneEditId, setZoneEditId] = useState<number | null>(null);
  const [zoneDraft, setZoneDraft] = useState({ ...EMPTY_ZONE });

  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [categoryForm, setCategoryForm] = useState({ ...EMPTY_CATEGORY });
  const [categoryEditId, setCategoryEditId] = useState<number | null>(null);
  const [categoryDraft, setCategoryDraft] = useState({ ...EMPTY_CATEGORY });

  const [manualSlot, setManualSlot] = useState({
    zoneId: '',
    slotCode: '',
    categoryId: '',
    status: 'available',
  });
  const [bulkSlot, setBulkSlot] = useState({
    zoneId: '',
    prefix: 'A-',
    start: '1',
    end: '20',
    categoryId: '',
    status: 'available',
  });
  const [gridZoneId, setGridZoneId] = useState('');

  const selected = useMemo(
    () => facilities.find((facility) => String(facility.id) === locationId) ?? null,
    [facilities, locationId]
  );

  /* ------------------------------------------------------------------ load */

  /** One place for read failures: the toast carries the reason. */
  const failLoad = useCallback(
    (error: unknown, fallback: string) => {
      notify(error instanceof Error ? error.message : fallback, 'error');
    },
    [notify]
  );

  const loadCategories = useCallback(async () => {
    try {
      setCategories(await parkingData.loadCategories());
    } catch (error) {
      failLoad(error, 'Unable to load categories.');
    }
  }, [failLoad]);

  const applyFacilityList = useCallback(
    (rows: FacilityRow[], preferredId?: number | null) => {
      setFacilities(rows);
      setLocationId((previous) => {
        const wanted = preferredId ?? (previous ? Number(previous) : null);
        if (wanted && rows.some((row) => row.id === wanted)) return String(wanted);
        return rows[0] ? String(rows[0].id) : '';
      });
    },
    []
  );

  const loadFacilities = useCallback(
    async (preferredId?: number | null) => {
      try {
        const allowedIds = new Set(locations.map((location) => location.id));
        const rows = (await parkingData.loadFacilities()).filter(
          (row) => allowedIds.size === 0 || allowedIds.has(row.id)
        );
        // Prefer the explicit id, then the facility picked in the top switcher.
        const stored = Number(window.localStorage.getItem('slotix.active-facility') || '') || null;
        applyFacilityList(rows, preferredId ?? stored);
      } catch (error) {
        failLoad(error, 'Unable to load parking facilities.');
      }
    },
    [applyFacilityList, failLoad, locations]
  );

  const loadLocationConfig = useCallback(
    async (id: string) => {
      if (!id) {
        setHours([]);
        setClosures([]);
        setZones([]);
        setSlots([]);
        return;
      }
      const numericId = Number(id);
      try {
        const [hoursRes, zoneRows, slotRows] = await Promise.all([
          parkingData.loadHours(numericId),
          parkingData.loadZones(numericId),
          parkingData.loadSlots(numericId),
        ]);
        const closureRows = await parkingData.loadClosures(numericId, zoneRows);
        setHours(hoursRes.hours);
        setIsOpen247(Boolean(hoursRes.isOpen247));
        setClosures(closureRows);
        setZones(zoneRows);
        setSlots(slotRows);
        setGridZoneId((previous) => {
          if (previous && zoneRows.some((zone) => String(zone.id) === previous)) {
            return previous;
          }
          return zoneRows[0] ? String(zoneRows[0].id) : '';
        });
        setManualSlot((previous) => ({
          ...previous,
          zoneId: zoneRows.some((zone) => String(zone.id) === previous.zoneId)
            ? previous.zoneId
            : zoneRows[0]
              ? String(zoneRows[0].id)
              : '',
        }));
        setBulkSlot((previous) => ({
          ...previous,
          zoneId: zoneRows.some((zone) => String(zone.id) === previous.zoneId)
            ? previous.zoneId
            : zoneRows[0]
              ? String(zoneRows[0].id)
              : '',
        }));
      } catch (error) {
        failLoad(error, 'Unable to load facility configuration.');
      }
    },
    [failLoad]
  );

  useEffect(() => {
    void loadCategories();
    void loadFacilities();
  }, [loadCategories, loadFacilities]);

  useEffect(() => {
    void loadLocationConfig(locationId);
  }, [locationId, loadLocationConfig]);

  // Follow the header "All facilities" switcher.
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ locationId?: number }>).detail;
      if (detail?.locationId) setLocationId(String(detail.locationId));
    };
    window.addEventListener('slotix:select-facility', handler);
    return () => window.removeEventListener('slotix:select-facility', handler);
  }, []);

  // Pricing form follows the selected facility.
  useEffect(() => {
    if (!selected) return;
    setPricing({
      currency: selected.settings.currency || 'INR',
      graceMinutes: String(selected.settings.graceMinutes ?? 10),
      overstayRate: toRupees(selected.settings.overstayPenaltyCents),
      advanceWindow: String(selected.settings.advanceWindowHours ?? 24),
      advanceUnit: selected.settings.advanceWindowUnit === 'days' ? 'days' : 'hours',
      minDuration: String(selected.settings.minBookingMinutes ?? 30),
      allowWalkin: selected.settings.allowWalkin ?? true,
    });
  }, [selected]);

  /* --------------------------------------------------------- facility form */

  const openAddFacility = () => {
    setFacilityForm({ ...EMPTY_FACILITY });
    setFacilityDrawer('add');
  };

  // Facility detail fields follow the selected facility (unless a new one is being added).
  useEffect(() => {
    if (!selected || facilityDrawer === 'add') return;
    setFacilityForm({
      name: selected.name,
      address: selected.address,
      city: selected.city,
      latitude: selected.latitude ? String(selected.latitude) : '',
      longitude: selected.longitude ? String(selected.longitude) : '',
      totalCapacity: String(selected.settings.totalCapacity ?? 0),
      rate: toRupees(selected.hourlyRateCents),
      contactPhone: selected.settings.contactPhone ?? '',
      status: selected.status === 'inactive' ? 'inactive' : 'active',
    });
  }, [selected, facilityDrawer]);

  /** One primary action: save the facility details, the pricing rules and the hours. */
  const saveConfiguration = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (!selected) {
      notify('Select a parking facility first.', 'error');
      return;
    }
    setBusy('save-all');
    try {
      await parkingData.saveFacilityDetails(selected.id, {
        name: facilityForm.name,
        address: facilityForm.address,
        city: facilityForm.city,
        latitude: facilityForm.latitude === '' ? null : Number(facilityForm.latitude),
        longitude: facilityForm.longitude === '' ? null : Number(facilityForm.longitude),
        totalCapacity: Number(facilityForm.totalCapacity) || 0,
        hourlyRateCents: toCents(facilityForm.rate),
        contactPhone: facilityForm.contactPhone,
        status: facilityForm.status,
      });
      await parkingData.saveSettings(selected.id, {
        baseHourlyRateCents: toCents(facilityForm.rate),
        currency: pricing.currency,
        graceMinutes: Number(pricing.graceMinutes) || 0,
        overstayPenaltyCents: toCents(pricing.overstayRate),
        advanceWindowHours: Number(pricing.advanceWindow) || 1,
        advanceWindowUnit: pricing.advanceUnit as 'hours' | 'days',
        minBookingMinutes: Number(pricing.minDuration) || 0,
        allowWalkin: pricing.allowWalkin,
      });
      await parkingData.saveHours(
        selected.id,
        DAY_ORDER.map((dayOfWeek) => {
          const row = hours.find((entry) => entry.dayOfWeek === dayOfWeek);
          return {
            id: row?.id ?? 0,
            dayOfWeek,
            openTime: row?.openTime ?? '00:00',
            closeTime: row?.closeTime ?? '23:59',
            isClosed: row?.isClosed ?? false,
          };
        }),
        isOpen247
      );
      await Promise.all([loadFacilities(selected.id), loadLocationConfig(String(selected.id))]);
      notify(
        `Configuration saved. ${selected.name} now shows the new rate, slots and hours on the customer map.`,
        'success'
      );
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to save the configuration.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const saveFacility = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy('facility');
    try {
      const newId = await parkingData.createFacility({
        name: facilityForm.name,
        address: facilityForm.address,
        city: facilityForm.city,
        latitude: facilityForm.latitude === '' ? null : Number(facilityForm.latitude),
        longitude: facilityForm.longitude === '' ? null : Number(facilityForm.longitude),
        totalCapacity: Number(facilityForm.totalCapacity) || 0,
        hourlyRateCents: toCents(facilityForm.rate),
        contactPhone: facilityForm.contactPhone,
        status: facilityForm.status,
      });
      await loadFacilities(newId);
      setFacilityDrawer(null);
      notify('Facility created and selected.', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to save the facility.', 'error');
    } finally {
      setBusy(null);
    }
  };

  /* ------------------------------------------------------------ categories */

  const createCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy('category');
    try {
      await parkingData.createCategory({
        code: categoryForm.code,
        name: categoryForm.name,
        vehicleType: categoryForm.vehicleType,
        hourlyRateCents: toCents(categoryForm.rate),
        capacity: Number(categoryForm.capacity) || 0,
        description: categoryForm.description,
      });
      notify('Parking category created.', 'success');
      setCategoryForm({ ...EMPTY_CATEGORY });
      await loadCategories();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to create category.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const patchCategory = async (
    id: number,
    body: {
      code?: string;
      name?: string;
      vehicleType?: string;
      hourlyRateCents?: number;
      capacity?: number;
      description?: string;
      isActive?: boolean;
    },
    message: string
  ) => {
    setBusy(`cat-${id}`);
    try {
      await parkingData.updateCategory(id, body);
      notify(message, 'success');
      setCategoryEditId(null);
      await loadCategories();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to update category.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const deleteCategory = async (row: CategoryRow) => {
    setBusy(`cat-${row.id}`);
    try {
      await parkingData.deleteCategory(row.id);
      notify(`Category ${row.name} deleted. Its slots now have no category.`, 'success');
      await Promise.all([loadCategories(), loadLocationConfig(locationId)]);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to delete category.', 'error');
    } finally {
      setBusy(null);
    }
  };

  /* ---------------------------------------------------------------- hours */

  const persistHours = async (rows: HoursRow[], message: string, open247 = isOpen247) => {
    if (!locationId) return;
    setBusy('hours');
    try {
      await parkingData.saveHours(
        Number(locationId),
        rows.map((row) => ({
          id: row.id,
          dayOfWeek: row.dayOfWeek,
          openTime: row.openTime,
          closeTime: row.closeTime,
          isClosed: row.isClosed,
        })),
        open247
      );
      notify(message, 'success');
      await loadLocationConfig(locationId);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to save operating hours.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const updateHourRow = (dayOfWeek: number, patch: Partial<HoursRow>) => {
    setHours((previous) =>
      previous.map((row) => (row.dayOfWeek === dayOfWeek ? { ...row, ...patch } : row))
    );
  };

  const applyBulkHours = () => {
    setHours((previous) =>
      previous.map((row) =>
        row.isClosed ? row : { ...row, openTime: bulkHours.openTime, closeTime: bulkHours.closeTime }
      )
    );
    notify('Opening and closing times applied. Save to store them.', 'success');
  };

  /* ------------------------------------------------------------- closures */

  const addClosure = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!locationId) return;
    if (!closureForm.startsAt || !closureForm.endsAt) {
      notify('Select both closure start and end date/time.', 'error');
      return;
    }
    const startDt = new Date(closureForm.startsAt);
    const endDt = new Date(closureForm.endsAt);
    if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime()) || endDt <= startDt) {
      notify('Closure end time must be after start time.', 'error');
      return;
    }
    setBusy('closure');
    try {
      await parkingData.createClosure(
        Number(locationId),
        {
          startsAt: startDt.toISOString(),
          endsAt: endDt.toISOString(),
          reason: closureForm.reason,
          zoneId: closureForm.zoneId ? Number(closureForm.zoneId) : null,
        },
        zones
      );
      notify('Closure scheduled. Overlapping bookings are blocked.', 'success');
      setClosureForm({ startsAt: '', endsAt: '', reason: 'Maintenance', zoneId: '' });
      await loadLocationConfig(locationId);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to schedule closure.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const removeClosure = async (id: number) => {
    setBusy(`closure-${id}`);
    try {
      await parkingData.deleteClosure(id);
      notify('Closure removed. The area is open again.', 'success');
      await loadLocationConfig(locationId);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to remove closure.', 'error');
    } finally {
      setBusy(null);
    }
  };

  /* ---------------------------------------------------------------- zones */

  const addZone = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!locationId) return;
    setBusy('zone');
    try {
      await parkingData.createZone(Number(locationId), {
        name: zoneForm.name,
        floor: zoneForm.floor,
        description: zoneForm.description,
        capacity: Number(zoneForm.capacity) || 0,
        status: zoneForm.status,
        hourlyRateCents: zoneForm.rate === '' ? null : toCents(zoneForm.rate),
      });
      notify('Zone / floor created.', 'success');
      setZoneForm({ ...EMPTY_ZONE });
      await loadLocationConfig(locationId);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to create zone.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const saveZoneEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (zoneEditId === null) return;
    setBusy(`zone-${zoneEditId}`);
    try {
      await parkingData.updateZone(zoneEditId, {
        name: zoneDraft.name,
        floor: zoneDraft.floor,
        description: zoneDraft.description,
        capacity: Number(zoneDraft.capacity) || 0,
        status: zoneDraft.status,
        hourlyRateCents: zoneDraft.rate === '' ? 0 : toCents(zoneDraft.rate),
      });
      notify('Zone updated.', 'success');
      setZoneEditId(null);
      await loadLocationConfig(locationId);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to update zone.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const removeZone = async (zone: ZoneRow) => {
    setBusy(`del-zone-${zone.id}`);
    try {
      await parkingData.deleteZone(zone.id);
      notify('Zone deleted.', 'success');
      await loadLocationConfig(locationId);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to delete zone.', 'error');
    } finally {
      setBusy(null);
    }
  };

  /* ---------------------------------------------------------------- slots */

  const addManualSlot = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!locationId || !manualSlot.zoneId) return;
    setBusy('slot-manual');
    try {
      await parkingData.createSlot(Number(locationId), Number(manualSlot.zoneId), {
        slotCode: manualSlot.slotCode,
        categoryId: manualSlot.categoryId ? Number(manualSlot.categoryId) : null,
        operationalStatus: manualSlot.status,
      });
      notify(`Slot ${manualSlot.slotCode.toUpperCase()} added.`, 'success');
      setManualSlot({ ...manualSlot, slotCode: '' });
      await loadLocationConfig(locationId);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to add slot.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const generateSlots = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!locationId || !bulkSlot.zoneId) return;
    setBusy('slot-bulk');
    try {
      const res = await parkingData.bulkCreateSlots(Number(locationId), Number(bulkSlot.zoneId), {
        prefix: bulkSlot.prefix,
        start: Number(bulkSlot.start),
        end: Number(bulkSlot.end),
        categoryId: bulkSlot.categoryId ? Number(bulkSlot.categoryId) : null,
        operationalStatus: bulkSlot.status,
      });
      notify(
        `${res.created} slot(s) created${res.skipped > 0 ? `, ${res.skipped} skipped (code already used)` : ''}.`,
        'success'
      );
      await loadLocationConfig(locationId);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to generate slots.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const setSlotStatus = async (slot: SlotRow, status: string) => {
    setBusy(`slot-${slot.id}`);
    try {
      await parkingData.updateSlot(slot.id, { operationalStatus: status });
      await loadLocationConfig(locationId);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to update slot.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const deleteSlot = async (slot: SlotRow) => {
    setBusy(`slot-${slot.id}`);
    try {
      await parkingData.deleteSlot(slot.id);
      notify(`Slot ${slot.slotCode} deleted.`, 'success');
      await loadLocationConfig(locationId);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to delete slot.', 'error');
    } finally {
      setBusy(null);
    }
  };

  const assignSlotCategory = async (slot: SlotRow, categoryId: string) => {
    setBusy(`slot-${slot.id}`);
    try {
      await parkingData.updateSlot(slot.id, {
        categoryId: categoryId ? Number(categoryId) : null,
      });
      notify(`Slot ${slot.slotCode} category updated.`, 'success');
      await loadLocationConfig(locationId);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to update slot.', 'error');
    } finally {
      setBusy(null);
    }
  };

  /* -------------------------------------------------------------- pricing */

  const savePricing = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!locationId) return;
    setBusy('pricing');
    try {
      await parkingData.saveSettings(Number(locationId), {
        currency: pricing.currency,
        graceMinutes: Number(pricing.graceMinutes) || 0,
        overstayPenaltyCents: toCents(pricing.overstayRate),
        advanceWindowHours: Number(pricing.advanceWindow) || 1,
        advanceWindowUnit: pricing.advanceUnit as 'hours' | 'days',
        minBookingMinutes: Number(pricing.minDuration) || 0,
        allowWalkin: pricing.allowWalkin,
      });
      await loadFacilities();
      notify('Booking and pricing rules saved.', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to save rules.', 'error');
    } finally {
      setBusy(null);
    }
  };

  /* ------------------------------------------------------------------ view */

  const options: LocationOption[] = facilities.length
    ? facilities.map((facility) => ({ id: facility.id, name: facility.name, code: facility.code }))
    : locations;

  const gridZone = zones.find((zone) => String(zone.id) === gridZoneId) ?? null;
  const gridSlots = slots.filter((slot) => slot.zoneId === gridZone?.id);
  const totalSlots = slots.length;
  const availableSlots = slots.filter((slot) => slot.operationalStatus === 'available').length;

  return (
    <StaggerView className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[11px] text-[#94a3b8]">
          Set up the selected facility: details, hours, closures, zones, slots, categories and
          booking rules. Press Save Configuration to publish the rate, slots and hours to the
          customer map.
        </p>
        <ActionButton
          size="sm"
          variant="secondary"
          onClick={() => {
            void loadCategories();
            void loadFacilities();
            void loadLocationConfig(locationId);
          }}
        >
          <RefreshCw className="w-3.5 h-3.5" /> Refresh
        </ActionButton>
      </div>

      {/* 1. FACILITY SELECTOR + MANUAL FACILITY FORM ------------------------- */}
      <PanelCard
        title="Facility"
        subtitle="Select a facility or add a new parking location by hand."
        icon={Building2}
        action={
          <ActionButton
            size="sm"
            onClick={() => (facilityDrawer === 'add' ? setFacilityDrawer(null) : openAddFacility())}
          >
            <Plus className="w-3.5 h-3.5" /> Add new facility
          </ActionButton>
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <GlassSelect
            className="w-full max-w-md text-xs"
            value={locationId}
            onChange={(event) => {
              setLocationId(event.target.value);
              setFacilityDrawer(null);
              setZoneEditId(null);
            }}
            aria-label="Select a parking facility"
          >
            <option value="">Select a parking facility…</option>
            {options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name} ({option.code})
              </option>
            ))}
          </GlassSelect>
          {selected && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#94a3b8]">
              <StatusPill tone={selected.status === 'active' ? 'emerald' : 'rose'}>
                {selected.status}
              </StatusPill>
              <span className="font-mono text-[#e07a5f]">{selected.code}</span>
              <span className="flex items-center gap-1">
                <MapPin className="w-3 h-3" /> {selected.city || '—'}
              </span>
              <span className="tabular-nums">
                {rupees(selected.hourlyRateCents)}/hr · {totalSlots} slots ·{' '}
                {availableSlots} available
              </span>
            </div>
          )}
        </div>

        {options.length === 0 && !facilityDrawer && (
          <p className="mt-3 text-[11px] text-[#94a3b8]">
            No parking facility found. Use “Add new facility” to create the first one.
          </p>
        )}

        {(facilityDrawer === 'add' || selected) && (
          <form
            onSubmit={(event) =>
              facilityDrawer === 'add' ? void saveFacility(event) : void saveConfiguration(event)
            }
            className="mt-4 space-y-3 rounded-xl border border-[#262932] bg-[#151820] p-4"
          >
            <h3 className="text-xs font-semibold text-[#cbd5e1]">
              {facilityDrawer === 'add'
                ? 'New parking facility'
                : `Facility details · ${selected?.name ?? ''}`}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <label>
                <span className={labelClass}>Facility name</span>
                <input
                  className={inputClass}
                  value={facilityForm.name}
                  onChange={(e) => setFacilityForm({ ...facilityForm, name: e.target.value })}
                  placeholder="Slotix Mall Parking"
                  required
                />
              </label>
              <label>
                <span className={labelClass}>Full address</span>
                <input
                  className={inputClass}
                  value={facilityForm.address}
                  onChange={(e) => setFacilityForm({ ...facilityForm, address: e.target.value })}
                  placeholder="MG Road, Near Metro Station"
                  required
                />
              </label>
              <label>
                <span className={labelClass}>City / area</span>
                <input
                  className={inputClass}
                  value={facilityForm.city}
                  onChange={(e) => setFacilityForm({ ...facilityForm, city: e.target.value })}
                  placeholder="Bengaluru"
                />
              </label>
              <label>
                <span className={labelClass}>Latitude (optional)</span>
                <input
                  className={inputClass}
                  value={facilityForm.latitude}
                  onChange={(e) => setFacilityForm({ ...facilityForm, latitude: e.target.value })}
                  placeholder="12.9716"
                  inputMode="decimal"
                />
              </label>
              <label>
                <span className={labelClass}>Longitude (optional)</span>
                <input
                  className={inputClass}
                  value={facilityForm.longitude}
                  onChange={(e) => setFacilityForm({ ...facilityForm, longitude: e.target.value })}
                  placeholder="77.5946"
                  inputMode="decimal"
                />
              </label>
              <label>
                <span className={labelClass}>Total capacity</span>
                <input
                  className={inputClass}
                  type="number"
                  min="0"
                  value={facilityForm.totalCapacity}
                  onChange={(e) =>
                    setFacilityForm({ ...facilityForm, totalCapacity: e.target.value })
                  }
                />
              </label>
              <label>
                <span className={labelClass}>Default base rate (₹/hr)</span>
                <input
                  className={inputClass}
                  type="number"
                  min="0"
                  step="1"
                  value={facilityForm.rate}
                  onChange={(e) => setFacilityForm({ ...facilityForm, rate: e.target.value })}
                />
              </label>
              <label>
                <span className={labelClass}>Contact phone</span>
                <input
                  className={inputClass}
                  value={facilityForm.contactPhone}
                  onChange={(e) =>
                    setFacilityForm({ ...facilityForm, contactPhone: e.target.value })
                  }
                  placeholder="+91 98765 43210"
                />
              </label>
              <div>
                <span className={labelClass}>Status</span>
                <GlassSelect
                  aria-label="Facility status"
                  className="w-full text-xs"
                  value={facilityForm.status}
                  onChange={(e) => setFacilityForm({ ...facilityForm, status: e.target.value })}
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </GlassSelect>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {facilityDrawer === 'add' ? (
                <>
                  <ActionButton type="submit" size="sm" disabled={busy === 'facility'}>
                    {busy === 'facility' ? 'Creating…' : 'Create facility'}
                  </ActionButton>
                  <ActionButton
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => setFacilityDrawer(null)}
                  >
                    Cancel
                  </ActionButton>
                </>
              ) : (
                <ActionButton type="submit" size="sm" disabled={busy === 'save-all'}>
                  <Save className="w-3.5 h-3.5" />
                  {busy === 'save-all' ? 'Saving…' : 'Save Configuration'}
                </ActionButton>
              )}
            </div>
          </form>
        )}

        {!selected && !facilityDrawer && (
          <EmptyState
            className="mt-4"
            icon={Building2}
            title="No facility selected"
            message="Pick a facility above, or add a new one, to unlock hours, zones, slots and pricing."
          />
        )}
      </PanelCard>

      {selected && (
        <>
          {/* 2. OPERATING HOURS + TEMPORARY CLOSURES ------------------------ */}
          <PanelCard
            title="Operating hours & temporary closures"
            subtitle="Set weekly hours, 24/7 opening and maintenance windows."
            icon={Clock}
          >
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-[11px] text-[#cbd5e1]">
                <input
                  type="checkbox"
                  checked={isOpen247}
                  disabled={busy === 'hours'}
                  onChange={(event) => {
                    const next = event.target.checked;
                    setIsOpen247(next);
                    void persistHours(hours, next ? 'Facility marked 24/7 open.' : 'Weekly hours enabled.', next);
                  }}
                />
                24/7 Open
              </label>

              <div className="grid gap-2 rounded-lg border border-[#262932] bg-[#13151b] p-2.5 sm:grid-cols-[1fr_1fr_auto]">
                <div>
                  <span className={labelClass}>Opening time</span>
                  <GlassTimePicker
                    compact
                    className="w-full text-xs"
                    value={bulkHours.openTime}
                    disabled={isOpen247}
                    aria-label="Bulk opening time"
                    onChange={(next) => setBulkHours({ ...bulkHours, openTime: next })}
                  />
                </div>
                <div>
                  <span className={labelClass}>Closing time</span>
                  <GlassTimePicker
                    compact
                    className="w-full text-xs"
                    value={bulkHours.closeTime}
                    disabled={isOpen247}
                    aria-label="Bulk closing time"
                    onChange={(next) => setBulkHours({ ...bulkHours, closeTime: next })}
                  />
                </div>
                <div className="flex items-end">
                  <ActionButton
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={isOpen247}
                    onClick={applyBulkHours}
                  >
                    Apply to open days
                  </ActionButton>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {DAY_ORDER.map((dayOfWeek) => {
                  const row =
                    hours.find((entry) => entry.dayOfWeek === dayOfWeek) ?? {
                      id: 0,
                      dayOfWeek,
                      openTime: '00:00',
                      closeTime: '23:59',
                      isClosed: false,
                    };
                  return (
                    <div
                      key={dayOfWeek}
                      className="rounded-lg border border-[#262932] bg-[#13151b] p-2.5 space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <label className="flex items-center gap-1.5 text-[11px] font-medium text-[#cbd5e1]">
                          <input
                            type="checkbox"
                            checked={!row.isClosed}
                            onChange={(e) => updateHourRow(dayOfWeek, { isClosed: !e.target.checked })}
                          />
                          {DAY_NAMES[dayOfWeek]}
                        </label>
                        <span className="text-[10px] text-[#64748b]">
                          {row.isClosed ? 'closed' : 'open'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <GlassTimePicker
                          compact
                          className="flex-1 text-xs"
                          value={row.openTime}
                          disabled={row.isClosed || isOpen247}
                          onChange={(next) => updateHourRow(dayOfWeek, { openTime: next })}
                          aria-label={`${DAY_NAMES[dayOfWeek]} opening time`}
                        />
                        <GlassTimePicker
                          compact
                          className="flex-1 text-xs"
                          value={row.closeTime}
                          disabled={row.isClosed || isOpen247}
                          onChange={(next) => updateHourRow(dayOfWeek, { closeTime: next })}
                          aria-label={`${DAY_NAMES[dayOfWeek]} closing time`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <ActionButton
                size="sm"
                onClick={() => void persistHours(hours, 'Operating hours saved.')}
                disabled={busy === 'hours'}
              >
                {busy === 'hours' ? 'Saving…' : 'Save operating hours'}
              </ActionButton>
            </div>

            <div className="mt-5 border-t border-[#262932] pt-4">
              <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#cbd5e1]">
                <CalendarOff className="w-3.5 h-3.5 text-amber-400" /> Temporary closures
              </h3>
              <form onSubmit={addClosure} className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
                <div>
                  <span className={labelClass}>Reason</span>
                  <GlassSelect
                    aria-label="Closure reason"
                    className="w-full text-xs"
                    value={
                      CLAIM_REASONS.slice(0, -1).includes(closureForm.reason)
                        ? closureForm.reason
                        : 'Other'
                    }
                    onChange={(e) =>
                      setClosureForm({
                        ...closureForm,
                        reason: e.target.value === 'Other' ? '' : e.target.value,
                      })
                    }
                  >
                    {CLAIM_REASONS.map((reason) => (
                      <option key={reason} value={reason}>
                        {reason}
                      </option>
                    ))}
                  </GlassSelect>
                  {!CLAIM_REASONS.slice(0, -1).includes(closureForm.reason) && (
                    <input
                      className={`${inputClass} mt-1.5`}
                      value={closureForm.reason}
                      onChange={(e) => setClosureForm({ ...closureForm, reason: e.target.value })}
                      placeholder="Custom closure reason..."
                    />
                  )}
                </div>
                <div>
                  <span className={labelClass}>Start</span>
                  <GlassDatePicker
                    includeTime
                    compact
                    defaultTime="09:00"
                    aria-label="Closure start date and time"
                    placeholder="Start date & time"
                    className="w-full text-xs"
                    value={closureForm.startsAt}
                    rangeFrom={closureForm.startsAt}
                    rangeTo={closureForm.endsAt}
                    onChange={(next) => setClosureForm({ ...closureForm, startsAt: next })}
                  />
                </div>
                <div>
                  <span className={labelClass}>End</span>
                  <GlassDatePicker
                    includeTime
                    compact
                    defaultTime="18:00"
                    aria-label="Closure end date and time"
                    placeholder="End date & time"
                    className="w-full text-xs"
                    value={closureForm.endsAt}
                    rangeFrom={closureForm.startsAt}
                    rangeTo={closureForm.endsAt}
                    onChange={(next) => setClosureForm({ ...closureForm, endsAt: next })}
                  />
                </div>
                <div>
                  <span className={labelClass}>Applies to</span>
                  <GlassSelect
                    aria-label="Closure applies to"
                    className="w-full text-xs"
                    value={closureForm.zoneId}
                    onChange={(e) => setClosureForm({ ...closureForm, zoneId: e.target.value })}
                  >
                    <option value="">Whole facility</option>
                    {zones.map((zone) => (
                      <option key={zone.id} value={zone.id}>
                        {zone.name} ({zone.floor})
                      </option>
                    ))}
                  </GlassSelect>
                </div>
                <div className="flex items-end">
                  <ActionButton type="submit" size="sm" disabled={busy === 'closure'}>
                    <Plus className="w-3.5 h-3.5" /> Schedule closure
                  </ActionButton>
                </div>
              </form>

              <div className="mt-3 overflow-x-auto">
                {closures.length === 0 ? (
                  <p className="text-[11px] text-[#94a3b8]">No temporary closures scheduled.</p>
                ) : (
                  <table className="w-full text-left text-[11px]">
                    <thead className="text-[10px] uppercase tracking-wide text-[#64748b]">
                      <tr className="border-b border-[#262932]">
                        <th className="py-2 pr-3">Reason</th>
                        <th className="py-2 pr-3">Window</th>
                        <th className="py-2 pr-3">Scope</th>
                        <th className="py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {closures.map((closure) => (
                        <tr key={closure.id} className="border-b border-[#262932]/60">
                          <td className="py-2 pr-3 text-[#cbd5e1]">{closure.reason || '—'}</td>
                          <td className="py-2 pr-3 text-[#94a3b8] tabular-nums">
                            {formatDateTime(closure.startsAt)} → {formatDateTime(closure.endsAt)}
                          </td>
                          <td className="py-2 pr-3 text-[#94a3b8]">
                            {closure.zoneName ?? 'Whole facility'}
                          </td>
                          <td className="py-2 text-right">
                            <HoldToDelete
                              onConfirm={() => void removeClosure(closure.id)}
                              busy={busy === `closure-${closure.id}`}
                              idleLabel="Hold to reopen"
                              holdLabel="Keep holding…"
                              busyLabel="Reopening…"
                              doneLabel="Reopened"
                              className="inline-flex items-center rounded border border-rose-500/25 bg-rose-500/[0.08] px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/15 cursor-pointer disabled:opacity-50"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </PanelCard>

          {/* 3. ZONES & FLOORS --------------------------------------------- */}
          <PanelCard
            title="Zones & floors"
            subtitle="Add levels and bays, then set their capacity, rate and state."
            icon={Layers}
          >
            <form
              onSubmit={addZone}
              className="grid gap-2 rounded-lg border border-[#262932] bg-[#13151b] p-2.5 sm:grid-cols-2 xl:grid-cols-6"
            >
              <label>
                <span className={labelClass}>Zone name</span>
                <input
                  className={inputClass}
                  value={zoneForm.name}
                  onChange={(e) => setZoneForm({ ...zoneForm, name: e.target.value })}
                  placeholder="Zone A - Covered"
                  required
                />
              </label>
              <label>
                <span className={labelClass}>Floor / level</span>
                <input
                  className={inputClass}
                  value={zoneForm.floor}
                  onChange={(e) => setZoneForm({ ...zoneForm, floor: e.target.value })}
                  placeholder="Level B1"
                  required
                />
              </label>
              <label>
                <span className={labelClass}>Zone capacity</span>
                <input
                  className={inputClass}
                  type="number"
                  min="0"
                  value={zoneForm.capacity}
                  onChange={(e) => setZoneForm({ ...zoneForm, capacity: e.target.value })}
                />
              </label>
              <label>
                <span className={labelClass}>Rate override (₹/hr)</span>
                <input
                  className={inputClass}
                  type="number"
                  min="0"
                  step="1"
                  value={zoneForm.rate}
                  placeholder="optional"
                  onChange={(e) => setZoneForm({ ...zoneForm, rate: e.target.value })}
                />
              </label>
              <div>
                <span className={labelClass}>Status</span>
                <GlassSelect
                  aria-label="New zone status"
                  className="w-full text-xs"
                  value={zoneForm.status}
                  onChange={(e) => setZoneForm({ ...zoneForm, status: e.target.value })}
                >
                  <option value="open">Open</option>
                  <option value="closed">Closed</option>
                </GlassSelect>
              </div>
              <div className="flex items-end">
                <ActionButton type="submit" size="sm" disabled={busy === 'zone'}>
                  <Plus className="w-3.5 h-3.5" /> Add zone
                </ActionButton>
              </div>
              <label className="sm:col-span-2 xl:col-span-6">
                <span className={labelClass}>Description / rules</span>
                <input
                  className={inputClass}
                  value={zoneForm.description}
                  onChange={(e) => setZoneForm({ ...zoneForm, description: e.target.value })}
                  placeholder="Covered bays, height limit 2.1 m"
                />
              </label>
            </form>

            <div className="mt-3 space-y-2">
              {zones.length === 0 ? (
                <p className="text-[11px] text-[#94a3b8]">
                  No zones yet. Add a zone, then generate its slots below.
                </p>
              ) : (
                zones.map((zone) => (
                  <div
                    key={zone.id}
                    className="rounded-lg border border-[#262932] bg-[#13151b] p-3 text-[11px] space-y-2"
                  >
                    {zoneEditId === zone.id ? (
                      <form onSubmit={saveZoneEdit} className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                        <label>
                          <span className={labelClass}>Zone name</span>
                          <input
                            className={inputClass}
                            value={zoneDraft.name}
                            onChange={(e) => setZoneDraft({ ...zoneDraft, name: e.target.value })}
                            required
                          />
                        </label>
                        <label>
                          <span className={labelClass}>Floor / level</span>
                          <input
                            className={inputClass}
                            value={zoneDraft.floor}
                            onChange={(e) => setZoneDraft({ ...zoneDraft, floor: e.target.value })}
                            required
                          />
                        </label>
                        <label>
                          <span className={labelClass}>Capacity</span>
                          <input
                            className={inputClass}
                            type="number"
                            min="0"
                            value={zoneDraft.capacity}
                            onChange={(e) =>
                              setZoneDraft({ ...zoneDraft, capacity: e.target.value })
                            }
                          />
                        </label>
                        <label>
                          <span className={labelClass}>Rate override (₹/hr)</span>
                          <input
                            className={inputClass}
                            type="number"
                            min="0"
                            value={zoneDraft.rate}
                            onChange={(e) => setZoneDraft({ ...zoneDraft, rate: e.target.value })}
                          />
                        </label>
                        <div>
                          <span className={labelClass}>Status</span>
                          <GlassSelect
                            aria-label="Edit zone status"
                            className="w-full text-xs"
                            value={zoneDraft.status}
                            onChange={(e) => setZoneDraft({ ...zoneDraft, status: e.target.value })}
                          >
                            <option value="open">Open</option>
                            <option value="closed">Closed</option>
                          </GlassSelect>
                        </div>
                        <label>
                          <span className={labelClass}>Description</span>
                          <input
                            className={inputClass}
                            value={zoneDraft.description}
                            onChange={(e) =>
                              setZoneDraft({ ...zoneDraft, description: e.target.value })
                            }
                          />
                        </label>
                        <div className="flex items-center gap-2 sm:col-span-2 xl:col-span-3">
                          <ActionButton
                            type="submit"
                            size="sm"
                            disabled={busy === `zone-${zone.id}`}
                          >
                            Save zone
                          </ActionButton>
                          <ActionButton
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => setZoneEditId(null)}
                          >
                            Cancel
                          </ActionButton>
                        </div>
                      </form>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-[#cbd5e1]">{zone.name}</span>
                        <span className="text-[#94a3b8]">
                          {zone.floor} · capacity {zone.capacity || '—'} · {zone.totalSlots} slots ·{' '}
                          {zone.availableSlots} available · {zone.occupiedSlots} occupied
                          {zone.hourlyRateCents > 0
                            ? ` · override ${rupees(zone.hourlyRateCents)}/hr`
                            : ''}
                        </span>
                        <StatusPill tone={zone.status === 'closed' ? 'rose' : 'emerald'}>
                          {zone.status === 'closed' ? 'Closed' : 'Open'}
                        </StatusPill>
                        <div className="ml-auto flex items-center gap-3">
                          <button
                            type="button"
                            className="text-[#e07a5f] hover:text-[#f28c6b] cursor-pointer"
                            onClick={() => {
                              setZoneEditId(zone.id);
                              setZoneDraft({
                                name: zone.name,
                                floor: zone.floor,
                                capacity: String(zone.capacity ?? 0),
                                rate: zone.hourlyRateCents > 0 ? toRupees(zone.hourlyRateCents) : '',
                                status: zone.status === 'closed' ? 'closed' : 'open',
                                description: zone.description || '',
                              });
                            }}
                          >
                            Edit
                          </button>
                          <HoldToDelete
                            onConfirm={() => void removeZone(zone)}
                            busy={busy === `del-zone-${zone.id}`}
                            idleLabel="Hold to delete"
                            className="inline-flex items-center rounded border border-rose-500/25 bg-rose-500/[0.08] px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/15 cursor-pointer disabled:opacity-50"
                          />
                        </div>
                      </div>
                    )}
                    {zone.description && zoneEditId !== zone.id && (
                      <p className="text-[#94a3b8]">{zone.description}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </PanelCard>

          {/* 4. CATEGORIES + SLOT BUILDER --------------------------------- */}
          <PanelCard
            title="Slot categories"
            subtitle="Define slot types, their rate, count and rules."
            icon={Tag}
          >
            <form onSubmit={createCategory} className="grid gap-2 xl:grid-cols-6">
              <label>
                <span className={labelClass}>Code</span>
                <input
                  className={inputClass}
                  value={categoryForm.code}
                  onChange={(e) => setCategoryForm({ ...categoryForm, code: e.target.value })}
                  placeholder="TWO-W"
                  required
                />
              </label>
              <label>
                <span className={labelClass}>Category name</span>
                <input
                  className={inputClass}
                  value={categoryForm.name}
                  onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })}
                  placeholder="Two wheeler covered"
                  required
                />
              </label>
              <div>
                <span className={labelClass}>Vehicle type</span>
                <GlassSelect
                  aria-label="New category vehicle type"
                  className="w-full text-xs"
                  value={categoryForm.vehicleType}
                  onChange={(e) => setCategoryForm({ ...categoryForm, vehicleType: e.target.value })}
                >
                  <option value="car">Four wheeler (car)</option>
                  <option value="suv">Four wheeler (SUV)</option>
                  <option value="motorcycle">Two wheeler</option>
                  <option value="any">Any vehicle</option>
                </GlassSelect>
              </div>
              <label>
                <span className={labelClass}>Hourly rate (₹)</span>
                <input
                  className={inputClass}
                  type="number"
                  min="0"
                  step="1"
                  value={categoryForm.rate}
                  onChange={(e) => setCategoryForm({ ...categoryForm, rate: e.target.value })}
                  required
                />
              </label>
              <label>
                <span className={labelClass}>Allocated count</span>
                <input
                  className={inputClass}
                  type="number"
                  min="0"
                  value={categoryForm.capacity}
                  onChange={(e) => setCategoryForm({ ...categoryForm, capacity: e.target.value })}
                />
              </label>
              <div className="flex items-end">
                <ActionButton type="submit" size="sm" disabled={busy === 'category'}>
                  <Plus className="w-3.5 h-3.5" /> Add category
                </ActionButton>
              </div>
              <label className="xl:col-span-6">
                <span className={labelClass}>Rules / description</span>
                <input
                  className={inputClass}
                  value={categoryForm.description}
                  onChange={(e) =>
                    setCategoryForm({ ...categoryForm, description: e.target.value })
                  }
                  placeholder="Accessible bays, reserved for permit holders"
                />
              </label>
            </form>

            <div className="mt-3 space-y-2">
              {categories.length === 0 ? (
                <p className="text-[11px] text-[#94a3b8]">
                  No categories yet. Create Two Wheeler, Four Wheeler, SUV or Accessible parking
                  categories.
                </p>
              ) : (
                categories.map((category) => (
                  <div
                    key={category.id}
                    className="rounded-lg border border-[#262932] bg-[#13151b] p-3 text-[11px]"
                  >
                    {categoryEditId === category.id ? (
                      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
                        <input
                          className={inputClass}
                          value={categoryDraft.code}
                          onChange={(e) => setCategoryDraft({ ...categoryDraft, code: e.target.value })}
                          aria-label="Code"
                        />
                        <input
                          className={inputClass}
                          value={categoryDraft.name}
                          onChange={(e) => setCategoryDraft({ ...categoryDraft, name: e.target.value })}
                          aria-label="Category name"
                        />
                        <GlassSelect
                          className="w-full text-xs"
                          value={categoryDraft.vehicleType}
                          onChange={(e) =>
                            setCategoryDraft({ ...categoryDraft, vehicleType: e.target.value })
                          }
                          aria-label="Vehicle type"
                        >
                          <option value="car">Four wheeler (car)</option>
                          <option value="suv">Four wheeler (SUV)</option>
                          <option value="motorcycle">Two wheeler</option>
                          <option value="any">Any vehicle</option>
                        </GlassSelect>
                        <input
                          className={inputClass}
                          type="number"
                          min="0"
                          value={categoryDraft.rate}
                          onChange={(e) => setCategoryDraft({ ...categoryDraft, rate: e.target.value })}
                          aria-label="Hourly rate"
                        />
                        <input
                          className={inputClass}
                          type="number"
                          min="0"
                          value={categoryDraft.capacity}
                          onChange={(e) =>
                            setCategoryDraft({ ...categoryDraft, capacity: e.target.value })
                          }
                          aria-label="Allocated count"
                        />
                        <div className="flex items-center gap-2">
                          <ActionButton
                            type="button"
                            size="sm"
                            disabled={busy === `cat-${category.id}`}
                            onClick={() =>
                              void patchCategory(
                                category.id,
                                {
                                  code: categoryDraft.code,
                                  name: categoryDraft.name,
                                  vehicleType: categoryDraft.vehicleType,
                                  hourlyRateCents: toCents(categoryDraft.rate),
                                  capacity: Number(categoryDraft.capacity) || 0,
                                  description: categoryDraft.description,
                                },
                                `Category ${categoryDraft.name} updated.`
                              )
                            }
                          >
                            Save
                          </ActionButton>
                          <ActionButton
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => setCategoryEditId(null)}
                          >
                            Cancel
                          </ActionButton>
                        </div>
                        <input
                          className={`${inputClass} sm:col-span-2 xl:col-span-6`}
                          value={categoryDraft.description}
                          onChange={(e) =>
                            setCategoryDraft({ ...categoryDraft, description: e.target.value })
                          }
                          placeholder="Rules / description"
                          aria-label="Rules"
                        />
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[#e07a5f]">{category.code}</span>
                        <span className="font-medium text-[#f8fafc]">{category.name}</span>
                        <span className="text-[#94a3b8]">
                          {category.vehicleType} · {rupees(category.hourlyRateCents)}/hr · count{' '}
                          {category.capacity || 'unlimited'} · {category.linkedSlots} slot(s)
                        </span>
                        <StatusPill tone={category.isActive ? 'emerald' : 'neutral'}>
                          {category.isActive ? 'active' : 'inactive'}
                        </StatusPill>
                        <div className="ml-auto flex items-center gap-3">
                          <button
                            type="button"
                            className="text-[#e07a5f] hover:text-[#f28c6b] cursor-pointer"
                            onClick={() => {
                              setCategoryEditId(category.id);
                              setCategoryDraft({
                                code: category.code,
                                name: category.name,
                                vehicleType: category.vehicleType,
                                rate: toRupees(category.hourlyRateCents),
                                capacity: String(category.capacity ?? 0),
                                description: category.description || '',
                              });
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="text-amber-300 hover:text-amber-200 cursor-pointer"
                            disabled={busy === `cat-${category.id}`}
                            onClick={() =>
                              void patchCategory(
                                category.id,
                                { isActive: !category.isActive },
                                category.isActive ? 'Category deactivated.' : 'Category activated.'
                              )
                            }
                          >
                            {category.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                          <HoldToDelete
                            onConfirm={() => void deleteCategory(category)}
                            busy={busy === `cat-${category.id}`}
                            idleLabel="Hold to delete"
                            className="inline-flex items-center rounded border border-rose-500/25 bg-rose-500/[0.08] px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/15 cursor-pointer disabled:opacity-50"
                          />
                        </div>
                      </div>
                    )}
                    {category.description && categoryEditId !== category.id && (
                      <p className="mt-1 text-[#94a3b8]">{category.description}</p>
                    )}
                  </div>
                ))
              )}
            </div>
          </PanelCard>

          <PanelCard
            title="Slot builder"
            subtitle="Add one slot by hand, bulk generate a range, then manage every slot on the grid."
            icon={Car}
          >
            {zones.length === 0 ? (
              <p className="text-[11px] text-[#94a3b8]">
                Create a zone first. Slots belong to a zone.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="grid gap-4 xl:grid-cols-2">
                  <form
                    onSubmit={addManualSlot}
                    className="rounded-lg border border-[#262932] bg-[#13151b] p-3 space-y-2"
                  >
                    <h3 className="text-xs font-semibold text-[#cbd5e1]">Add single slot</h3>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label>
                        <span className={labelClass}>Slot code</span>
                        <input
                          className={inputClass}
                          value={manualSlot.slotCode}
                          onChange={(e) =>
                            setManualSlot({ ...manualSlot, slotCode: e.target.value })
                          }
                          placeholder="A-01"
                          required
                        />
                      </label>
                      <div>
                        <span className={labelClass}>Zone</span>
                        <GlassSelect
                          aria-label="Manual slot zone"
                          className="w-full text-xs"
                          value={manualSlot.zoneId}
                          onChange={(e) => setManualSlot({ ...manualSlot, zoneId: e.target.value })}
                        >
                          {zones.map((zone) => (
                            <option key={zone.id} value={zone.id}>
                              {zone.name}
                            </option>
                          ))}
                        </GlassSelect>
                      </div>
                      <div>
                        <span className={labelClass}>Category</span>
                        <GlassSelect
                          aria-label="Manual slot category"
                          className="w-full text-xs"
                          value={manualSlot.categoryId}
                          onChange={(e) =>
                            setManualSlot({ ...manualSlot, categoryId: e.target.value })
                          }
                        >
                          <option value="">No category</option>
                          {categories.map((category) => (
                            <option key={category.id} value={category.id}>
                              {category.name}
                            </option>
                          ))}
                        </GlassSelect>
                      </div>
                      <div>
                        <span className={labelClass}>Initial status</span>
                        <GlassSelect
                          aria-label="Manual slot initial status"
                          className="w-full text-xs"
                          value={manualSlot.status}
                          onChange={(e) => setManualSlot({ ...manualSlot, status: e.target.value })}
                        >
                          <option value="available">Available</option>
                          <option value="reserved">Reserved</option>
                          <option value="maintenance">Maintenance</option>
                        </GlassSelect>
                      </div>
                    </div>
                    <ActionButton type="submit" size="sm" disabled={busy === 'slot-manual'}>
                      <Plus className="w-3.5 h-3.5" /> Add slot
                    </ActionButton>
                  </form>

                  <form
                    onSubmit={generateSlots}
                    className="rounded-lg border border-[#262932] bg-[#13151b] p-3 space-y-2"
                  >
                    <h3 className="text-xs font-semibold text-[#cbd5e1]">Bulk generate slots</h3>
                    <div className="grid gap-2 sm:grid-cols-3">
                      <div>
                        <span className={labelClass}>Zone</span>
                        <GlassSelect
                          aria-label="Bulk slot zone"
                          className="w-full text-xs"
                          value={bulkSlot.zoneId}
                          onChange={(e) => setBulkSlot({ ...bulkSlot, zoneId: e.target.value })}
                        >
                          {zones.map((zone) => (
                            <option key={zone.id} value={zone.id}>
                              {zone.name}
                            </option>
                          ))}
                        </GlassSelect>
                      </div>
                      <label>
                        <span className={labelClass}>Prefix</span>
                        <input
                          className={inputClass}
                          value={bulkSlot.prefix}
                          onChange={(e) => setBulkSlot({ ...bulkSlot, prefix: e.target.value })}
                          placeholder="A-"
                        />
                      </label>
                      <div>
                        <span className={labelClass}>Category</span>
                        <GlassSelect
                          aria-label="Bulk slot category"
                          className="w-full text-xs"
                          value={bulkSlot.categoryId}
                          onChange={(e) => setBulkSlot({ ...bulkSlot, categoryId: e.target.value })}
                        >
                          <option value="">No category</option>
                          {categories.map((category) => (
                            <option key={category.id} value={category.id}>
                              {category.name}
                            </option>
                          ))}
                        </GlassSelect>
                      </div>
                      <label>
                        <span className={labelClass}>Start number</span>
                        <input
                          className={inputClass}
                          type="number"
                          min="1"
                          value={bulkSlot.start}
                          onChange={(e) => setBulkSlot({ ...bulkSlot, start: e.target.value })}
                          required
                        />
                      </label>
                      <label>
                        <span className={labelClass}>End number</span>
                        <input
                          className={inputClass}
                          type="number"
                          min="1"
                          value={bulkSlot.end}
                          onChange={(e) => setBulkSlot({ ...bulkSlot, end: e.target.value })}
                          required
                        />
                      </label>
                      <div>
                        <span className={labelClass}>Status</span>
                        <GlassSelect
                          aria-label="Bulk slot initial status"
                          className="w-full text-xs"
                          value={bulkSlot.status}
                          onChange={(e) => setBulkSlot({ ...bulkSlot, status: e.target.value })}
                        >
                          <option value="available">Available</option>
                          <option value="reserved">Reserved</option>
                          <option value="maintenance">Maintenance</option>
                        </GlassSelect>
                      </div>
                    </div>
                    <p className="text-[10px] text-[#64748b]">
                      Creates {bulkSlot.prefix}
                      {String(bulkSlot.start || 0).padStart(2, '0')} to {bulkSlot.prefix}
                      {String(bulkSlot.end || 0).padStart(2, '0')} in one click.
                    </p>
                    <ActionButton type="submit" size="sm" disabled={busy === 'slot-bulk'}>
                      <Plus className="w-3.5 h-3.5" />
                      {busy === 'slot-bulk' ? 'Generating…' : 'Generate slots'}
                    </ActionButton>
                  </form>
                </div>

                <div className="rounded-lg border border-[#262932] bg-[#13151b] p-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-xs font-semibold text-[#cbd5e1]">Slot grid</h3>
                    <GlassSelect
                      className="w-full max-w-[220px] text-xs"
                      value={gridZoneId}
                      onChange={(e) => setGridZoneId(e.target.value)}
                      aria-label="Slot grid zone"
                    >
                      <option value="">Select zone…</option>
                      {zones.map((zone) => (
                        <option key={zone.id} value={zone.id}>
                          {zone.name} ({zone.totalSlots})
                        </option>
                      ))}
                    </GlassSelect>
                    <span className="text-[10px] text-[#64748b]">
                      Click a slot to toggle Available / Maintenance. Use × to delete.
                    </span>
                  </div>

                  {gridSlots.length === 0 ? (
                    <p className="text-[11px] text-[#94a3b8]">
                      {gridZone
                        ? 'This zone has no slots yet. Add one or bulk generate a range.'
                        : 'Select a zone to see its slots.'}
                    </p>
                  ) : (
                    <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 lg:grid-cols-8 xl:grid-cols-10">
                      {gridSlots.map((slot) => {
                        const tone =
                          slot.operationalStatus === 'available'
                            ? 'border-[#e07a5f]/40 bg-[#e07a5f]/10 text-[#f8fafc]'
                            : slot.operationalStatus === 'maintenance'
                              ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                              : slot.operationalStatus === 'occupied'
                                ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                                : 'border-[#2e323c] bg-[#1a1e28] text-[#cbd5e1]';
                        const locked =
                          slot.operationalStatus === 'occupied' ||
                          slot.operationalStatus === 'reserved';
                        return (
                          <div key={slot.id} className="relative">
                            <button
                              type="button"
                              disabled={busy === `slot-${slot.id}` || locked}
                              onClick={() =>
                                void setSlotStatus(
                                  slot,
                                  slot.operationalStatus === 'available' ? 'maintenance' : 'available'
                                )
                              }
                              className={`w-full rounded-md border px-1 py-2 font-mono text-[10px] cursor-pointer disabled:cursor-not-allowed ${tone}`}
                              title={`${slot.slotCode} · ${slot.vehicleType} · ${slot.operationalStatus}`}
                            >
                              {slot.slotCode}
                            </button>
                            <button
                              type="button"
                              aria-label={`Delete slot ${slot.slotCode}`}
                              disabled={busy === `slot-${slot.id}`}
                              onClick={() => void deleteSlot(slot)}
                              className="absolute -right-1 -top-1 hidden h-4 w-4 place-items-center rounded-full border border-[#2e323c] bg-[#090a0d] text-rose-300 hover:text-rose-200 cursor-pointer group-hover:grid sm:grid"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <details className="pt-1">
                    <summary className="cursor-pointer text-[11px] text-[#94a3b8]">
                      Slot list with category assignment
                    </summary>
                    <div className="mt-2 max-h-64 overflow-y-auto space-y-1 pr-1">
                      {gridSlots.map((slot) => (
                        <div
                          key={slot.id}
                          className="flex flex-wrap items-center gap-2 rounded-lg border border-[#262932] bg-[#151820] px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="w-20 font-mono text-[#e07a5f]">{slot.slotCode}</span>
                          <span className="w-20 text-[#94a3b8]">{slot.vehicleType}</span>
                          <span className="w-24 text-[#94a3b8]">{slot.operationalStatus}</span>
                          <GlassSelect
                            className="w-full max-w-[220px] text-xs"
                            value={slot.categoryId ? String(slot.categoryId) : ''}
                            onChange={(e) => void assignSlotCategory(slot, e.target.value)}
                            disabled={busy === `slot-${slot.id}`}
                            aria-label={`Category for ${slot.slotCode}`}
                          >
                            <option value="">No category</option>
                            {categories.map((category) => (
                              <option key={category.id} value={category.id}>
                                {category.name}
                              </option>
                            ))}
                          </GlassSelect>
                          <HoldToDelete
                            onConfirm={() => void deleteSlot(slot)}
                            busy={busy === `slot-${slot.id}`}
                            idleLabel="Hold to delete"
                            className="ml-auto inline-flex items-center rounded border border-rose-500/25 bg-rose-500/[0.08] px-1.5 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/15 cursor-pointer disabled:opacity-50"
                          />
                        </div>
                      ))}
                    </div>
                  </details>
                </div>
              </div>
            )}
          </PanelCard>

          {/* 5. BOOKING & PRICING RULES ------------------------------------ */}
          <SurfaceCard className="slotix-panel p-5">
            <div className="mb-4 flex items-start gap-2">
              <Settings2 className="mt-0.5 h-4 w-4 shrink-0 text-[#e07a5f]" />
              <div>
                <h3 className="text-sm font-semibold text-[#f8fafc]">Booking & pricing rules</h3>
                <p className="text-[11px] text-[#94a3b8]">
                  Billing, overstay and advance booking rules for {selected.name}.
                </p>
              </div>
            </div>
            <form onSubmit={savePricing} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div>
                <span className={labelClass}>Currency</span>
                <GlassSelect
                  aria-label="Currency"
                  className="w-full text-xs"
                  value={pricing.currency}
                  onChange={(e) => setPricing({ ...pricing, currency: e.target.value })}
                >
                  <option value="INR">₹ INR</option>
                </GlassSelect>
              </div>
              <label>
                <span className={labelClass}>Grace period (minutes)</span>
                <input
                  className={inputClass}
                  type="number"
                  min="0"
                  value={pricing.graceMinutes}
                  onChange={(e) => setPricing({ ...pricing, graceMinutes: e.target.value })}
                />
              </label>
              <label>
                <span className={labelClass}>Overstay penalty (₹/hr)</span>
                <input
                  className={inputClass}
                  type="number"
                  min="0"
                  step="1"
                  value={pricing.overstayRate}
                  onChange={(e) => setPricing({ ...pricing, overstayRate: e.target.value })}
                />
              </label>
              <label>
                <span className={labelClass}>Minimum booking duration (mins)</span>
                <input
                  className={inputClass}
                  type="number"
                  min="0"
                  value={pricing.minDuration}
                  onChange={(e) => setPricing({ ...pricing, minDuration: e.target.value })}
                />
              </label>
              <div>
                <span className={labelClass}>Advance booking window</span>
                <div className="flex gap-2">
                  <input
                    className={inputClass}
                    type="number"
                    min="1"
                    value={pricing.advanceWindow}
                    onChange={(e) => setPricing({ ...pricing, advanceWindow: e.target.value })}
                  />
                  <GlassSelect
                    aria-label="Advance booking window unit"
                    className="w-full max-w-[115px] text-xs"
                    value={pricing.advanceUnit}
                    onChange={(e) => setPricing({ ...pricing, advanceUnit: e.target.value })}
                  >
                    <option value="hours">hours</option>
                    <option value="days">days</option>
                  </GlassSelect>
                </div>
              </div>
              <label className="flex items-end gap-2 pb-1 text-[11px] text-[#cbd5e1]">
                <input
                  type="checkbox"
                  checked={pricing.allowWalkin}
                  onChange={(e) => setPricing({ ...pricing, allowWalkin: e.target.checked })}
                />
                Allow walk-in / ANPR auto-entry
              </label>
              <div className="flex items-end xl:col-span-2">
                <ActionButton type="submit" size="sm" disabled={busy === 'pricing'}>
                  {busy === 'pricing' ? 'Saving…' : 'Save booking & pricing rules'}
                </ActionButton>
              </div>
            </form>
          </SurfaceCard>
        </>
      )}
    </StaggerView>
  );
}
