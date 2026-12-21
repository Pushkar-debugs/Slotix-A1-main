import { useCallback, useEffect, useMemo, useState } from 'react';
import { AdvancedMarker, APIProvider, Map as GoogleMap, useMap } from '@vis.gl/react-google-maps';
import {
  Building2,
  Check,
  List,
  Mail,
  Map as MapIcon,
  MapPin,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useDemoSimulation } from '../../context/DemoSimulationContext';
import { DEMO_SA_LOCATIONS } from '../../lib/demoData';
import { HoldToDelete } from '../../components/HoldToDelete';
import { MorphActionButton } from '../../components/MorphActionButton';
import { RefreshParkingLane, useRefreshAnimation } from '../../components/RefreshParkingLane';
import { GlassSelect } from '../../components/GlassSelect';
import { SaLocation } from './types';
import { StaggerView } from '../../components/StaggerView';
import {
  CardHeader,
  EmptyBlock,
  Field,
  LoadingBlock,
  Pill,
  card,
  ghostBtn,
  inputClass,
  inr,
  microLabel,
} from './SuperAdminUI';

const MAP_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';

/** Vasai–Mumbai belt: the default map view for new onboardings. */
const VASAI_CENTER = { lat: 19.3919, lng: 72.8397 };
const DEMO_PASSWORD = 'Slotix@123';

