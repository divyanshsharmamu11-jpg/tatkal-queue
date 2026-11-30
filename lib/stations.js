// Pre-configured West Central Railway (WCR) station counter coordinates
export const STATION_COORDS = {
  KOTA: { name: 'Kota Junction', lat: 25.2226900, lng: 75.8806982, radiusMeters: 100 },
  SWM: { name: 'Sawai Madhopur Jn', lat: 26.0173, lng: 76.3551, radiusMeters: 100 },
  BTE: { name: 'Bharatpur Jn', lat: 27.2249, lng: 77.4841, radiusMeters: 100 },
  GGC: { name: 'Gangapur City', lat: 26.4718, lng: 76.7269, radiusMeters: 100 },
  BUDI: { name: 'Bundi', lat: 25.4328, lng: 75.6373, radiusMeters: 100 },
  RMA: { name: 'Ramganj Mandi', lat: 24.6486, lng: 75.9436, radiusMeters: 100 },
  JBP: { name: 'Jabalpur Jn', lat: 23.1669, lng: 79.9501, radiusMeters: 100 },
};

export const GEOFENCE_RADIUS_METERS = 100;

export function getStationLocation(stationCode, customLat = null, customLng = null) {
  const code = String(stationCode || 'KOTA').toUpperCase().trim();
  const parsedLat = Number(customLat);
  const parsedLng = Number(customLng);

  if (
    customLat !== null &&
    customLng !== null &&
    !Number.isNaN(parsedLat) &&
    !Number.isNaN(parsedLng) &&
    Math.abs(parsedLat) <= 90 &&
    Math.abs(parsedLng) <= 180 &&
    (parsedLat !== 0 || parsedLng !== 0)
  ) {
    return {
      code,
      name: (STATION_COORDS[code] && STATION_COORDS[code].name) || code + ' Station',
      lat: parsedLat,
      lng: parsedLng,
      radiusMeters: GEOFENCE_RADIUS_METERS,
    };
  }

  const preset = STATION_COORDS[code];
  if (preset) {
    return { code, ...preset };
  }

  return null;
}

// Haversine formula returning exact distance in meters between two GPS coordinates
export function getDistanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function verifyWithinGeofence({ stationCode, userLat, userLng, targetLat = null, targetLng = null }) {
  const stationLoc = getStationLocation(stationCode, targetLat, targetLng);
  if (!stationLoc) {
    // Allow unknown station codes if no coordinates are configured
    return { allowed: true, distanceMeters: 0, radiusMeters: GEOFENCE_RADIUS_METERS };
  }

  const lat = Number(userLat);
  const lng = Number(userLng);

  if (
    userLat === null ||
    userLat === undefined ||
    userLng === null ||
    userLng === undefined ||
    Number.isNaN(lat) ||
    Number.isNaN(lng)
  ) {
    return {
      allowed: false,
      error: 'Live GPS location is required. Please enable Location permission in your browser and stay within 300m of the station QR.',
    };
  }

  const distance = Math.round(getDistanceMeters(lat, lng, stationLoc.lat, stationLoc.lng));
  const allowed = distance <= stationLoc.radiusMeters;

  return {
    allowed,
    distanceMeters: distance,
    radiusMeters: stationLoc.radiusMeters,
    stationName: stationLoc.name,
    error: allowed
      ? null
      : 'You are ' + distance + 'm away from ' + stationLoc.name + ' QR counter. Move within ' + stationLoc.radiusMeters + 'm of the station QR to scan.',
  };
}
