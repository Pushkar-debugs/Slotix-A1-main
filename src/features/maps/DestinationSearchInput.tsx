import React, { useCallback, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { Loader2, MapPin, Search, X } from 'lucide-react';
import { useAutocompleteSuggestions } from './useAutocompleteSuggestions';
import { apiRequest } from '../../services/api';
import { HighlightMatch, VoiceSearchButton } from '../../components/SearchMotion';

interface DestinationSearchInputProps {
  origin?: { lat: number; lng: number } | null;
  value: string;
  onChange: (value: string) => void;
  onDestinationResolved: (dest: { label: string; lat: number; lng: number }) => void;
  onClearDestination: () => void;
}

export function DestinationSearchInput({
  origin,
  value,
  onChange,
  onDestinationResolved,
  onClearDestination,
}: DestinationSearchInputProps) {
  const placesLib = useMapsLibrary('places');
  const geocodingLib = useMapsLibrary('geocoding');
  const [focused, setFocused] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const reducedMotion = useReducedMotion();

  const { suggestions, isLoading, error, retry, resetSession } = useAutocompleteSuggestions(
    value,
    origin
  );

  const handleSelectSuggestion = useCallback(
    async (suggestion: google.maps.places.AutocompleteSuggestion) => {
      if (!placesLib || !suggestion.placePrediction) return;
      const place = suggestion.placePrediction.toPlace();
      setGeoError(null);
      try {
        await place.fetchFields({
          fields: ['displayName', 'formattedAddress', 'location'],
        });
        if (place.location) {
          const lat = place.location.lat();
          const lng = place.location.lng();
          const label = place.displayName || place.formattedAddress || value;
          onChange(label);
          onDestinationResolved({ label, lat, lng });
          resetSession();
          setFocused(false);
        }
      } catch (err) {
        console.error('Place fetchFields error:', err);
        setGeoError('Unable to load selected place coordinates.');
      }
    },
    [placesLib, value, onChange, onDestinationResolved, resetSession]
  );

  // Manual address search using browser Geocoding JS library first (referrer-restricted key),
  // falling back to server proxy only if JS Geocoder is not yet initialized.
  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (trimmed.length < 2) return;
    setGeocoding(true);
    setGeoError(null);
    try {
      if (geocodingLib?.Geocoder) {
        const geocoder = new geocodingLib.Geocoder();
        const geoRes = await geocoder.geocode({ address: trimmed });
        const top = geoRes.results?.[0];
        if (!top?.geometry?.location) {
          throw new Error('No matching destination found. Try a street address or landmark.');
        }
        const label = top.formatted_address || trimmed;
        const lat = top.geometry.location.lat();
        const lng = top.geometry.location.lng();
        onChange(label);
        onDestinationResolved({ label, lat, lng });
        resetSession();
        setFocused(false);
        return;
      }

      const res = await apiRequest<{ formattedAddress: string; lat: number; lng: number }>(
        `/api/geocode?address=${encodeURIComponent(trimmed)}`,
        { auth: false }
      );
      onChange(res.formattedAddress);
      onDestinationResolved({ label: res.formattedAddress, lat: res.lat, lng: res.lng });
      resetSession();
      setFocused(false);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Address not found.';
      if (rawMsg.includes('ZERO_RESULTS')) {
        setGeoError('No matching destination found. Try a street address or city.');
      } else if (rawMsg.includes('OVER_QUERY_LIMIT')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        setGeoError('Google Maps quota exceeded. Please try again later.');
      } else {
        setGeoError(rawMsg);
      }
    } finally {
      setGeocoding(false);
    }
  };

  return (
    <div className="relative">
      <motion.form
        onSubmit={handleManualSubmit}
        animate={{
          boxShadow: focused
            ? '0 0 0 1px rgba(224,122,95,0.45), 0 0 24px -12px rgba(224,122,95,0.65)'
            : '0 0 0 1px rgba(0,0,0,0)',
        }}
        transition={{ duration: reducedMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
        className="relative flex items-center rounded-lg"
      >
        <Search
          className={`w-4 h-4 absolute left-3 pointer-events-none transition-colors duration-150 ${
            focused ? 'text-[#f28c6b]' : 'text-[#94a3b8]'
          }`}
        />
        <input
          ref={inputRef}
          type="text"
          value={value}
          onFocus={() => setFocused(true)}
          onBlur={() => window.setTimeout(() => setFocused(false), 180)}
          onChange={(e) => {
            setGeoError(null);
            onChange(e.target.value);
          }}
          placeholder="Search destination, street, or parking name..."
          className={`w-full rounded-lg bg-[#13151b] border pl-9 pr-[92px] py-2.5 text-sm text-[#f8fafc] caret-[#e07a5f] placeholder:text-[#64748b] focus:outline-none transition-colors ${
            focused ? 'border-[#e07a5f]' : 'border-[#2e323c]/80'
          }`}
        />
        <div className="absolute right-2 flex items-center gap-1.5">
          <AnimatePresence initial={false}>
            {(isLoading || geocoding) && (
              <motion.span
                key="dest-loading"
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                transition={{ duration: reducedMotion ? 0 : 0.14 }}
                className="inline-flex"
              >
                <Loader2 className="w-4 h-4 text-[#e07a5f] animate-spin" />
              </motion.span>
            )}
          </AnimatePresence>
          <VoiceSearchButton
            onResult={(text) => {
              setGeoError(null);
              onChange(text);
              inputRef.current?.focus();
            }}
          />
          <AnimatePresence initial={false}>
            {value && (
              <motion.button
                key="dest-clear"
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                initial={reducedMotion ? false : { opacity: 0, x: 8, scale: 0.9 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: 8, scale: 0.9 }}
                transition={{ duration: reducedMotion ? 0 : 0.15, ease: [0.22, 1, 0.36, 1] }}
                onClick={() => {
                  onChange('');
                  resetSession();
                  setGeoError(null);
                  onClearDestination();
                  inputRef.current?.focus();
                }}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#94a3b8] hover:text-[#f8fafc] transition-colors cursor-pointer"
                aria-label="Clear search"
                title="Clear search"
              >
                <X className="w-4 h-4" />
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </motion.form>

      <AnimatePresence initial={false}>
        {focused && (isLoading || suggestions.length > 0) && (
          <motion.ul
            initial={reducedMotion ? false : { opacity: 0, y: -6, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.99 }}
            transition={{ duration: reducedMotion ? 0 : 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="obs-scroll absolute left-0 right-0 mt-1.5 z-40 rounded-xl border border-[#E07A5F]/25 bg-[#0D0F14]/95 shadow-[0_24px_60px_rgba(0,0,0,0.68)] backdrop-blur-xl overflow-hidden divide-y divide-white/[0.06] max-h-60 overflow-y-auto"
          >
            {isLoading
              ? [0, 1, 2].map((row) => (
                  <li key={`dest-skeleton-${row}`} className="px-3 py-2.5" aria-hidden="true">
                    <div className="slotix-search-skeleton h-4 rounded-md" />
                  </li>
                ))
              : suggestions.map((suggestion, index) => {
                  const pred = suggestion.placePrediction;
                  if (!pred) return null;
                  return (
                    <motion.li
                      key={pred.placeId || pred.text.text}
                      initial={reducedMotion ? false : { opacity: 0, y: 5 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: reducedMotion ? 0 : 0.16,
                        delay: reducedMotion ? 0 : Math.min(index, 8) * 0.035,
                        ease: [0.22, 1, 0.36, 1],
                      }}
                    >
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => void handleSelectSuggestion(suggestion)}
                        className="w-full flex items-start gap-2.5 px-3 py-2.5 text-left text-xs text-[#cbd5e1] hover:bg-[#262932]/80 transition-colors"
                      >
                        <MapPin className="w-3.5 h-3.5 text-[#e07a5f] shrink-0 mt-0.5" />
                        <span className="truncate">
                          <HighlightMatch text={pred.text.text} query={value} />
                        </span>
                      </button>
                    </motion.li>
                  );
                })}
          </motion.ul>
        )}
      </AnimatePresence>

      {(error || geoError) && (
        <div className="mt-1.5 flex items-center justify-between text-xs text-amber-300">
          <span>{geoError || 'Place suggestions temporarily unavailable. Press Enter to geocode.'}</span>
          {error && (
            <button type="button" onClick={retry} className="underline text-[#e07a5f] ml-2">
              Retry
            </button>
          )}
        </div>
      )}
    </div>
  );
}
