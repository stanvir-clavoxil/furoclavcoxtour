import { useEffect, useState } from 'react';
import { DEFAULT_ASSETS, DEFAULT_SETTINGS } from '../config';
import { loadPublicSettings } from '../services/settingsService';

const initial = { ...DEFAULT_SETTINGS, assets: { ...DEFAULT_ASSETS }, source: 'loading', serverOffsetMs: 0 };

export function useSettings() {
  const [settings, setSettings] = useState(initial);
  useEffect(() => {
    let alive = true;
    loadPublicSettings().then((s) => alive && setSettings(s));
    return () => { alive = false; };
  }, []);
  return settings;
}
