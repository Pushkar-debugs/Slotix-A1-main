import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  Map as GoogleMap,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Bike,
  Car,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Crosshair,
  ExternalLink,
  Flag,
  Footprints,
  List,
  LocateFixed,
  MapPin,
  MessageSquare,
  Minus,
  Navigation,
  Plus,
  RefreshCw,
  Route as RouteIcon,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { GlassSelect } from '../../components/GlassSelect';
import {
  ParkingLocation,
  RouteAlternativeSummary,
  RouteTravelMode,
} from '../../types/slotix';
import {
  buildGoogleMapsNavigationUrl,
  formatCurrency,
  formatDistance,
  formatDurationMillis,
} from '../../utils/format';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { RollingNumber } from '../../components/RollingNumber';
import { BookingModal } from '../bookings/BookingModal';
import { ClusteredParkingMarkers } from './ClusteredParkingMarkers';
import { DestinationSearchInput } from './DestinationSearchInput';
import { RouteLayer } from './RouteLayer';

interface ParkingDiscoveryViewProps {
  refreshTrigger: number;
  /** Opens the Profile & Support report form with this facility pre-selected. */
  onReportLocation?: (location: { id: number | null; name: string }) => void;
  /** Opens the Profile & Support feedback form with this facility pre-selected. */
  onFeedbackLocation?: (location: { id: number | null; name: string }) => void;
}

/** Vasai–Mumbai belt: the viewport shown until the facility pins fit themselves. */
const DEFAULT_MAP_CENTER = { lat: 19.3919, lng: 72.8397 };

