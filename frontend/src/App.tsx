import { lazy, Suspense } from 'react'
import { BrowserRouter, Route, Routes, Navigate } from 'react-router-dom'
import AppShell from './components/AppShell'


const LandingPage = lazy(() => import('./pages/LandingPage'))
const ExplorePage = lazy(() => import('./pages/ExplorePage'))
const NavigationPage = lazy(() => import('./features/navigation/NavigationPage'))
const SimulatorPage = lazy(() => import('./features/simulator/SimulatorPage'))
const ContributionsPage = lazy(() => import('./features/contributions/ContributionsPage'))
const UnderpassesPage = lazy(() => import('./features/underpasses/UnderpassesPage'))
const WeatherPage = lazy(() => import('./features/weather/WeatherPage'))
const FloodPage = lazy(() => import('./features/flood/FloodPage'))
const ReportsPage = lazy(() => import('./features/reports/ReportsPage'))

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Suspense fallback={<div className="h-full bg-brand-900" />}><LandingPage /></Suspense>} />
        <Route element={<AppShell />}>
          <Route path="explore" element={<ExplorePage />} />
          <Route path="navigate" element={<NavigationPage />} />
          <Route path="weather" element={<WeatherPage />} />
          <Route path="flood" element={<FloodPage />} />
          <Route path="underpasses" element={<UnderpassesPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="contributions" element={<ContributionsPage />} />
          <Route path="simulator" element={<SimulatorPage />} />
          <Route path="*" element={<Navigate to="/explore" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
