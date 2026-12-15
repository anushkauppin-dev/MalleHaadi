import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { mapActions, mapStore } from '../../map/store'
import Panel, { PanelBody, useSection } from '../../workspace/Panel'
import Dashboard from './Dashboard'
import ReportFlow from './ReportFlow'

type Tab = 'report' | 'dashboard'

export default function ReportsPage() {
  useSection('reports', 'Reports')
  const [q] = useSearchParams()
  const [tab, setTab] = useState<Tab>(() => (q.get('tab') === 'dashboard' ? 'dashboard' : 'report'))
  const [hl, setHl] = useState<string | null>(() => q.get('report'))
  useEffect(() => { if (tab === 'dashboard') mapStore.set({ pins: [] }); mapActions.select(null) }, [tab])
  return (
    <Panel label="Reports" noDetails={tab === 'report'} peek={<p className="text-sm font-semibold">{tab === 'report' ? 'Report conditions' : 'Community reports'}</p>}>
      <PanelBody title={tab === 'report' ? 'Report conditions' : 'Community reports'} intro={tab === 'report' ? 'Say what you see on the ground. It can change which routes we recommend.' : 'What people on the ground are seeing.'} header={
        <div role="tablist" aria-label="Reports view" className="seg mt-3 !flex">
          <button type="button" role="tab" aria-selected={tab === 'report'} onClick={() => setTab('report')} className="flex-1 !py-1.5">New report</button>
          <button type="button" role="tab" aria-selected={tab === 'dashboard'} onClick={() => setTab('dashboard')} className="flex-1 !py-1.5">All reports</button>
        </div>}>
        {tab === 'report' ? <div className="p-4"><ReportFlow onViewDashboard={(id) => { setHl(id); setTab('dashboard') }} /></div> : <Dashboard key={hl ?? ''} highlightId={hl} />}
      </PanelBody>
    </Panel>
  )
}