function MapViewportController({
  targetCenter,
  targetZoom,
  fitLocations,
}: {
  targetCenter: { lat: number; lng: number } | null;
  targetZoom?: number;
  fitLocations: ParkingLocation[] | null;
}) {
  const map = useMap();

  useEffect(() => {
    if (!map || !targetCenter) return;
    map.panTo(targetCenter);
    if (targetZoom) {
      map.setZoom(targetZoom);
    }
  }, [map, targetCenter, targetZoom]);

  useEffect(() => {
    if (!map || !fitLocations || fitLocations.length === 0) return;
    if (fitLocations.length === 1) {
      map.panTo({ lat: fitLocations[0].latitude, lng: fitLocations[0].longitude });
      map.setZoom(15);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    fitLocations.forEach((loc) => bounds.extend({ lat: loc.latitude, lng: loc.longitude }));
    map.fitBounds(bounds, 64);
  }, [map, fitLocations]);

  return null;
}

function CustomMapControls({
  onLocateUser,
  locating,
  onResetBounds,
}: {
  onLocateUser: () => void;
  locating: boolean;
  onResetBounds: () => void;
}) {
  const map = useMap();

  const zoomBy = (delta: number) => {
    if (!map) return;
    const current = map.getZoom() ?? 14;
    map.setZoom(Math.min(20, Math.max(4, current + delta)));
  };

  return (
    <div className="absolute right-3 sm:right-4 top-20 lg:top-4 z-20 flex flex-col gap-2">
      <button
        type="button"
        onClick={onLocateUser}
        disabled={locating}
        title="Use my current location"
        aria-label="Use my current location"
        className="w-10 h-10 rounded-xl bg-[#13151b]/95 border border-[#262932] text-[#f8fafc] hover:border-[#e07a5f] hover:text-[#e07a5f] flex items-center justify-center shadow-lg slotix-transition slotix-press cursor-pointer disabled:opacity-50"
      >
        {locating ? (
          <RefreshCw className="w-4 h-4 animate-spin text-[#e07a5f]" />
        ) : (
          <LocateFixed className="w-4 h-4" />
        )}
      </button>
      <button
        type="button"
        onClick={onResetBounds}
        title="Show all parking facilities"
        aria-label="Show all parking facilities"
        className="w-10 h-10 rounded-xl bg-[#13151b]/95 border border-[#262932] text-[#f8fafc] hover:border-[#e07a5f] hover:text-[#e07a5f] flex items-center justify-center shadow-lg slotix-transition slotix-press cursor-pointer"
      >
        <Compass className="w-4 h-4" />
      </button>
      <div className="flex flex-col rounded-xl bg-[#13151b]/95 border border-[#262932] overflow-hidden shadow-lg">
        <button
          type="button"
          onClick={() => zoomBy(1)}
          title="Zoom in"
          aria-label="Zoom in"
          className="w-10 h-10 flex items-center justify-center text-[#f8fafc] hover:bg-[#1a1e28] hover:text-[#e07a5f] border-b border-[#262932] slotix-transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => zoomBy(-1)}
          title="Zoom out"
          aria-label="Zoom out"
          className="w-10 h-10 flex items-center justify-center text-[#f8fafc] hover:bg-[#1a1e28] hover:text-[#e07a5f] slotix-transition cursor-pointer"
        >
          <Minus className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

function getCapacityBarColor(loc: ParkingLocation) {
  if (loc.availabilityState === 'available') return 'bg-[#f28c6b]';
  if (loc.availabilityState === 'limited') return 'bg-amber-400';
  if (loc.availabilityState === 'full') return 'bg-rose-500';
  return 'bg-[#64748b]';
}

export function ParkingDiscoveryView({
  refreshTrigger,
  onReportLocation,
  onFeedbackLocation,
}: ParkingDiscoveryViewProps) {
  const reducedMotion = useReducedMotion();
  // The booking flow opens as a popup on the map, so the customer never leaves discovery.
  const [bookingLocation, setBookingLocation] = useState<ParkingLocation | null>(null);
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '';
  const mapId =
    (import.meta.env.VITE_GOOGLE_MAPS_MAP_ID as string | undefined)?.trim() || 'DEMO_MAP_ID';

  const [locations, setLocations] = useState<ParkingLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mapsRuntimeError, setMapsRuntimeError] = useState<string | null>(null);
  const initialFitDoneRef = useRef(false);

  // Filters
  const [searchText, setSearchText] = useState('');
  const [availabilityFilter, setAvailabilityFilter] = useState<string>('all');
  const [vehicleFilter, setVehicleFilter] = useState<string>('all');
  const [maxRateDollars, setMaxRateDollars] = useState<string>('');
  const [radiusKm, setRadiusKm] = useState<string>('');
  const [open247Only, setOpen247Only] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  // Geospatial & selection state
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);
  const [destinationPin, setDestinationPin] = useState<{
    label: string;
    lat: number;
    lng: number;
  } | null>(null);
  const [selectedLocation, setSelectedLocation] = useState<ParkingLocation | null>(null);
  const [panTarget, setPanTarget] = useState<{
    center: { lat: number; lng: number };
    zoom?: number;
  } | null>(null);
  const [fitTrigger, setFitTrigger] = useState<ParkingLocation[] | null>(null);

  // Routing state (Routes API)
  const [directionsActive, setDirectionsActive] = useState(false);
  const [travelMode, setTravelMode] = useState<RouteTravelMode>('DRIVING');
  const [routeAlternatives, setRouteAlternatives] = useState<RouteAlternativeSummary[]>([]);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  // Mobile bottom sheet state
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  // Desktop collapsible facilities drawer: the map stays the primary view.
  const [drawerOpen, setDrawerOpen] = useState(false);

  const referenceCoords = destinationPin
    ? { lat: destinationPin.lat, lng: destinationPin.lng }
    : userLocation;

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (availabilityFilter !== 'all') count += 1;
    if (vehicleFilter !== 'all') count += 1;
    if (maxRateDollars) count += 1;
    if (radiusKm) count += 1;
    if (open247Only) count += 1;
    return count;
  }, [availabilityFilter, vehicleFilter, maxRateDollars, radiusKm, open247Only]);

  const fetchLocations = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams();
      if (searchText.trim() && !destinationPin) params.set('q', searchText.trim());
      if (availabilityFilter !== 'all') params.set('availability', availabilityFilter);
      if (vehicleFilter !== 'all') params.set('vehicleType', vehicleFilter);
      if (maxRateDollars && Number(maxRateDollars) > 0) {
        params.set('maxHourlyCents', String(Math.round(Number(maxRateDollars) * 100)));
      }
      if (open247Only) params.set('open247', 'true');
      if (referenceCoords) {
        params.set('lat', String(referenceCoords.lat));
        params.set('lng', String(referenceCoords.lng));
        if (radiusKm && Number(radiusKm) > 0) {
          params.set('radiusKm', radiusKm);
        }
      }

      const data = await apiRequest<{ locations: ParkingLocation[] }>(
        `/api/locations?${params.toString()}`,
        { auth: false }
      );
      setLocations(data.locations);
      if (!initialFitDoneRef.current && data.locations.length > 0 && !referenceCoords) {
        initialFitDoneRef.current = true;
        setFitTrigger(data.locations);
      }
      setSelectedLocation((prev) => {
        if (!prev) return data.locations[0] || null;
        return data.locations.find((l) => l.id === prev.id) || data.locations[0] || null;
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load parking locations.');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [
    searchText,
    destinationPin,
    availabilityFilter,
    vehicleFilter,
    maxRateDollars,
    open247Only,
    referenceCoords?.lat,
    referenceCoords?.lng,
    radiusKm,
  ]);

  useEffect(() => {
    void fetchLocations();
  }, [fetchLocations, refreshTrigger]);

  // Fresh state reload: a location added in the Super Admin console shows up
  // here on the next tick or when the customer returns to the tab.
  useEffect(() => {
    const refresh = () => void fetchLocations(true);
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [fetchLocations]);

  // Listen for Google Maps runtime quota or auth-restriction failures cleanly
  useEffect(() => {
    const win = window as Window & { gm_authFailure?: () => void };
    const previousAuthFailure = win.gm_authFailure;

    win.gm_authFailure = () => {
      setMapsRuntimeError(
        'Google Maps authentication failed. Verify VITE_GOOGLE_MAPS_API_KEY HTTP referrer restrictions and enabled APIs (Maps JS, Places New, Routes, Geocoding).'
      );
      if (typeof previousAuthFailure === 'function') {
        previousAuthFailure();
      }
    };

    const handleQuotaExceeded = () => {
      setMapsRuntimeError(
        'Google Maps API quota exceeded. Facility listings remain live from the backend while routing/autocomplete recover.'
      );
    };
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);

    return () => {
      window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
      win.gm_authFailure = previousAuthFailure;
    };
  }, []);

  const handleRequestGeolocation = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setGeoNotice(
        'Browser geolocation is unavailable on this device. Search an address or destination above instead.'
      );
      return;
    }

    setLocating(true);
    setGeoNotice(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserLocation(coords);
        setDestinationPin(null);
        setPanTarget({ center: coords, zoom: 14 });
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoNotice(
            'Location access was denied. Use the destination search bar above to discover parking around any address.'
          );
        } else if (err.code === err.TIMEOUT) {
          setGeoNotice(
            'Location request timed out. Try again or enter an address manually in the search bar.'
          );
        } else {
          setGeoNotice(
            'Current location is currently unavailable. Enter an address manually to search nearby parking.'
          );
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }, []);

  const handleSelectFacility = useCallback((loc: ParkingLocation, openRoutes = false) => {
    setSelectedLocation(loc);
    setPanTarget({ center: { lat: loc.latitude, lng: loc.longitude }, zoom: 15 });
    setDirectionsActive(openRoutes);
    if (!openRoutes) {
      setRouteAlternatives([]);
      setRouteError(null);
    }
    setMobileSheetOpen(false);
  }, []);

  const handleStartDirections = useCallback(() => {
    if (!selectedLocation) return;
    setDirectionsActive((v) => !v);
    setRouteError(null);
  }, [selectedLocation]);

  // Genuine routing origin: granted geolocation OR destination search pin
  const routeOrigin = useMemo(() => {
    if (!directionsActive) return null;
    if (userLocation) return userLocation;
    if (destinationPin) return { lat: destinationPin.lat, lng: destinationPin.lng };
    return null;
  }, [directionsActive, userLocation, destinationPin]);

  const routeDestination = useMemo(() => {
    if (!directionsActive || !selectedLocation) return null;
    return { lat: selectedLocation.latitude, lng: selectedLocation.longitude };
  }, [directionsActive, selectedLocation]);

  const activeRouteSummary = routeAlternatives[selectedRouteIndex] || null;

  const availabilityText = (loc: ParkingLocation) => {
    if (loc.availabilityState === 'unavailable') return 'Maintenance';
    if (loc.availabilityState === 'full') return 'Full';
    if (loc.availabilityState === 'limited') return `${loc.availableSlots}/${loc.totalSlots} limited`;
    return `${loc.availableSlots}/${loc.totalSlots} free`;
  };

  const availabilityColorClass = (loc: ParkingLocation) => {
    if (loc.availabilityState === 'available') return 'text-[#f28c6b]';
    if (loc.availabilityState === 'limited') return 'text-amber-400';
    if (loc.availabilityState === 'full') return 'text-rose-400';
    return 'text-[#94a3b8]';
  };

  const totalOpenSlots = useMemo(
    () => locations.reduce((sum, l) => sum + l.availableSlots, 0),
    [locations]
  );

  if (!apiKey) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 bg-[#13151b]">
        <div className="max-w-lg rounded-xl border border-rose-500/40 bg-[#13151b] p-6 space-y-3">
          <div className="flex items-center gap-2.5 text-rose-400">
            <AlertTriangle className="w-5 h-5" />
            <h2 className="text-lg font-semibold text-white">Google Maps API Key Not Configured</h2>
          </div>
          <p className="text-sm text-[#cbd5e1] leading-relaxed">
            Slotix Ecosystem requires a configured{' '}
            <code className="font-mono text-[#e07a5f]">VITE_GOOGLE_MAPS_API_KEY</code> environment
            variable with Maps JavaScript API, Places API (New), and Routes API enabled. Static map
            fallbacks are intentionally disabled to preserve coordinate and routing accuracy.
          </p>
        </div>
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#13151b]">
      {/* Search & Quick Actions Header */}
      <div className="p-4 border-b border-[#262932] space-y-3">
        <DestinationSearchInput
          origin={userLocation}
          value={searchText}
          onChange={(val) => {
            setSearchText(val);
            if (!val) setDestinationPin(null);
          }}
          onDestinationResolved={(dest) => {
            setDestinationPin(dest);
            setPanTarget({ center: { lat: dest.lat, lng: dest.lng }, zoom: 14 });
          }}
          onClearDestination={() => setDestinationPin(null)}
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleRequestGeolocation}
            disabled={locating}
            className="min-h-[40px] flex items-center justify-center gap-1.5 rounded-xl bg-[#13151b] hover:border-[#e07a5f]/70 border border-[#262932] px-3 py-2 text-xs font-medium text-[#e07a5f] slotix-transition slotix-press cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {locating ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Crosshair className="w-3.5 h-3.5" />
            )}
            <span>{locating ? 'Locating...' : 'Near Me'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium border slotix-transition slotix-press cursor-pointer whitespace-nowrap ${
              showFilters || activeFilterCount > 0
                ? 'bg-[#e07a5f]/14 border-[#e07a5f]/60 text-[#e07a5f]'
                : 'bg-[#13151b] border-[#262932] text-[#f8fafc] hover:border-[#3a3f4b]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{activeFilterCount > 0 ? `Filters (${activeFilterCount})` : 'Filters'}</span>
          </button>
        </div>

        {geoNotice && (
          <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
            <span>{geoNotice}</span>
          </div>
        )}

        {destinationPin && (
          <div className="flex items-center justify-between rounded-lg bg-[#f28c6b]/10 border border-[#f28c6b]/30 px-3 py-2 text-xs text-[#e07a5f]">
            <span className="truncate">Near: {destinationPin.label}</span>
            <button
              type="button"
              onClick={() => {
                setDestinationPin(null);
                setSearchText('');
              }}
              className="text-[#e07a5f] hover:text-white ml-2 shrink-0 cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}

        {showFilters && (
          <div className="pt-3 border-t border-[#262932]/80 grid grid-cols-2 gap-2.5 text-xs">
            <div className="space-y-1">
              <span className="block text-[#94a3b8]">Availability</span>
              <GlassSelect
                aria-label="Availability"
                value={availabilityFilter}
                onChange={(e) => setAvailabilityFilter(e.target.value)}
                className="w-full text-xs"
              >
                <option value="all">All statuses</option>
                <option value="available_only">Available now</option>
                <option value="limited">Limited</option>
                <option value="full">Full</option>
              </GlassSelect>
            </div>

            <div className="space-y-1">
              <span className="block text-[#94a3b8]">Vehicle type</span>
              <GlassSelect
                aria-label="Vehicle type"
                value={vehicleFilter}
                onChange={(e) => setVehicleFilter(e.target.value)}
                className="w-full text-xs"
              >
                <option value="all">All vehicles</option>
                <option value="car">Car / Sedan</option>
                <option value="suv">SUV / Crossover</option>
                <option value="motorcycle">Motorcycle</option>
              </GlassSelect>
            </div>

            <label className="space-y-1">
              <span className="text-[#94a3b8]">Max ₹/hr</span>
              <input
                type="number"
                min="1"
                step="0.5"
                value={maxRateDollars}
                onChange={(e) => setMaxRateDollars(e.target.value)}
                placeholder="Any"
                className="w-full rounded-xl bg-[#13151B]/90 border border-[#2A2E39] px-3 py-1.5 text-[#f8fafc] focus:border-[#E07A5F]/60 focus:outline-none"
              />
            </label>

            <div className="space-y-1">
              <span className="block text-[#94a3b8]">Radius (km)</span>
              <GlassSelect
                aria-label="Radius in km"
                value={radiusKm}
                onChange={(e) => setRadiusKm(e.target.value)}
                disabled={!referenceCoords}
                className="w-full text-xs"
              >
                <option value="">Any distance</option>
                <option value="1">Within 1 km</option>
                <option value="3">Within 3 km</option>
                <option value="10">Within 10 km</option>
                <option value="25">Within 25 km</option>
              </GlassSelect>
            </div>

            <div className="col-span-2 flex items-center justify-between pt-1">
              <label className="flex items-center gap-2 text-[#cbd5e1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={open247Only}
                  onChange={(e) => setOpen247Only(e.target.checked)}
                  className="rounded border-[#3a3f4b] bg-[#262932] text-[#f28c6b]"
                />
                <span>Open 24/7 only</span>
              </label>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAvailabilityFilter('all');
                    setVehicleFilter('all');
                    setMaxRateDollars('');
                    setRadiusKm('');
                    setOpen247Only(false);
                  }}
                  className="text-[#e07a5f] hover:text-[#e07a5f] cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Results Summary Strip */}
      <div className="px-4 py-2.5 border-b border-[#262932] flex items-center justify-between text-xs text-[#94a3b8]">
        <span className="tabular-nums font-medium text-[#f8fafc]">
          {loading
            ? 'Loading facilities...'
            : `${locations.length} facilities · ${totalOpenSlots} open slots`}
        </span>
        <button
          type="button"
          onClick={() => void fetchLocations()}
          disabled={loading}
          title="Refresh live slot availability"
          className="inline-flex items-center gap-1.5 text-[#94a3b8] hover:text-[#e07a5f] transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin text-[#e07a5f]' : ''}`} />
          <span>Live Grid</span>
        </button>
      </div>

      {/* Results List */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#262932]/75">
        {loadError && (
          <div className="p-4 text-xs text-rose-300 bg-rose-500/10 m-3 rounded-xl border border-rose-500/30 flex items-center justify-between gap-3">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void fetchLocations()}
              className="shrink-0 rounded-md border border-rose-400/40 bg-rose-500/15 px-2.5 py-1 font-medium text-rose-200 hover:bg-rose-500/25 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {loading && locations.length === 0 && (
          <div className="p-4 space-y-3" aria-label="Loading parking facilities">
            {[1, 2, 3, 4].map((idx) => (
              <div key={idx} className="rounded-xl bg-[#13151b] border border-[#262932] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="h-3.5 w-36 rounded slotix-skeleton" />
                  <div className="h-3.5 w-14 rounded slotix-skeleton" />
                </div>
                <div className="h-2.5 w-48 rounded slotix-skeleton" />
                <div className="h-1.5 w-full rounded-full slotix-skeleton" />
              </div>
            ))}
          </div>
        )}

        {!loading && locations.length === 0 && !loadError && (
          <div className="p-8 text-center space-y-2">
            <MapPin className="w-6 h-6 text-[#94a3b8] mx-auto" />
            <p className="text-sm text-[#f8fafc] font-medium">No matching facilities found</p>
            <p className="text-xs text-[#94a3b8]">
              Adjust your search radius, vehicle type, or availability filters.
            </p>
          </div>
        )}

        {locations.map((loc) => {
          const isSelected = selectedLocation?.id === loc.id;
          const freeRatio = loc.totalSlots > 0 ? Math.round((loc.availableSlots / loc.totalSlots) * 100) : 0;

          return (
            <div
              key={loc.id}
              onClick={() => handleSelectFacility(loc)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleSelectFacility(loc);
                }
              }}
              className={`p-4 transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[#13151b] ring-1 ring-inset ring-[#f28c6b]/40'
                  : 'hover:bg-[#13151b]'
              }`}
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="min-w-0">
                  <h3
                    className={`text-sm font-semibold truncate ${
                      isSelected ? 'text-[#e07a5f]' : 'text-[#f8fafc]'
                    }`}
                  >
                    {loc.name}
                  </h3>
                  <p className="text-xs text-[#94a3b8] truncate mt-0.5">{loc.address}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-mono text-sm font-bold text-white tabular-nums">
                    {formatCurrency(loc.hourlyRateCents, loc.currency)}
                    <span className="text-[11px] font-normal text-[#94a3b8]">/hr</span>
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onFeedbackLocation?.({ id: loc.id, name: loc.name });
                    }}
                    title={`Give feedback for ${loc.name}`}
                    aria-label={`Give feedback for ${loc.name}`}
                    className="inline-flex items-center gap-1 rounded-md border border-[#2e323c] px-1.5 py-1 text-[10px] font-medium text-[#94a3b8] hover:border-[#e07a5f]/60 hover:text-[#e07a5f] transition-colors cursor-pointer"
                  >
                    <MessageSquare className="w-3 h-3" />
                    Feedback
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onReportLocation?.({ id: loc.id, name: loc.name });
                    }}
                    title={`Report ${loc.name}`}
                    aria-label={`Report ${loc.name}`}
                    className="p-1.5 rounded-md text-[#94a3b8] hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Clean Occupancy Capacity Bar */}
              <div className="mt-2.5 space-y-1.5">
                <div className="h-1.5 w-full rounded-full bg-[#262932]/90 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${getCapacityBarColor(
                      loc
                    )}`}
                    style={{ width: `${Math.max(freeRatio, loc.availableSlots > 0 ? 8 : 0)}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`font-medium tabular-nums ${availabilityColorClass(loc)}`}>
                      {availabilityText(loc)}
                    </span>
                    <span className="text-[#64748b]" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-[#94a3b8] truncate">{loc.openingHours}</span>
                  </div>
                  {loc.distanceKm !== null && (
                    <span className="font-mono text-[11px] text-[#cbd5e1] tabular-nums shrink-0">
                      {loc.distanceKm} km
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-1.5 text-[11px] text-[#64748b]">
                {loc.supportedVehicleTypes.map((v) => v.toUpperCase()).join(' / ')}
                {loc.isDemoData ? ' · Demo Dataset' : ''}
              </div>

              {/* Inline Quick Actions for Selected Card */}
              {isSelected && (
                <div className="mt-3 pt-3 border-t border-[#262932]/80 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectFacility(loc, true);
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-[#2e323c] bg-[#151820] hover:border-[#e07a5f]/70 hover:text-[#e07a5f] py-2 px-2.5 text-xs font-semibold text-[#cbd5e1] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    Directions
                  </button>
                  <button
                    type="button"
                    disabled={loc.status !== 'active'}
                    onClick={(e) => {
                      e.stopPropagation();
                      setBookingLocation(loc);
                    }}
                    className="rounded-lg bg-[#f28c6b] hover:bg-[#e07a5f] disabled:bg-[#262932] disabled:text-[#94a3b8] py-2 px-2.5 text-xs font-bold text-[#090a0d] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {loc.status === 'active' ? 'Book Slot' : 'Unavailable'}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <APIProvider
      apiKey={apiKey}
      language="en"
      region="US"
      onError={(err) => {
        console.error('Google Maps APIProvider load error:', err);
        setMapsRuntimeError(
          'Unable to load Google Maps JavaScript API. Check network connectivity and VITE_GOOGLE_MAPS_API_KEY referrer restrictions.'
        );
      }}
    >
      <div className="relative flex-1 flex flex-col h-[calc(100dvh-108px)] md:h-[calc(100dvh-57px)] overflow-hidden bg-[#090a0d]">
        {/* Desktop compact search bar: the interactive map is the primary view. */}
        <div className="hidden lg:flex items-center gap-2 border-b border-[#262932] bg-[#13151b] px-4 py-2.5 z-40 shrink-0">
          <div className="w-[340px] shrink-0">
            <DestinationSearchInput
              origin={userLocation}
              value={searchText}
              onChange={(val) => {
                setSearchText(val);
                if (!val) setDestinationPin(null);
              }}
              onDestinationResolved={(dest) => {
                setDestinationPin(dest);
                setPanTarget({ center: { lat: dest.lat, lng: dest.lng }, zoom: 14 });
              }}
              onClearDestination={() => setDestinationPin(null)}
            />
          </div>
          <button
            type="button"
            onClick={handleRequestGeolocation}
            disabled={locating}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-[#262932] bg-[#13151b] px-3 py-2 text-xs font-medium text-[#e07a5f] hover:border-[#e07a5f]/70 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {locating ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Crosshair className="w-3.5 h-3.5" />
            )}
            <span>{locating ? 'Locating...' : 'Near Me'}</span>
          </button>
          <button
            type="button"
            onClick={() => setFitTrigger([...locations])}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-[#262932] bg-[#13151b] px-3 py-2 text-xs font-medium text-[#f8fafc] hover:border-[#e07a5f]/70 hover:text-[#e07a5f] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Show All Pins</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowFilters(true);
              setDrawerOpen(true);
            }}
            className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              activeFilterCount > 0
                ? 'bg-[#e07a5f]/14 border-[#e07a5f]/60 text-[#e07a5f]'
                : 'bg-[#13151b] border-[#262932] text-[#f8fafc] hover:border-[#3a3f4b]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{activeFilterCount > 0 ? `Filters (${activeFilterCount})` : 'Filters'}</span>
          </button>
          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-[#262932] bg-[#13151b] px-3 py-2 text-xs font-medium text-[#f8fafc] hover:border-[#e07a5f]/70 hover:text-[#e07a5f] transition-colors cursor-pointer whitespace-nowrap"
          >
            <List className="w-3.5 h-3.5" />
            <span>Facilities ({locations.length})</span>
          </button>
          <span className="ml-auto text-xs text-[#94a3b8] tabular-nums">
            {loading ? 'Loading facilities...' : `${locations.length} facilities · ${totalOpenSlots} open slots`}
          </span>
        </div>

        {/* Mobile Floating Search Header */}
        <div className="lg:hidden absolute top-3 left-3 right-3 z-30 bg-[#13151b]/95 backdrop-blur-md rounded-xl border border-[#262932] p-2.5 shadow-xl">
          <DestinationSearchInput
            origin={userLocation}
            value={searchText}
            onChange={(val) => {
              setSearchText(val);
              if (!val) setDestinationPin(null);
            }}
            onDestinationResolved={(dest) => {
              setDestinationPin(dest);
              setPanTarget({ center: { lat: dest.lat, lng: dest.lng }, zoom: 14 });
            }}
            onClearDestination={() => setDestinationPin(null)}
          />
        </div>

        {/* Main Interactive Google Map Viewport */}
        <div className="relative flex-1 w-full h-full min-h-[360px]">
          <GoogleMap
            defaultCenter={DEFAULT_MAP_CENTER}
            defaultZoom={14}
            mapId={mapId}
            colorScheme="DARK"
            gestureHandling="greedy"
            disableDefaultUI={true}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            className="w-full h-full"
          >
            <MapViewportController
              targetCenter={panTarget?.center || null}
              targetZoom={panTarget?.zoom}
              fitLocations={fitTrigger}
            />

            <ClusteredParkingMarkers
              locations={locations}
              selectedLocationId={selectedLocation?.id ?? null}
              onSelectLocation={(loc) => {
                handleSelectFacility(loc);
                // Clicking a pin opens the booking popup right away.
                if (loc.status === 'active') setBookingLocation(loc);
              }}
            />

            {/* User Current Location Marker */}
            {userLocation && (
              <AdvancedMarker position={userLocation} title="Your current location" zIndex={1200}>
                <div className="w-4 h-4 rounded-full bg-[#e07a5f] border-2 border-white shadow-[0_0_16px_rgba(242, 140, 107,0.9)]" />
              </AdvancedMarker>
            )}

            {/* Destination Search Pin */}
            {destinationPin && (
              <AdvancedMarker
                position={{ lat: destinationPin.lat, lng: destinationPin.lng }}
                title={destinationPin.label}
                zIndex={1150}
              >
                <div className="rounded-md bg-[#1a1e28] text-[#f8fafc] px-2.5 py-1 text-xs font-semibold shadow-lg border border-[#e07a5f]">
                  Destination
                </div>
              </AdvancedMarker>
            )}

            <RouteLayer
              origin={routeOrigin}
              destination={routeDestination}
              travelMode={travelMode}
              selectedRouteIndex={selectedRouteIndex}
              onRoutesComputed={(routes, err) => {
                setRouteAlternatives(routes);
                setRouteError(err);
              }}
              onRouteLoadingChange={setRouteLoading}
              onSelectRouteIndex={setSelectedRouteIndex}
            />

            <CustomMapControls
              onLocateUser={handleRequestGeolocation}
              locating={locating}
              onResetBounds={() => setFitTrigger([...locations])}
            />
          </GoogleMap>

          {/* Desktop collapsible facilities drawer: the side list no longer shrinks the map. */}
          <aside
            className={`hidden lg:flex absolute left-0 top-0 bottom-0 z-40 w-[380px] max-w-[85vw] flex-col border-r border-[#262932] bg-[#13151b] shadow-2xl transition-transform duration-200 ${
              drawerOpen ? 'translate-x-0' : '-translate-x-full pointer-events-none'
            }`}
            aria-hidden={!drawerOpen}
          >
            <div className="flex items-center justify-between border-b border-[#262932] px-4 py-3 shrink-0">
              <span className="text-sm font-semibold text-white">Parking facilities</span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 rounded-md text-[#94a3b8] hover:text-white hover:bg-[#262932] transition-colors cursor-pointer"
                aria-label="Close facilities list"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0">{sidebarContent}</div>
          </aside>

          {/* Compact Top-Left Map Availability Legend */}
          <div className="hidden md:flex items-center gap-4 absolute top-4 left-4 z-20 rounded-lg bg-[#151820]/92 backdrop-blur-md border border-[#262932]/90 px-3.5 py-2 text-xs text-[#cbd5e1] shadow-lg">
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#f28c6b]" />
              Available
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-400" />
              Limited
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-rose-500" />
              Full
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[#64748b]" />
              Maintenance
            </span>
          </div>

          {mapsRuntimeError && (
            <div className="absolute top-16 lg:top-14 left-4 right-16 max-w-md z-30 rounded-xl bg-rose-950/90 backdrop-blur-md border border-rose-500/45 px-3.5 py-2.5 text-xs text-rose-100 shadow-xl flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="flex-1">{mapsRuntimeError}</div>
              <button
                type="button"
                onClick={() => setMapsRuntimeError(null)}
                className="text-rose-300 hover:text-white shrink-0 cursor-pointer"
                aria-label="Dismiss Google Maps alert"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Selected Parking Facility Details & Routing Panel */}
          <AnimatePresence mode="wait">
            {selectedLocation && (
              <motion.div
                key={selectedLocation.id}
                initial={reducedMotion ? false : { opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={
                  reducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: 12, transition: { duration: 0.14, ease: [0.22, 1, 0.36, 1] } }
                }
                transition={
                  reducedMotion
                    ? { duration: 0 }
                    : { duration: 0.26, ease: [0.22, 1, 0.36, 1] }
                }
                className="absolute left-3 right-3 bottom-14 lg:left-auto lg:right-4 lg:bottom-4 lg:w-[400px] z-30 rounded-2xl bg-gradient-to-b from-[#171a22]/96 to-[#111319]/98 backdrop-blur-md border border-[rgba(224,122,95,0.28)] shadow-[0_22px_50px_rgba(0,0,0,0.62),0_0_24px_rgba(224,122,95,0.12)] overflow-hidden max-h-[calc(100vh-110px)] flex flex-col"
              >
              <div className="p-4 border-b border-[#262932] flex items-start justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  <div className="text-[11px] text-[#e07a5f] font-mono">
                    {selectedLocation.code} · {selectedLocation.isDemoData ? 'Demo Facility' : 'Verified'}
                  </div>
                  <h3 className="text-base font-bold text-white mt-0.5 leading-snug truncate">
                    {selectedLocation.name}
                  </h3>
                  <p className="text-xs text-[#94a3b8] truncate mt-0.5">{selectedLocation.address}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onFeedbackLocation?.({
                        id: selectedLocation.id,
                        name: selectedLocation.name,
                      })
                    }
                    title={`Give feedback for ${selectedLocation.name}`}
                    aria-label={`Give feedback for ${selectedLocation.name}`}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#2e323c] px-2 py-1 text-[11px] font-medium text-[#94a3b8] hover:border-[#e07a5f]/60 hover:text-[#e07a5f] transition-colors cursor-pointer"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    Feedback
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onReportLocation?.({
                        id: selectedLocation.id,
                        name: selectedLocation.name,
                      })
                    }
                    title={`Report ${selectedLocation.name}`}
                    aria-label={`Report ${selectedLocation.name}`}
                    className="p-1.5 rounded-md text-[#94a3b8] hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
                  >
                    <Flag className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedLocation(null);
                      setDirectionsActive(false);
                    }}
                    className="p-1.5 rounded-md text-[#94a3b8] hover:text-white hover:bg-[#262932] transition-colors cursor-pointer"
                    aria-label="Close facility panel"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-4 space-y-4 overflow-y-auto flex-1 min-h-0">
                {/* Key Stats Row */}
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="rounded-lg bg-[#13151b] border border-[#262932] p-2.5">
                    <div
                      className={`font-mono text-lg font-bold tabular-nums ${availabilityColorClass(
                        selectedLocation
                      )}`}
                    >
                      <RollingNumber value={selectedLocation.availableSlots} />
                      <span className="text-xs text-[#64748b]">
                        /<RollingNumber value={selectedLocation.totalSlots} />
                      </span>
                    </div>
                    <div className="text-[11px] text-[#94a3b8] mt-0.5">Slots Free</div>
                  </div>
                  <div className="rounded-lg bg-[#13151b] border border-[#262932] p-2.5">
                    <div className="font-mono text-lg font-bold text-white tabular-nums">
                      {formatCurrency(selectedLocation.hourlyRateCents, selectedLocation.currency)}
                    </div>
                    <div className="text-[11px] text-[#94a3b8] mt-0.5">Per Hour</div>
                  </div>
                  <div className="rounded-lg bg-[#13151b] border border-[#262932] p-2.5">
                    <div className="font-mono text-sm font-semibold text-[#f8fafc] tabular-nums mt-1">
                      {activeRouteSummary
                        ? formatDistance(activeRouteSummary.distanceMeters)
                        : selectedLocation.distanceKm !== null
                          ? `${selectedLocation.distanceKm} km`
                          : '—'}
                    </div>
                    <div className="text-[11px] text-[#94a3b8] mt-1">
                      {activeRouteSummary
                        ? formatDurationMillis(activeRouteSummary.durationMillis)
                        : 'Distance'}
                    </div>
                  </div>
                </div>

                {/* Compact Facility Details */}
                <div className="flex items-center justify-between text-xs text-[#cbd5e1] border-t border-[#262932]/80 pt-3">
                  <span className="text-[#94a3b8] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#64748b]" />
                    {selectedLocation.openingHours}
                  </span>
                  <span className="text-[#94a3b8]">
                    {selectedLocation.supportedVehicleTypes.map((v) => v.toUpperCase()).join(' · ')}
                  </span>
                </div>

                {/* Directions / Routes API Drawer */}
                {directionsActive && (
                  <div className="rounded-lg bg-[#151820] border border-[#262932] p-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#e07a5f] flex items-center gap-1.5">
                        <RouteIcon className="w-3.5 h-3.5" />
                        Route Preview (Google Routes API)
                      </span>
                      <button
                        type="button"
                        onClick={() => setDirectionsActive(false)}
                        className="text-[11px] text-[#94a3b8] hover:text-white cursor-pointer"
                      >
                        Hide
                      </button>
                    </div>

                    {/* Travel Mode Selector */}
                    <div className="grid grid-cols-4 gap-1 bg-[#13151b] p-1 rounded-lg">
                      {(
                        [
                          { id: 'DRIVING', label: 'Drive', icon: Car },
                          { id: 'WALKING', label: 'Walk', icon: Footprints },
                          { id: 'BICYCLING', label: 'Cycle', icon: Bike },
                          { id: 'TWO_WHEELER', label: '2-Wheel', icon: Navigation },
                        ] as const
                      ).map((mode) => {
                        const Icon = mode.icon;
                        const active = travelMode === mode.id;
                        return (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() => setTravelMode(mode.id)}
                            className={`flex items-center justify-center gap-1 py-1.5 px-1 rounded text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-[#f28c6b] text-[#090a0d] font-semibold'
                                : 'text-[#94a3b8] hover:text-white'
                            }`}
                          >
                            <Icon className="w-3 h-3" />
                            <span>{mode.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {!routeOrigin && (
                      <div className="rounded-md bg-amber-500/10 border border-amber-500/30 p-2.5 text-xs text-amber-200 space-y-2">
                        <p>
                          Origin coordinates are needed to calculate a live route. Grant location
                          access or search a starting address above.
                        </p>
                        <button
                          type="button"
                          onClick={handleRequestGeolocation}
                          className="rounded bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 px-2.5 py-1 text-amber-100 font-medium cursor-pointer"
                        >
                          Share Current Location
                        </button>
                      </div>
                    )}

                    {routeLoading && (
                      <div className="text-xs text-[#e07a5f] py-1">Calculating route options...</div>
                    )}

                    {routeError && (
                      <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-md p-2">
                        {routeError}
                      </div>
                    )}

                    {routeAlternatives.length > 0 && (
                      <div className="space-y-1.5">
                        {routeAlternatives.map((alt) => (
                          <button
                            key={alt.index}
                            type="button"
                            onClick={() => setSelectedRouteIndex(alt.index)}
                            className={`w-full flex items-center justify-between rounded-md px-2.5 py-2 text-xs border transition-colors cursor-pointer ${
                              selectedRouteIndex === alt.index
                                ? 'bg-[#f28c6b]/15 border-[#f28c6b]/60 text-white'
                                : 'bg-[#151820] border-[#262932] text-[#cbd5e1] hover:border-[#2e323c]'
                            }`}
                          >
                            <span className="font-medium">{alt.label}</span>
                            <span className="font-mono tabular-nums text-[#e07a5f]">
                              {formatDurationMillis(alt.durationMillis)} ·{' '}
                              {formatDistance(alt.distanceMeters)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="pt-1 border-t border-[#262932]/80 space-y-1.5">
                      <a
                        href={buildGoogleMapsNavigationUrl({
                          destinationLat: selectedLocation.latitude,
                          destinationLng: selectedLocation.longitude,
                          originLat: routeOrigin?.lat,
                          originLng: routeOrigin?.lng,
                          travelMode,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#1a1e28] hover:bg-[#202430] border border-[#2e323c] px-3 py-2 text-xs font-medium text-[#e07a5f] transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open Turn-by-Turn Navigation in Google Maps
                      </a>
                    </div>
                  </div>
                )}

              </div>

              {/* Pinned action bar: always visible at the bottom of the card */}
              <div className="p-4 border-t border-[#262932] shrink-0">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleStartDirections}
                    className={`min-h-[42px] flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold slotix-transition slotix-press cursor-pointer whitespace-nowrap ${
                      directionsActive
                        ? 'bg-[#e07a5f]/15 border-[#e07a5f] text-[#e07a5f]'
                        : 'border-[#2e323c] bg-[#1a1e28] hover:border-[#e07a5f]/60 hover:text-[#e07a5f] text-[#f8fafc]'
                    }`}
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    {directionsActive ? 'Hide Route' : 'Route Preview'}
                  </button>
                  <button
                    type="button"
                    disabled={selectedLocation.status !== 'active'}
                    onClick={() => setBookingLocation(selectedLocation)}
                    className="min-h-[42px] flex items-center justify-center gap-1.5 rounded-xl bg-[#e07a5f] hover:bg-[#f28c6b] disabled:bg-[#1a1e28] disabled:text-[#94a3b8] px-3 py-2.5 text-xs font-bold text-[#090a0d] slotix-transition slotix-press cursor-pointer whitespace-nowrap"
                  >
                    {selectedLocation.status === 'active' ? 'Book Slot' : 'Unavailable'}
                  </button>
                </div>
              </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Mobile & Tablet Expandable Results Bottom Sheet (clears mobile bottom bar cleanly) */}
          <div className="lg:hidden fixed inset-x-0 bottom-14 md:bottom-0 z-20 bg-[#13151b] border-t border-[#262932] rounded-t-2xl shadow-2xl">
            <button
              type="button"
              onClick={() => setMobileSheetOpen((v) => !v)}
              className="w-full min-h-[44px] flex items-center justify-between px-4 py-3 text-xs font-semibold text-[#f8fafc] cursor-pointer"
            >
              <span>
                {locations.length} Facilities · {totalOpenSlots} Open Slots
              </span>
              {mobileSheetOpen ? (
                <ChevronDown className="w-4 h-4 text-[#e07a5f]" />
              ) : (
                <ChevronUp className="w-4 h-4 text-[#e07a5f]" />
              )}
            </button>
            {mobileSheetOpen && <div className="h-[52vh] overflow-y-auto">{sidebarContent}</div>}
          </div>
        </div>
      </div>

      <AnimatePresence>
      {bookingLocation && (
        <BookingModal
          location={bookingLocation}
          onClose={() => {
            setBookingLocation(null);
            void fetchLocations();
          }}
          onCompleted={() => void fetchLocations()}
          onFeedback={() => {
            const target = bookingLocation;
            setBookingLocation(null);
            onFeedbackLocation?.({ id: target.id, name: target.name });
          }}
          onReport={() => {
            const target = bookingLocation;
            setBookingLocation(null);
            onReportLocation?.({ id: target.id, name: target.name });
          }}
        />
      )}
      </AnimatePresence>
    </APIProvider>
  );
}
