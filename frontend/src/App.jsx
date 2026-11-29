import React, { lazy } from 'react';
import { AppRouterShell, registerCollectionViews } from './router';
import './App.css';

const TaskControlBoardPage = lazy(
  () => import('./features/taskControl/board/TaskControlBoardPage'),
);
const TaskControlWizard = lazy(
  () => import('./features/taskControl/wizard/TaskControlWizard'),
);

registerCollectionViews({
  Board: TaskControlBoardPage,
  Wizard: TaskControlWizard,
});

function App({ router, history, queryClient } = {}) {
  return (
    <AppRouterShell
      router={router}
      history={history}
      queryClient={queryClient}
    />
  );
}

export default App;
