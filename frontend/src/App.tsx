import { AppRouterShell, type AppRouterShellProps } from './router';

export function App({ router, history, queryClient }: AppRouterShellProps = {}) {
  return (
    <AppRouterShell
      router={router}
      history={history}
      queryClient={queryClient}
    />
  );
}

export default App;
