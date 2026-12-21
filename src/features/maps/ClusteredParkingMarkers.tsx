import { useCallback, useEffect, useMemo, useRef } from 'react';
import { AdvancedMarker, useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { MarkerClusterer, type Marker } from '@googlemaps/markerclusterer';
import { ParkingLocation } from '../../types/slotix';

interface ClusteredParkingMarkersProps {
  locations: ParkingLocation[];
  selectedLocationId: number | null;
  onSelectLocation: (location: ParkingLocation) => void;
}

function getMarkerPalette(loc: ParkingLocation, isSelected: boolean) {
  if (isSelected) {
    return {
      bg: 'bg-[#e07a5f]',
      border: 'border-white',
      countText: 'text-[#090a0d]',
      rateText: 'text-[#090a0d]',
      accentBar: 'bg-[#090a0d]/35',
      pointer: 'bg-[#e07a5f]',
      ring: 'ring-4 ring-[#e07a5f]/40 ring-offset-2 ring-offset-[#090a0d] shadow-[0_0_24px_rgba(242,140,107,0.48)]',
    };
  }
  const resolvedState =
    loc.availabilityState === 'unavailable'
      ? 'unavailable'
      : loc.availableSlots <= 0
        ? 'full'
        : loc.availabilityState;
  switch (resolvedState) {
    case 'available':
      return {
        bg: 'bg-[#13151b]/96',
        border: 'border-[#f28c6b]/90',
        countText: 'text-[#f28c6b]',
        rateText: 'text-[#f8fafc]',
        accentBar: 'bg-emerald-400',
        pointer: 'bg-[#f28c6b]',
        ring: 'shadow-[0_6px_18px_rgba(0,0,0,0.55)]',
      };
    case 'limited':
      return {
        bg: 'bg-[#1a1e28]/96',
        border: 'border-amber-400/90',
        countText: 'text-amber-300',
        rateText: 'text-[#f8fafc]',
        accentBar: 'bg-amber-400',
        pointer: 'bg-amber-400',
        ring: 'shadow-[0_6px_18px_rgba(0,0,0,0.55)]',
      };
    case 'full':
      return {
        bg: 'bg-[#1c1116]/96',
        border: 'border-rose-500/75',
        countText: 'text-rose-300',
        rateText: 'text-[#94a3b8]',
        accentBar: 'bg-rose-500/80',
        pointer: 'bg-rose-500/80',
        ring: 'shadow-[0_4px_12px_rgba(0,0,0,0.45)]',
      };
    default:
      return {
        bg: 'bg-[#171a21]/96',
        border: 'border-[#64748b]/80',
        countText: 'text-[#94a3b8]',
        rateText: 'text-[#94a3b8]',
        accentBar: 'bg-[#64748b]',
        pointer: 'bg-[#64748b]',
        ring: 'shadow-[0_6px_18px_rgba(0,0,0,0.5)]',
      };
  }
}

export function ClusteredParkingMarkers({
  locations,
  selectedLocationId,
  onSelectLocation,
}: ClusteredParkingMarkersProps) {
  const map = useMap();
  const markerLib = useMapsLibrary('marker');
  const markersRef = useRef<Record<number, Marker>>({});

  const clusterer = useMemo(() => {
    if (!map) return null;
    const AdvMarker =
      markerLib?.AdvancedMarkerElement || google?.maps?.marker?.AdvancedMarkerElement;
    return new MarkerClusterer({
      map,
      renderer: {
        render: ({ count, position }) => {
          const el = document.createElement('div');
          el.className =
            'flex items-center justify-center w-11 h-11 rounded-full bg-[#13151b] text-[#e07a5f] font-mono font-bold text-xs border-2 border-[#e07a5f] ring-4 ring-[#e07a5f]/20 shadow-xl cursor-pointer';
          el.textContent = String(count);
          if (AdvMarker) {
            return new AdvMarker({
              position,
              content: el,
              zIndex: 500 + count,
            });
          }
          return new google.maps.Marker({
            position,
            label: { text: String(count), color: '#f28c6b', fontWeight: 'bold' },
            zIndex: 500 + count,
          });
        },
      },
    });
  }, [map, markerLib]);

  const syncClusterer = useCallback(() => {
    if (!clusterer) return;
    clusterer.clearMarkers();
    clusterer.addMarkers(Object.values(markersRef.current));
  }, [clusterer]);

  // Store marker refs without re-clustering on every single ref callback; batch sync in useEffect below.
  const setMarkerRef = useCallback((marker: Marker | null, id: number) => {
    if (marker) {
      markersRef.current[id] = marker;
    } else {
      delete markersRef.current[id];
    }
  }, []);

  useEffect(() => {
    syncClusterer();
  }, [locations, syncClusterer]);

  useEffect(() => {
    return () => {
      clusterer?.clearMarkers();
    };
  }, [clusterer]);

  return (
    <>
      {locations.map((loc) => {
        const isSelected = loc.id === selectedLocationId;
        const isUnavailable = loc.availabilityState === 'unavailable';
        const hasLiveAvailability = !isUnavailable && loc.availableSlots > 0;
        const palette = getMarkerPalette(loc, isSelected);
        const rateLabel = `₹${(loc.hourlyRateCents / 100).toFixed(2)}`;
        const statusShort = isUnavailable
          ? 'MAINT'
          : loc.availableSlots <= 0 || loc.availabilityState === 'full'
            ? 'FULL'
            : `${loc.availableSlots} free`;

        return (
          <AdvancedMarker
            key={loc.id}
            position={{ lat: loc.latitude, lng: loc.longitude }}
            title={`${loc.name} — ${statusShort} (${rateLabel}/hr)`}
            zIndex={isSelected ? 1000 : 100}
            ref={(marker) => setMarkerRef(marker, loc.id)}
            onClick={() => onSelectLocation(loc)}
          >
            <div
              className={`relative flex flex-col items-center cursor-pointer transition-transform duration-150 ${
                isSelected ? 'scale-[1.12]' : 'hover:scale-105'
              }`}
            >
              {hasLiveAvailability && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 -z-10 flex items-center justify-center"
                >
                  <span
                    className={`slotix-map-pin-ripple ${
                      isSelected
                        ? 'is-selected'
                        : loc.availabilityState === 'available'
                          ? 'is-available'
                          : ''
                    }`}
                  />
                </span>
              )}
              <div
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 ${palette.bg} ${palette.border} ${palette.ring}`}
              >
                <span className={`w-1.5 h-3 rounded-full shrink-0 ${palette.accentBar}`} />
                <span className={`font-mono text-[11px] font-bold tabular-nums ${palette.countText}`}>
                  {statusShort}
                </span>
                <span
                  className={`text-[10px] font-mono font-semibold tabular-nums ${palette.rateText}`}
                >
                  {rateLabel}
                </span>
              </div>
              <div className={`w-2 h-2 rotate-45 -mt-1 ${palette.pointer}`} />
            </div>
          </AdvancedMarker>
        );
      })}
    </>
  );
}
