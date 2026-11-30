// Pages own controllers and state; this watcher owns their route acceptance.
export function watchRequestRoute(owner, controller, onDeparture) {
  const requestRouteHash = typeof window === 'undefined' ? null : window.location.hash;
  const ownsRoute = () => typeof window === 'undefined' || window.location.hash === requestRouteHash;
  const stopWatchingRoute = () => {
    if (typeof window !== 'undefined') window.removeEventListener('hashchange', cancelIfRouteChanged);
    controller.signal.removeEventListener('abort', stopWatchingRoute);
  };
  const cancelIfRouteChanged = () => {
    if (owner.current !== controller || ownsRoute()) return;
    owner.current = null;
    controller.abort();
    onDeparture();
  };
  if (typeof window !== 'undefined') window.addEventListener('hashchange', cancelIfRouteChanged);
  controller.signal.addEventListener('abort', stopWatchingRoute, { once: true });

  return {
    isCurrent: () => owner.current === controller && !controller.signal.aborted && ownsRoute(),
    dispose: () => {
      // Body settlement may precede the hashchange notification.
      cancelIfRouteChanged();
      stopWatchingRoute();
    },
  };
}
