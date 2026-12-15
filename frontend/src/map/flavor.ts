import { LIGHT, type Flavor } from '@protomaps/basemaps'

/** MalleHaadi cartography: pale blue-grey ground, calm water, white streets, soft sand arterials. Overlays own the saturated colours. */
export const RR = {
  ground: '#edf3f4', water: '#b4d8e6', waterDeep: '#5b9bb5', park: '#d8e9dd', ink: '#0b3b47', inkSoft: '#4a6771', inkMute: '#7b929a',
  street: '#ffffff', streetCasing: '#cfdde1', arterial: '#fff3d9', arterialCasing: '#dcc792', highway: '#fbdf9f', highwayCasing: '#d1ae62',
  building: '#dfe8ea', buildingMapped: '#9fbcc6',
} as const

const road = (kind: 'other' | 'minor' | 'link' | 'major' | 'highway') =>
  ({ other: '#f7fafa', minor: RR.street, link: RR.arterial, major: RR.arterial, highway: RR.highway })[kind]

export const RAINROUTE_FLAVOR: Flavor = {
  ...LIGHT,
  background: RR.ground, earth: RR.ground,
  park_a: RR.park, park_b: RR.park, wood_a: '#d3e6d8', wood_b: '#d3e6d8', scrub_a: '#dcebe0', scrub_b: '#dcebe0', zoo: RR.park,
  hospital: '#f3e6e6', industrial: '#e6ecee', school: '#ebebf3', military: '#e4e9eb', pedestrian: '#f3f6f6', aerodrome: '#e2e9ec', runway: '#f4f7f8',
  sand: '#f1ecdd', beach: '#f1ecdd', glacier: '#f5f8f9', water: RR.water, pier: '#e3eaec', buildings: RR.building,
  tunnel_other: '#eff4f5', tunnel_minor: '#eff4f5', tunnel_link: '#f2efe4', tunnel_major: '#f2efe4', tunnel_highway: '#f0e6cb',
  tunnel_other_casing: RR.streetCasing, tunnel_minor_casing: RR.streetCasing, tunnel_link_casing: RR.arterialCasing, tunnel_major_casing: RR.arterialCasing, tunnel_highway_casing: RR.highwayCasing,
  other: road('other'), minor_service: '#f9fbfb', minor_a: '#f9fbfb', minor_b: RR.street, link: road('link'), major: road('major'), highway: road('highway'),
  minor_service_casing: RR.streetCasing, minor_casing: RR.streetCasing, link_casing: RR.arterialCasing,
  major_casing_early: RR.arterialCasing, major_casing_late: RR.arterialCasing, highway_casing_early: RR.highwayCasing, highway_casing_late: RR.highwayCasing,
  bridges_other: road('other'), bridges_minor: RR.street, bridges_link: road('link'), bridges_major: road('major'), bridges_highway: road('highway'),
  bridges_other_casing: RR.streetCasing, bridges_minor_casing: RR.streetCasing, bridges_link_casing: RR.arterialCasing, bridges_major_casing: RR.arterialCasing, bridges_highway_casing: RR.highwayCasing,
  railway: '#9fb0b7', boundaries: '#a9bcc3',
  roads_label_minor: '#6d848d', roads_label_minor_halo: '#ffffff', roads_label_major: '#7a6636', roads_label_major_halo: '#fffaf0',
  ocean_label: RR.waterDeep, subplace_label: RR.inkSoft, subplace_label_halo: '#f7fafb', city_label: RR.ink, city_label_halo: '#f7fafb',
  state_label: RR.inkMute, state_label_halo: '#f7fafb', country_label: RR.inkMute, address_label: '#93a6ad', address_label_halo: '#ffffff',
  regular: 'Noto Sans Regular', bold: 'Noto Sans Medium', italic: 'Noto Sans Italic',
  landcover: { barren: '#eef2ef', farmland: '#e9f1ec', forest: '#dcebe1', glacier: '#f5f8f9', grassland: '#e6f0ea', scrub: '#e4eee7', urban_area: RR.ground },
}
