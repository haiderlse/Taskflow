import { lazy, Suspense } from 'react';
import type { RouteObject } from 'react-router-dom';
import { Shell } from './Shell';
import { FullScreen } from './FullScreen';
import Today from '../screens/Today';
import Week from '../screens/Week';
import Inbox from '../screens/Inbox';
import AllTasks from '../screens/AllTasks';
import Portfolio from '../screens/Portfolio';
import Timeline from '../screens/Timeline';
import ProjectGantt from '../screens/ProjectGantt';
import ProjectDetail from '../screens/ProjectDetail';
import Review from '../screens/Review';
import Dashboard from '../screens/Dashboard';
import Proposals from '../screens/Proposals';
import People from '../screens/People';
import PersonDetail from '../screens/PersonDetail';
import Notes from '../screens/Notes';
import Goals from '../screens/Goals';
import Focus from '../screens/Focus';
import Shutdown from '../screens/Shutdown';
import Plan from '../screens/Plan';
import Capture from '../screens/Capture';
import NotFound from '../screens/NotFound';
import SettingsScreen from '../screens/Settings';

// Loaded only when someone types /legacy, so its bundle never rides along with the new app.
const Legacy = lazy(() => import('./Legacy'));

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <Shell />,
    children: [
      { index: true, element: <Today /> },
      { path: 'week', element: <Week /> },
      { path: 'tasks', element: <AllTasks /> },
      { path: 'inbox', element: <Inbox /> },
      { path: 'projects', element: <Portfolio /> },
      { path: 'projects/timeline', element: <Timeline /> },
      { path: 'projects/:id', element: <ProjectDetail /> },
      { path: 'projects/:id/gantt', element: <ProjectGantt /> },
      { path: 'people', element: <People /> },
      { path: 'people/:id', element: <PersonDetail /> },
      { path: 'notes', element: <Notes /> },
      { path: 'goals', element: <Goals /> },
      { path: 'review', element: <Review /> },
      { path: 'dashboard', element: <Dashboard /> },
      { path: 'proposals', element: <Proposals /> },
      { path: 'settings', element: <SettingsScreen /> },
      { path: '*', element: <NotFound /> },
    ],
  },
  {
    element: <FullScreen />,
    children: [
      { path: '/focus', element: <Focus /> },
      { path: '/shutdown', element: <Shutdown /> },
      { path: '/plan', element: <Plan /> },
      { path: '/capture', element: <Capture /> },
    ],
  },
  {
    path: '/legacy/*',
    element: (
      <Suspense fallback={<p className="p-6 text-ink-muted">Loading the old workspace…</p>}>
        <Legacy />
      </Suspense>
    ),
  },
];
