# California Curve Approach Risk

Static site: which curves on California's rural two-lane state highways are most likely to see a vehicle leave its
lane, and from which direction of travel (police-reported run-off-road and centre-line crossover crashes, 2016–2025,
adjusted for traffic). A third page measures what a long straight or a downhill before a curve adds, on the same
curve from its two sides. Live at https://jksdbks123.github.io/ca-curve-approach-map/

**What this is, and what it is not.** An independent statistical analysis of public records, made by a private
individual. Not an official product: it was not prepared by or for any agency. A curve's place on the map or on a
list is a model estimate; it is not a finding that the curve is unsafe, defective, or improperly designed, signed or
maintained. No warranty. Not for engineering, enforcement, insurance or legal use. The full statement and the method
are on the site under "How it works".

## Data and credits

- Crashes: California Highway Patrol, [California Crash Reporting System (CCRS)](https://data.ca.gov/dataset/ccrs),
  data.ca.gov, public domain. Coded fields only; no personal fields were downloaded.
- Road centre-lines, postmiles and signed directions: California Department of Transportation (Caltrans),
  [State Highway Network Postmiles](https://data.ca.gov/dataset/state-highway-network-postmiles). Bridges: Caltrans,
  [State Highway Bridges](https://data.ca.gov/dataset/state-highway-bridges). Both are published on data.ca.gov under
  the [Creative Commons Attribution](https://opendefinition.org/licenses/cc-by/) licence. Changes made here: the lines
  were joined into routes, the curves and the straights before them were worked out from the lines, and only rural
  two-lane sections are shown; the bridges are used only to discard elevation readings taken on a bridge. Caltrans
  does not warrant the accuracy of these data and does not endorse this map. For the original data, go to Caltrans at
  the links above.
- Road type and traffic by year: U.S. Department of Transportation, Federal Highway Administration, Office of Highway
  Policy Information: Highway Performance Monitoring System (HPMS), California layers for the data years 2018, 2019,
  2020 and 2022 to 2025 (Washington, DC). Public domain. The data come without warranty, and neither FHWA nor the
  U.S. Government is liable for their use.
- Elevation: U.S. Geological Survey, 3D Elevation Program.
- Basemaps: OpenFreeMap, © OpenStreetMap contributors; imagery USGS The National Map (USDA NAIP).

## Licence

Built files only. The text and figures are under
[Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/); credit: Zhihui Chen, "Curve
Approach Risk", 2026. The data files in `data/` are worked out from the sources above and carry their credits.
