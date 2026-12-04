# Eksempelmodeller og fasit

- `swmm-example1.inp`: SWMM Example 1 i metriske enheter med dynamisk bølge. Hentet fra testdataene i [OpenWaterAnalytics/Stormwater-Management-Model](https://github.com/OpenWaterAnalytics/Stormwater-Management-Model) (`tests/solver/data/test_ex1_metric_dynwave.inp`, MIT/offentlig eiendom).
- `epanet-net1.inp`: EPANET Net1. Hentet fra [OpenWaterAnalytics/EPANET](https://github.com/OpenWaterAnalytics/EPANET) (`example-networks/Net1.inp`, MIT).
- `swmm-example1.native.rpt`: rapport fra vanlig (ikke-WebAssembly) EPA SWMM 5.2.4 bygget med gcc, brukt som fasit.
- `epanet-net1.native.json`: trykk i alle noder for hvert hydraulisk tidssteg i Net1, beregnet med vanlig OWA EPANET 2.3.6 bygget med gcc. Brukt som fasit.
