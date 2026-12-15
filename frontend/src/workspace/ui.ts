import { createStore, useStore } from '../map/createStore'

export type Snap = 'peek' | 'half' | 'full'
interface UiState { snap: Snap; immersive: boolean; layersOpen: boolean; /** a full page is drawn over the map */ covered: boolean }
export const uiStore = createStore<UiState>({ snap: 'half', immersive: false, layersOpen: false, covered: false })
export const useUi = <R,>(sel: (s: UiState) => R) => useStore(uiStore, sel)
export const setSnap = (snap: Snap) => uiStore.set({ snap })
