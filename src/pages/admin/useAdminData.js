import { useCallback, useEffect, useState } from 'react';

// Small loader hook: { data, error, loading, reload }
export function useAdminData(loader, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(loader, deps);
  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }));
    return run().then((data) => setState({ data, error: null, loading: false }))
      .catch((e) => setState({ data: null, error: e.code || 'database', loading: false }));
  }, [run]);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}
