import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
  APILoadingStatus,
} from '@vis.gl/react-google-maps';
import {
  Compass,
  ExternalLink,
  MapPin,
  Navigation,
  Search,
  Share2,
} from 'lucide-react';

interface SelectedPlaceDetails {
  placeId: string;
  name: string;
  address: string;
  location: {lat: number; lng: number};
  googleMapsURI?: string;
}

interface PlaceDetailsResult {
  id?: string;
  displayName?: string;
  formattedAddress?: string;
  location?: {lat: () => number; lng: () => number} | null;
  viewport?: Parameters<NonNullable<ReturnType<typeof useMap>>['fitBounds']>[0];
  googleMapsURI?: string | null;
  fetchFields: (opts: {fields: string[]}) => Promise<void>;
}

interface AutocompleteSuggestionItem {
  placePrediction?: {
    placeId?: string;
    text: {text: string};
    toPlace: () => PlaceDetailsResult;
  };
}

interface PlacesLibraryCompat {
  AutocompleteSessionToken: new () => unknown;
  AutocompleteSuggestion: {
    fetchAutocompleteSuggestions: (req: {
      input: string;
      language?: string;
      region?: string;
      sessionToken?: unknown;
    }) => Promise<{suggestions: AutocompleteSuggestionItem[]}>;
  };
}

interface MapsViewProps {
  onSharePlaceToFeed?: (text: string) => Promise<void>;
}

const GOOGLE_MAPS_API_KEY = (
  import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''
).trim();
const DEFAULT_CENTER = {lat: 48.8566, lng: 2.3522};

function useAutocompleteSuggestions(inputString: string) {
  const placesLib = useMapsLibrary('places') as unknown as PlacesLibraryCompat | null;
  const sessionTokenRef = useRef<unknown>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);

  const [suggestions, setSuggestions] = useState<AutocompleteSuggestionItem[]>(
    [],
  );
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const trimmed = inputString.trim();

  useEffect(() => {
    if (!placesLib) return;
    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions([]);
      setError(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const {AutocompleteSessionToken, AutocompleteSuggestion} = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setIsLoading(true);
      setError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        language: 'fr',
        region: 'FR',
        sessionToken: sessionTokenRef.current,
      })
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions || []);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          setSuggestions([]);
          setIsLoading(false);
          setError(
            err instanceof Error
              ? err.message
              : 'Impossible de charger les suggestions de lieux.',
          );
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setIsLoading(false);
      }
    };
  }, [placesLib, trimmed, retryCount]);

  const retry = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setError(null);
    setRetryCount((c) => c + 1);
  }, []);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    setSuggestions([]);
    setError(null);
    setIsLoading(false);
  }, []);

  return {suggestions, isLoading, error, retry, resetSession};
}