/** Fits every facility pin into view when the map first shows them. */
function MapFitPoints({ points }: { points: { lat: number; lng: number }[] }) {
  const map = useMap();
  const signature = points.map((point) => `${point.lat},${point.lng}`).join('|');

  useEffect(() => {
    if (!map || points.length === 0) return;
    if (points.length === 1) {
      map.setCenter(points[0]);
      map.setZoom(14);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    points.forEach((point) => bounds.extend(point));
    map.fitBounds(bounds, 64);
    // The signature keeps this effect off the render path for unchanged points.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, signature]);

  return null;
}

/**
 * Click-to-pick coordinates. The listener is attached to the map instance
 * itself, so clicks are never swallowed by React re-renders or overlays.
 */
function MapClickPicker({
  lat,
  lng,
  onPick,
}: {
  lat: number;
  lng: number;
  onPick: (lat: number, lng: number) => void;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    const listener = map.addListener('click', (event: google.maps.MapMouseEvent) => {
      if (!event.latLng) return;
      onPick(event.latLng.lat(), event.latLng.lng());
    });
    return () => listener.remove();
  }, [map, onPick]);

  return (
    <AdvancedMarker
      position={{ lat, lng }}
      draggable
      title="Drag to adjust the picked coordinates"
      onDragEnd={(event) => {
        const point = event.latLng;
        if (!point) return;
        onPick(point.lat(), point.lng());
      }}
    >
      <div className="flex -translate-y-1 flex-col items-center">
        <div className="rounded-md border border-[#f28c6b] bg-[#1a1e28] px-2 py-1 text-[10px] font-semibold text-[#f28c6b] shadow-lg">
          Picked location
        </div>
        <div className="-mt-1 h-2 w-2 rotate-45 bg-[#f28c6b]" />
      </div>
    </AdvancedMarker>
  );
}

interface InfrastructureManagerProps {
  locationFilter: number | null;
}

type DetailStatus = 'active' | 'maintenance' | 'inactive' | 'suspended';

interface DetailForm {
  name: string;
  address: string;
  totalSlots: string;
  hourlyRate: string;
  status: DetailStatus;
}

const EMPTY_DETAIL_FORM: DetailForm = {
  name: '',
  address: '',
  totalSlots: '',
  hourlyRate: '',
  status: 'active',
};

function toDetailForm(location: SaLocation): DetailForm {
  return {
    name: location.name,
    address: location.address,
    totalSlots: String(location.totalSlots),
    hourlyRate: String(location.hourlyRateCents / 100),
    status: (location.status as DetailStatus) || 'active',
  };
}

interface FormState {
  name: string;
  code: string;
  address: string;
  city: string;
  latitude: string;
  longitude: string;
  totalSlots: string;
  hourlyRate: string;
  status: 'active' | 'maintenance' | 'inactive';
}

const EMPTY_FORM: FormState = {
  name: '',
  code: '',
  address: '',
  city: 'Vasai',
  latitude: '19.3919',
  longitude: '72.8397',
  totalSlots: '20',
  hourlyRate: '40',
  status: 'active',
};

export function InfrastructureManager({ locationFilter }: InfrastructureManagerProps) {
  const { demoMode } = useDemoSimulation();
  const [realLocations, setLocations] = useState<SaLocation[]>([]);
  const locations = demoMode ? DEMO_SA_LOCATIONS : realLocations;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'list' | 'map'>('list');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const [drawer, setDrawer] = useState<'create' | 'edit' | null>(null);
  const [editing, setEditing] = useState<SaLocation | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [removeTarget, setRemoveTarget] = useState<SaLocation | null>(null);
  const [detail, setDetail] = useState<SaLocation | null>(null);
  const [detailForm, setDetailForm] = useState<DetailForm>(EMPTY_DETAIL_FORM);
  const [mapPick, setMapPick] = useState(true);
  const [selectedMapId, setSelectedMapId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // A new location also gets its Parking Admin account in the same step.
  const [adminForm, setAdminForm] = useState({
    enabled: true,
    fullName: '',
    email: '',
    password: DEMO_PASSWORD,
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ locations: SaLocation[] }>('/api/super-admin/locations');
      setLocations(data.locations);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load locations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = useMemo(
    () => (locationFilter ? locations.filter((l) => l.id === locationFilter) : locations),
    [locations, locationFilter]
  );

  // Opens the full facility + admin management drawer from a pin or a list row.
  const openDetails = (location: SaLocation) => {
    setDetail(location);
    setDetailForm(toDetailForm(location));
    setNotice(null);
    setError(null);
  };

  // Keeps the open drawer pointed at the newest row after every reload.
  useEffect(() => {
    if (!detail) return;
    const fresh = locations.find((l) => l.id === detail.id);
    if (!fresh) {
      setDetail(null);
      return;
    }
    setDetail(fresh);
    setDetailForm(toDetailForm(fresh));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locations]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setAdminForm({ enabled: true, fullName: '', email: '', password: DEMO_PASSWORD });
    setNotice(null);
    setMapPick(true);
    setDrawer('create');
  };

  const openEdit = (location: SaLocation) => {
    setEditing(location);
    setForm({
      name: location.name,
      code: location.code,
      address: location.address,
      city: location.city,
      latitude: String(location.latitude),
      longitude: String(location.longitude),
      totalSlots: String(location.totalSlots),
      hourlyRate: String(location.hourlyRateCents / 100),
      status: (location.status as FormState['status']) || 'active',
    });
    setMapPick(false);
    setDrawer('edit');
  };

  const submitForm = async () => {
    const latitude = Number(form.latitude);
    const longitude = Number(form.longitude);
    const hourlyRateCents = Math.round(Number(form.hourlyRate) * 100);
    if (!form.name.trim() || !form.address.trim()) {
      setError('Location name and address are required.');
      return;
    }
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || (latitude === 0 && longitude === 0)) {
      setError('Enter valid latitude and longitude.');
      return;
    }
    if (!Number.isFinite(hourlyRateCents) || hourlyRateCents < 100) {
      setError('Hourly rate must be at least ₹1.');
      return;
    }
    const wantsAdmin = drawer === 'create' && adminForm.enabled;
    if (wantsAdmin) {
      if (!adminForm.fullName.trim() || !adminForm.email.trim()) {
        setError('Enter the parking admin name and email, or turn off "Create parking admin".');
        return;
      }
      if (adminForm.password.length < 8) {
        setError('The parking admin password must be at least 8 characters.');
        return;
      }
    }

    setSaved(false);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (drawer === 'edit' && editing) {
        await apiRequest(`/api/super-admin/locations/${editing.id}`, {
          method: 'PATCH',
          body: {
            name: form.name.trim(),
            address: form.address.trim(),
            city: form.city.trim(),
            latitude,
            longitude,
            hourlyRateCents,
            status: form.status,
          },
        });
      } else {
        const created = await apiRequest<{ location: { id: number } }>(
          '/api/super-admin/locations',
          {
            method: 'POST',
            body: {
              name: form.name.trim(),
              code: form.code.trim() || undefined,
              address: form.address.trim(),
              city: form.city.trim(),
              latitude,
              longitude,
              totalSlots: Math.max(2, Number(form.totalSlots) || 20),
              hourlyRateCents,
            },
          }
        );
        if (wantsAdmin) {
          try {
            await apiRequest('/api/super-admin/users', {
              method: 'POST',
              body: {
                fullName: adminForm.fullName.trim(),
                email: adminForm.email.trim(),
                password: adminForm.password,
                phone: '',
                role: 'admin',
                locationId: created.location.id,
              },
            });
            setNotice(
              `${form.name.trim()} went live. ${adminForm.fullName.trim()} can sign in as its Parking Admin.`
            );
          } catch (adminError) {
            setError(
              `Location saved, but the admin account failed: ${
                adminError instanceof Error ? adminError.message : 'unknown error'
              }`
            );
            await load();
            setDrawer(null);
            return;
          }
        }
      }
      setSaved(true);
      setDrawer(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save the location.');
    } finally {
      setBusy(false);
    }
  };

  const toggleStatus = async (location: SaLocation) => {
    setBusy(true);
    try {
      await apiRequest(`/api/super-admin/locations/${location.id}`, {
        method: 'PATCH',
        body: { status: location.status === 'active' ? 'inactive' : 'active' },
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change the location status.');
    } finally {
      setBusy(false);
    }
  };

  const removeLocation = async () => {
    if (!removeTarget) return;
    setBusy(true);
    try {
      await apiRequest(`/api/super-admin/locations/${removeTarget.id}`, { method: 'DELETE' });
      setNotice(`${removeTarget.name} was removed from the platform.`);
      setRemoveTarget(null);
      if (detail?.id === removeTarget.id) setDetail(null);
      setSelectedMapId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove the location.');
      setRemoveTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const mapPoints = rows.filter((l) => Number.isFinite(l.latitude) && Number.isFinite(l.longitude));
  const selectedMapLocation = rows.find((l) => l.id === selectedMapId) || null;

  // Clicking or dragging the picker pin fills Latitude/Longitude and geocodes the address.
  const pickCoordinates = useCallback((lat: number, lng: number) => {
    setForm((current) => ({
      ...current,
      latitude: lat.toFixed(6),
      longitude: lng.toFixed(6),
    }));
    if (typeof google === 'undefined' || !google.maps?.Geocoder) return;
    const geocoder = new google.maps.Geocoder();
    geocoder.geocode({ location: { lat, lng } }, (results, status) => {
      if (status !== 'OK' || !results || results.length === 0) return;
      const result = results[0];
      const locality = result.address_components?.find(
        (part) =>
          part.types.includes('locality') ||
          part.types.includes('sublocality') ||
          part.types.includes('administrative_area_level_2')
      );
      setForm((current) => ({
        ...current,
        address: result.formatted_address || current.address,
        city: locality?.long_name || current.city,
      }));
    });
  }, []);

  // Inline save of name, address, capacity, rate and status from the details drawer.
  const saveDetails = async () => {
    if (!detail) return;
    const name = detailForm.name.trim();
    const address = detailForm.address.trim();
    const totalSlots = Number(detailForm.totalSlots);
    const hourlyRateCents = Math.round(Number(detailForm.hourlyRate) * 100);
    if (!name || !address) {
      setError('Location name and address are required.');
      return;
    }
    if (!Number.isInteger(totalSlots) || totalSlots < 2 || totalSlots > 400) {
      setError('Total slots must be a whole number between 2 and 400.');
      return;
    }
    if (!Number.isFinite(hourlyRateCents) || hourlyRateCents < 100) {
      setError('Hourly rate must be at least ₹1.');
      return;
    }
    setSaved(false);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/super-admin/locations/${detail.id}`, {
        method: 'PATCH',
        body: { name, address, totalSlots, hourlyRateCents, status: detailForm.status },
      });
      setSaved(true);
      setNotice(`${name} was saved.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save the facility.');
    } finally {
      setBusy(false);
    }
  };

  // Suspends or reactivates the facility and its parking admin in one step.
  const toggleDetailStatus = async () => {
    if (!detail) return;
    const nextStatus = detail.status === 'active' ? 'suspended' : 'active';
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/super-admin/locations/${detail.id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      setNotice(
        nextStatus === 'suspended'
          ? `${detail.name} and its parking admin are suspended. It is hidden from the customer map.`
          : `${detail.name} and its parking admin are active again.`
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to change the facility status.');
    } finally {
      setBusy(false);
    }
  };

  const refreshLane = useRefreshAnimation();

  return (
    <StaggerView className="space-y-4">
      <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold tracking-tight text-[#f8fafc]">Parking Infrastructure &amp; Locations</h1>
          <p className="mt-1 text-xs text-[#94a3b8]">
            Every location on the platform with capacity, owner assignment and hourly rate
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-white/[0.08] bg-[#1a1e28] p-0.5">
            <button
              type="button"
              onClick={() => setView('list')}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider ${
                view === 'list' ? 'bg-[#f28c6b]/10 text-[#f28c6b]' : 'text-[#64748b]'
              }`}
            >
              <List className="h-3 w-3" /> List
            </button>
            <button
              type="button"
              onClick={() => setView('map')}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider ${
                view === 'map' ? 'bg-[#f28c6b]/10 text-[#f28c6b]' : 'text-[#64748b]'
              }`}
            >
              <MapIcon className="h-3 w-3" /> Map
            </button>
          </div>
          <MorphActionButton
            type="button"
            variant="secondary"
            size="sm"
            label="Refresh"
            actionIcon={Check}
            loading={refreshLane.isRefreshing}
            loadingIcon={<RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />}
            onClick={() => void refreshLane.run(() => load())}
          />
          <MorphActionButton
            type="button"
            variant="primary"
            size="sm"
            label="Add Location"
            actionIcon={Plus}
            onClick={openCreate}
            className="rounded-lg px-4 py-2"
          />
        </div>
      </div>
      <RefreshParkingLane isRefreshing={refreshLane.isRefreshing} />
      </div>

      {error && (
        <div className="rounded-xl border border-[#f43f5e]/25 bg-[#f43f5e]/10 px-4 py-3 text-xs text-[#f43f5e]">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-[#f28c6b]/25 bg-[#f28c6b]/10 px-4 py-3 text-xs text-[#f28c6b]">
          {notice}
        </div>
      )}

      {view === 'map' ? (
        <section className={`${card} overflow-hidden`}>
          <CardHeader
            title="Interactive map"
            subtitle="Mint pins are healthy, crimson pins are near full or offline"
            right={<Pill tone="slate">{mapPoints.length} pinned</Pill>}
          />
          <div className="relative h-[520px] w-full bg-[#090a0d]">
            {MAP_API_KEY ? (
              <APIProvider apiKey={MAP_API_KEY}>
                <GoogleMap
                  mapId="DEMO_MAP_ID"
                  defaultCenter={VASAI_CENTER}
                  defaultZoom={12}
                  disableDefaultUI={false}
                  clickableIcons={false}
                  colorScheme="DARK"
                  style={{ width: '100%', height: '100%' }}
                >
                  <MapFitPoints
                    points={mapPoints.map((l) => ({ lat: l.latitude, lng: l.longitude }))}
                  />
                  {mapPoints.map((location) => {
                    const risky =
                      location.status !== 'active' ||
                      location.camerasOnline < location.cameraCount;
                    const isSelected = location.id === selectedMapId;
                    return (
                      <AdvancedMarker
                        key={location.id}
                        position={{ lat: location.latitude, lng: location.longitude }}
                        title={`${location.name} · ${location.ownerNames.join(', ') || 'No admin'}`}
                        zIndex={isSelected ? 1000 : 100}
                        onClick={() => {
                          setSelectedMapId(location.id);
                          openDetails(location);
                        }}
                      >
                        <div
                          className={`flex -translate-y-1/2 cursor-pointer items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-semibold shadow-lg transition-transform ${
                            isSelected ? 'scale-110 ' : 'hover:scale-105 '
                          }${
                            risky
                              ? 'border-[#f43f5e]/50 bg-[#3a121a] text-[#f43f5e]'
                              : 'border-[#f28c6b]/40 bg-[#1a1e28] text-[#f28c6b]'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              risky ? 'bg-[#f43f5e]' : 'bg-[#f28c6b]'
                            }`}
                          />
                          {location.name}
                          <span className="text-[9px] font-normal opacity-80">
                            {location.occupiedSlots}/{location.totalSlots}
                          </span>
                        </div>
                      </AdvancedMarker>
                    );
                  })}
                </GoogleMap>
              </APIProvider>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                <MapIcon className="h-7 w-7 text-[#526074]" />
                <p className="text-xs font-medium text-[#cbd5e1]">Google Maps key not configured</p>
                <p className="max-w-sm text-[11px] text-[#526074]">
                  Set VITE_GOOGLE_MAPS_API_KEY to show the dark interactive map. The list view works
                  without it.
                </p>
              </div>
            )}

            {selectedMapLocation && (
              <button
                type="button"
                onClick={() => openDetails(selectedMapLocation)}
                className="absolute left-3 top-3 z-10 flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#1a1e28]/95 px-3 py-2 text-[11px] font-medium text-[#f8fafc] shadow-xl backdrop-blur hover:border-[#f28c6b]/50 hover:text-[#f28c6b]"
              >
                <Users className="h-3.5 w-3.5" /> {selectedMapLocation.name} · open details
              </button>
            )}
          </div>
        </section>
      ) : (
        <section className={`${card} overflow-hidden`}>
          <CardHeader
            title="Locations"
            subtitle="Capacity, ownership, rate and status for every location"
            right={<Pill tone="slate">{rows.length} locations</Pill>}
          />
          {loading ? (
            <LoadingBlock />
          ) : rows.length === 0 ? (
            <EmptyBlock icon={Building2} title="No locations yet" hint="Add the first location to start." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] text-left">
                <thead>
                  <tr className="border-b border-white/[0.06] text-[10px] uppercase tracking-wider text-[#64748b]">
                    <th className="px-5 py-2.5 font-medium">Location &amp; coordinates</th>
                    <th className="px-3 py-2.5 font-medium">Assigned owner</th>
                    <th className="px-3 py-2.5 font-medium">Slots</th>
                    <th className="px-3 py-2.5 font-medium">Hourly rate</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-5 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((location) => (
                    <tr
                      key={location.id}
                      onClick={() => openDetails(location)}
                      title="Open admin and facility details"
                      className="cursor-pointer border-b border-white/[0.04] text-xs last:border-0 hover:bg-white/[0.02]"
                    >
                      <td className="px-5 py-3">
                        <div className="font-medium text-white">{location.name}</div>
                        <div className="mt-0.5 text-[10px] text-[#526074]">
                          {location.code} · {location.address}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] text-[#526074]">
                          {location.latitude.toFixed(4)}, {location.longitude.toFixed(4)}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-[#cbd5e1]">
                        {location.ownerNames.length > 0 ? location.ownerNames.join(', ') : '—'}
                      </td>
                      <td className="px-3 py-3">
                        <span className="tabular-nums text-[#f8fafc]">{location.totalSlots}</span>
                        <span className="text-[#526074]"> / {location.occupiedSlots} occupied</span>
                      </td>
                      <td className="px-3 py-3 tabular-nums text-[#f8fafc]">
                        {inr(location.hourlyRateCents)}
                        <span className="text-[#526074]">/hr</span>
                      </td>
                      <td className="px-3 py-3">
                        <Pill tone={location.status === 'active' ? 'mint' : 'rose'}>
                          {location.status}
                        </Pill>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEdit(location);
                            }}
                            title="Edit location"
                            className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] text-[#94a3b8] hover:text-[#f28c6b]"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={(e) => {
                              e.stopPropagation();
                              void toggleStatus(location);
                            }}
                            title={location.status === 'active' ? 'Deactivate' : 'Activate'}
                            className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] text-[#94a3b8] hover:text-[#f28c6b]"
                          >
                            <Power className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRemoveTarget(location);
                            }}
                            title="Remove location"
                            className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.08] text-[#94a3b8] hover:text-[#f43f5e]"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Onboard / edit drawer */}
      {drawer && (
        <div className="slotix-drawer-backdrop fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
          <div className="slotix-drawer-panel flex h-full w-full max-w-md flex-col border-l border-white/[0.08] bg-[#1a1e28]">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-5 py-4">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  {drawer === 'edit' ? 'Edit location' : 'Onboard new location'}
                </h3>
                <p className="text-[11px] text-[#64748b]">
                  {drawer === 'edit'
                    ? 'Update coordinates, rate or operating status'
                    : 'Creates the location, default slots and policy rows'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawer(null)}
                className="text-[#64748b] hover:text-white"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-5">
              <Field label="Location name">
                <input
                  className={inputClass}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Vasai West Station Parking"
                />
              </Field>
              <Field label="Address">
                <input
                  className={inputClass}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Station Road, Vasai West"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="City">
                  <input
                    className={inputClass}
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                  />
                </Field>
                <Field label="Location code" hint={drawer === 'edit' ? 'Code is fixed' : 'Optional'}>
                  <input
                    className={inputClass}
                    value={form.code}
                    disabled={drawer === 'edit'}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                    placeholder="AND-MUM-01"
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Latitude">
                  <input
                    className={inputClass}
                    value={form.latitude}
                    onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                  />
                </Field>
                <Field label="Longitude">
                  <input
                    className={inputClass}
                    value={form.longitude}
                    onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Total slots" hint={drawer === 'edit' ? 'Managed separately' : undefined}>
                  <input
                    className={inputClass}
                    type="number"
                    min={2}
                    value={form.totalSlots}
                    disabled={drawer === 'edit'}
                    onChange={(e) => setForm({ ...form, totalSlots: e.target.value })}
                  />
                </Field>
                <Field label="Hourly rate (₹/hr)">
                  <input
                    className={inputClass}
                    type="number"
                    min={1}
                    value={form.hourlyRate}
                    onChange={(e) => setForm({ ...form, hourlyRate: e.target.value })}
                  />
                </Field>
              </div>

              {drawer === 'edit' && (
                <Field label="Status">
                  <GlassSelect
                    aria-label="Facility status"
                    className="w-full text-xs"
                    value={form.status}
                    onChange={(e) =>
                      setForm({ ...form, status: e.target.value as FormState['status'] })
                    }
                  >
                    <option value="active">Active</option>
                    <option value="maintenance">Maintenance</option>
                    <option value="inactive">Inactive</option>
                  </GlassSelect>
                </Field>
              )}

              {drawer === 'create' && (
                <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#1a1e28] p-3">
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#f8fafc]">
                      Create the parking admin
                    </span>
                    <input
                      type="checkbox"
                      checked={adminForm.enabled}
                      onChange={(e) => setAdminForm({ ...adminForm, enabled: e.target.checked })}
                      className="h-4 w-4 accent-[#f28c6b]"
                    />
                  </label>
                  {adminForm.enabled && (
                    <>
                      <input
                        className={inputClass}
                        value={adminForm.fullName}
                        onChange={(e) => setAdminForm({ ...adminForm, fullName: e.target.value })}
                        placeholder="Admin full name"
                      />
                      <input
                        className={inputClass}
                        type="email"
                        value={adminForm.email}
                        onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })}
                        placeholder="admin@example.com"
                      />
                      <input
                        className={inputClass}
                        type="text"
                        value={adminForm.password}
                        onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })}
                        placeholder="Password (min 8 characters)"
                      />
                      <p className="text-[10px] leading-relaxed text-[#64748b]">
                        The account is active at once and is linked to this location. Share the
                        password with the admin yourself.
                      </p>
                    </>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setMapPick((value) => !value)}
                  className="text-[10px] font-semibold uppercase tracking-widest text-[#f28c6b]"
                >
                  {mapPick ? 'Hide map picker' : 'Pick coordinates on map'}
                </button>
                {mapPick && (
                  <div className="h-56 overflow-hidden rounded-xl border border-white/[0.08] bg-[#090a0d]">
                    {MAP_API_KEY ? (
                      <APIProvider apiKey={MAP_API_KEY}>
                        <GoogleMap
                          mapId="DEMO_MAP_ID"
                          defaultCenter={{
                            lat: Number(form.latitude) || VASAI_CENTER.lat,
                            lng: Number(form.longitude) || VASAI_CENTER.lng,
                          }}
                          defaultZoom={13}
                          colorScheme="DARK"
                          gestureHandling="greedy"
                          clickableIcons={false}
                          style={{ width: '100%', height: '100%' }}
                        >
                          <MapClickPicker
                            lat={Number(form.latitude) || VASAI_CENTER.lat}
                            lng={Number(form.longitude) || VASAI_CENTER.lng}
                            onPick={pickCoordinates}
                          />
                        </GoogleMap>
                      </APIProvider>
                    ) : (
                      <div className="flex h-full items-center justify-center px-4 text-center text-[10px] text-[#526074]">
                        Set VITE_GOOGLE_MAPS_API_KEY to pick coordinates on the map. Type them above
                        instead.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] p-4">
              <span className={microLabel}>Changes are audit logged</span>
              <div className="flex gap-2">
                <button type="button" className={ghostBtn} onClick={() => setDrawer(null)}>
                  Cancel
                </button>
                <MorphActionButton
                  type="button"
                  variant="primary"
                  size="sm"
                  label={drawer === 'edit' ? 'Save changes' : 'Create location'}
                  actionIcon={drawer === 'edit' ? Check : Plus}
                  loading={busy}
                  onClick={(event) => {
                    event.preventDefault();
                    void submitForm();
                  }}
                  className="rounded-lg px-4 py-2"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Admin & facility details drawer */}
      {detail && (
        <div className="slotix-drawer-backdrop fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm">
          <div className="slotix-drawer-panel flex h-full w-full max-w-md flex-col border-l border-white/[0.08] bg-[#1a1e28]">
            <div className="flex items-start justify-between gap-3 border-b border-white/[0.07] px-5 py-4">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-widest text-[#f28c6b]">
                  Admin &amp; facility details
                </p>
                <h3 className="mt-0.5 truncate text-sm font-semibold text-white">{detail.name}</h3>
                <p className="truncate text-[11px] text-[#64748b]">
                  {detail.code} · {detail.city}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="shrink-0 text-[#64748b] hover:text-white"
                aria-label="Close details"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg border border-white/[0.08] bg-[#1a1e28] p-2.5">
                  <p className={microLabel}>Live free</p>
                  <p className="mt-1 text-sm font-semibold text-[#f28c6b]">
                    {detail.availableSlots}/{detail.totalSlots}
                  </p>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#1a1e28] p-2.5">
                  <p className={microLabel}>Occupied</p>
                  <p className="mt-1 text-sm font-semibold text-white">{detail.occupiedSlots}</p>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-[#1a1e28] p-2.5">
                  <p className={microLabel}>Status</p>
                  <p className="mt-1">
                    <Pill tone={detail.status === 'active' ? 'mint' : 'rose'}>
                      {detail.status}
                    </Pill>
                  </p>
                </div>
              </div>

              <section className="space-y-3">
                <h4 className={microLabel}>Facility details</h4>
                <Field label="Location name">
                  <input
                    className={inputClass}
                    value={detailForm.name}
                    onChange={(e) => setDetailForm({ ...detailForm, name: e.target.value })}
                  />
                </Field>
                <Field label="Address">
                  <input
                    className={inputClass}
                    value={detailForm.address}
                    onChange={(e) => setDetailForm({ ...detailForm, address: e.target.value })}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Total slots">
                    <input
                      className={inputClass}
                      type="number"
                      min={2}
                      max={400}
                      value={detailForm.totalSlots}
                      onChange={(e) =>
                        setDetailForm({ ...detailForm, totalSlots: e.target.value })
                      }
                    />
                  </Field>
                  <Field label="Hourly rate (₹/hr)">
                    <input
                      className={inputClass}
                      type="number"
                      min={1}
                      value={detailForm.hourlyRate}
                      onChange={(e) =>
                        setDetailForm({ ...detailForm, hourlyRate: e.target.value })
                      }
                    />
                  </Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="City">
                    <input className={inputClass} value={detail.city} disabled />
                  </Field>
                  <Field label="Status">
                    <GlassSelect
                      aria-label="Facility detail status"
                      className="w-full text-xs"
                      value={detailForm.status}
                      onChange={(e) =>
                        setDetailForm({
                          ...detailForm,
                          status: e.target.value as DetailStatus,
                        })
                      }
                    >
                      <option value="active">Active</option>
                      <option value="suspended">Suspended</option>
                      <option value="maintenance">Maintenance</option>
                      <option value="inactive">Inactive</option>
                    </GlassSelect>
                  </Field>
                </div>
                <Field label="Coordinates">
                  <input
                    className={`${inputClass} font-mono text-[11px]`}
                    value={`${detail.latitude.toFixed(5)}, ${detail.longitude.toFixed(5)}`}
                    disabled
                  />
                </Field>
              </section>

              <section className="space-y-2 rounded-xl border border-white/[0.08] bg-[#1a1e28] p-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className={microLabel}>Assigned parking admin</h4>
                  <Pill tone="slate">{detail.managerCount} managers</Pill>
                </div>
                {detail.ownerAdmins.length === 0 ? (
                  <p className="text-[11px] text-[#64748b]">No parking admin assigned.</p>
                ) : (
                  detail.ownerAdmins.map((admin) => (
                    <div
                      key={admin.id}
                      className="rounded-lg border border-white/[0.06] bg-[#090a0d] p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-medium text-white">
                          {admin.fullName}
                        </span>
                        <Pill tone={admin.status === 'active' ? 'mint' : 'rose'}>
                          {admin.status}
                        </Pill>
                      </div>
                      <p className="mt-0.5 truncate text-[10px] text-[#64748b]">
                        {admin.email || 'No email'} · {admin.role}
                      </p>
                    </div>
                  ))
                )}
              </section>
            </div>

            <div className="space-y-2 border-t border-white/[0.07] p-4">
              <div className="flex gap-2">
                <MorphActionButton
                  type="button"
                  variant="primary"
                  size="sm"
                  label="Save changes"
                  actionIcon={Check}
                  loading={busy}
                  success={saved}
                  onClick={(event) => {
                    event.preventDefault();
                    void saveDetails();
                  }}
                  className="flex-1 rounded-lg px-4 py-2"
                />
                <MorphActionButton
                  type="button"
                  variant="secondary"
                  size="sm"
                  label="Reset"
                  className="rounded-lg px-4 py-2"
                  onClick={() => setDetailForm(toDetailForm(detail))}
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void toggleDetailStatus()}
                  className={`${ghostBtn} flex-1`}
                >
                  <Power className="h-3.5 w-3.5" />
                  {detail.status === 'active' ? 'Suspend admin & location' : 'Activate admin & location'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setRemoveTarget(detail)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#f43f5e]/30 px-3 py-2 text-xs font-semibold text-[#f43f5e] hover:bg-[#f43f5e]/10 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              </div>
              <p className="text-center text-[10px] text-[#526074]">All changes are audit logged.</p>
            </div>
          </div>
        </div>
      )}

      {/* Remove confirmation */}
      {removeTarget && (
        <div className="slotix-dialog-backdrop fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className={`slotix-dialog-panel ${card} w-full max-w-sm p-5`}>
            <h3 className="text-sm font-semibold text-white">Remove {removeTarget.name}?</h3>
            <p className="mt-1 text-[11px] leading-relaxed text-[#94a3b8]">
              Are you sure you want to remove this parking facility and unassign its admin? The
              facility, its slots, cameras and booking records are deleted and the pin disappears
              from both maps.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className={ghostBtn} onClick={() => setRemoveTarget(null)}>
                Cancel
              </button>
              <HoldToDelete
                onConfirm={() => void removeLocation()}
                busy={busy}
                idleLabel="Hold to remove"
                busyLabel="Removing…"
                doneLabel="Removed"
                className="inline-flex items-center gap-2 rounded-lg border border-rose-500/40 bg-[#e07a5f] px-4 py-2 text-xs font-semibold text-white hover:bg-[#f28c6b] disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </HoldToDelete>
            </div>
          </div>
        </div>
      )}
    </StaggerView>
  );
}