const InteractiveMapContent: React.FC<MapsViewProps> = ({onSharePlaceToFeed}) => {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const status = useApiLoadingStatus();
  const [markerRef, marker] = useAdvancedMarkerRef();

  const [query, setQuery] = useState('');
  const [selectedPlace, setSelectedPlace] =
    useState<SelectedPlaceDetails | null>(null);
  const [userPosition, setUserPosition] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [sharedFeedback, setSharedFeedback] = useState('');

  const {suggestions, isLoading, error, retry, resetSession} =
    useAutocompleteSuggestions(query);

  const handleSelectSuggestion = async (
    suggestion: AutocompleteSuggestionItem,
  ) => {
    if (!placesLib || !suggestion.placePrediction) return;
    const place = suggestion.placePrediction.toPlace();
    try {
      await place.fetchFields({
        fields: [
          'displayName',
          'formattedAddress',
          'location',
          'viewport',
          'googleMapsURI',
        ],
      });
      if (!place.location) return;
      const lat = place.location.lat();
      const lng = place.location.lng();
      const details: SelectedPlaceDetails = {
        placeId: place.id || '',
        name: place.displayName || suggestion.placePrediction.text.text,
        address: place.formattedAddress || '',
        location: {lat, lng},
        googleMapsURI: place.googleMapsURI ?? undefined,
      };
      setSelectedPlace(details);
      setInfoOpen(true);
      setQuery('');
      resetSession();
      if (map) {
        if (place.viewport) {
          map.fitBounds(place.viewport);
        } else {
          map.panTo({lat, lng});
          map.setZoom(15);
        }
      }
    } catch (err) {
      setGeoError(
        err instanceof Error
          ? err.message
          : 'Impossible de charger les détails de ce lieu.',
      );
    }
  };

  const handleLocateMe = () => {
    setGeoError('');
    if (!navigator.geolocation) {
      setGeoError('La géolocalisation n’est pas prise en charge par votre navigateur.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {lat: pos.coords.latitude, lng: pos.coords.longitude};
        setUserPosition(coords);
        if (map) {
          map.panTo(coords);
          map.setZoom(14);
        }
      },
      () => {
        setGeoError('Position non autorisée ou indisponible.');
      },
      {enableHighAccuracy: true, timeout: 8000},
    );
  };

  const handleSharePlace = async () => {
    if (!selectedPlace || !onSharePlaceToFeed) return;
    const summary = `Lieu partagé : ${selectedPlace.name}${
      selectedPlace.address ? ` — ${selectedPlace.address}` : ''
    }${selectedPlace.googleMapsURI ? `\n${selectedPlace.googleMapsURI}` : ''}`;
    await onSharePlaceToFeed(summary);
    setSharedFeedback('Lieu publié sur votre fil d’actualité.');
  };

  if (
    status === APILoadingStatus.FAILED ||
    status === APILoadingStatus.AUTH_FAILURE
  ) {
    return (
      <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-5 text-xs text-rose-500">
        Impossible de charger Google Maps pour le moment. Vérifiez votre
        connexion réseau ou les autorisations de la clé API.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher un lieu, restaurant, quartier, ville..."
              className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
          <button
            type="button"
            onClick={handleLocateMe}
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Navigation className="h-4 w-4 wb-accent-text" />
            <span>Ma position</span>
          </button>
        </div>

        {isLoading && (
          <p className="text-[11px] text-slate-500">Recherche en cours...</p>
        )}

        {error && (
          <div className="text-xs text-rose-500 flex items-center gap-2">
            <span>{error}</span>
            <button
              type="button"
              onClick={retry}
              className="underline font-semibold"
            >
              Réessayer
            </button>
          </div>
        )}

        {geoError && <p className="text-xs text-amber-500">{geoError}</p>}
        {sharedFeedback && (
          <p className="text-xs text-emerald-500">{sharedFeedback}</p>
        )}

        {suggestions.length > 0 && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
            {suggestions.map((s) => {
              const pred = s.placePrediction;
              if (!pred) return null;
              return (
                <button
                  key={pred.placeId || pred.text.text}
                  type="button"
                  onClick={() => handleSelectSuggestion(s)}
                  className="w-full text-left px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-900 flex items-center gap-2"
                >
                  <MapPin className="h-3.5 w-3.5 wb-accent-text shrink-0" />
                  <span>{pred.text.text}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="wb-card rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950">
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={DEFAULT_CENTER}
          defaultZoom={12}
          gestureHandling="greedy"
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          style={{width: '100%', height: '480px'}}
        >
          {userPosition && (
            <AdvancedMarker position={userPosition} title="Votre position">
              <Pin
                background="#00F5FF"
                borderColor="#0F172A"
                glyphColor="#0F172A"
              />
            </AdvancedMarker>
          )}

          {selectedPlace && (
            <AdvancedMarker
              ref={markerRef}
              position={selectedPlace.location}
              title={selectedPlace.name}
              onClick={() => setInfoOpen(true)}
            >
              <Pin
                background="#F43F5E"
                borderColor="#FFFFFF"
                glyphColor="#FFFFFF"
              />
            </AdvancedMarker>
          )}

          {infoOpen && selectedPlace && marker && (
            <InfoWindow
              anchor={marker}
              maxWidth={260}
              onCloseClick={() => setInfoOpen(false)}
            >
              <div className="text-slate-900 space-y-1.5 p-1">
                <div className="font-bold text-xs">{selectedPlace.name}</div>
                {selectedPlace.address && (
                  <div className="text-[11px] text-slate-600">
                    {selectedPlace.address}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  {selectedPlace.googleMapsURI && (
                    <a
                      href={selectedPlace.googleMapsURI}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] text-cyan-700 font-semibold inline-flex items-center gap-1 underline"
                    >
                      <ExternalLink className="h-3 w-3" />
                      <span>Google Maps</span>
                    </a>
                  )}
                  {onSharePlaceToFeed && (
                    <button
                      type="button"
                      onClick={handleSharePlace}
                      className="text-[11px] text-emerald-700 font-semibold inline-flex items-center gap-1 underline"
                    >
                      <Share2 className="h-3 w-3" />
                      <span>Partager sur le fil</span>
                    </button>
                  )}
                </div>
              </div>
            </InfoWindow>
          )}
        </GoogleMap>
      </div>
    </div>
  );
};

export const MapsView: React.FC<MapsViewProps> = ({onSharePlaceToFeed}) => {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display flex items-center gap-2">
          <Compass className="h-5 w-5 wb-accent-text" />
          <span>Carte & Lieux (Google Maps)</span>
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Explorez des lieux réels autour de vous, trouvez des adresses et
          partagez vos endroits favoris sur Weshbien2.
        </p>
      </div>

      {!GOOGLE_MAPS_API_KEY ? (
        <div className="wb-card rounded-2xl bg-white dark:bg-[#0E1422] border border-slate-200 dark:border-slate-800 p-6 space-y-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Google Maps n’est pas encore activé sur cet environnement
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            La carte interactive est prête. Activez ou réessayez la
            configuration de Google Maps depuis le panneau des paramètres Google
            Maps pour afficher la carte en direct.
          </p>
        </div>
      ) : (
        <APIProvider
          apiKey={GOOGLE_MAPS_API_KEY}
          language="fr"
          region="FR"
          libraries={['places', 'marker']}
        >
          <InteractiveMapContent onSharePlaceToFeed={onSharePlaceToFeed} />
        </APIProvider>
      )}
    </div>
  );
};
