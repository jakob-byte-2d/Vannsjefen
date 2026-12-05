# Vannsjefen – spillplan

Sist oppdatert: 4. desember 2026

## 1. Konseptet

Vannsjefen er et byggespill i sanntid uten slutt. Spilleren følger én fiktiv by fra det første vannrøret legges i 1624 (norsk profil), og spillet varer så lenge spilleren vil. Maskinen foreslår reguleringsplaner og byggesøknader. Spilleren godkjenner eller avslår dem, og bygger vann og avløp på egen risiko. Det spilleren utvikler i utviklingstreet, bestemmer hva utbyggerne ber om. Regnet blir kraftigere jo lenger tiden går.

Spilleren leder «Vann- og avløpsetaten i [bynavn]».

Beregningene bygger på EPANET (vannforsyning) og SWMM (avløp og overvann).

## 2. Tid

- **Hastighet:** Spilleren styrer tempoet selv, som i Cities: Skylines: pause, 1×, 2× og 4×, pluss en ekstra rask hastighet for rolige perioder.
- **Bremsing:** Spillet kan bremse automatisk når noe skjer. Dette kan slås av og på i innstillingene.
- **Ingen slutt:** Tiden fortsetter forbi i dag.

## 3. Utviklingstre

Teknologiene henger sammen i et tre med fire grener. Det som ligger foran i grenen, må utvikles før spilleren kan gå videre. Noen teknologier krever også noe fra en annen gren.

- **Vann:** Trerør og vannposter (start) → Støpejern og hydranter (ca. 1860) → Høydebasseng (ca. 1880) → Pumpestasjon (ca. 1900) → Vannbehandling (ca. 1910) → Duktilt støpejern (ca. 1965) → Plastrør for vann og avløp (ca. 1970)
- **Avløp:** Rennesteiner (start) → Murt avløp og sluk (ca. 1850) → Betongrør og overløp (ca. 1900) → Renseanlegg (ca. 1910) → Separatsystem (ca. 1965)
- **Overvann og terreng:** Terrengarbeid for hånd (start) → Fordrøyningsmagasin (ca. 1975, krever betongrør) → Regnbed og blågrønne tiltak (ca. 2000)
- **Drift:** Maskinell graving (ca. 1920, gjør all graving billigere) → Fornyelse uten graving (ca. 1990, krever plastrør)

Årstallene er omtrentlige og ligger i landprofilen.

### Pris etter årstall

Hver node har et historisk årstall. Utvikles den før dette året, blir den dyrere jo tidligere spilleren er ute. Utvikles den etter, blir den billigere jo mer tid som har gått, ned mot en laveste pris.

Forslag til balansering:

| Tidspunkt | Pris |
|---|---|
| 30 år før historisk år | 4 × normalpris |
| Historisk år | Normalpris |
| 50 år etter historisk år | 0,3 × normalpris |

### Utbyggerne følger treet

Hver byggtype krever bestemte noder, og behovene vokser når spilleren kommer lenger:

- **Bare trerør og rennesteiner:** små hus, lite vann og ingen kjeller.
- **Støpejern og murt avløp:** bygårder med vannklosett og kjeller, som trenger mer vann og gir mer avløp.
- **Høydebasseng og pumper:** høyere bygg, og industri med stort vannforbruk.
- **Separatsystem:** nye felt planlegges med separate ledninger.

## 4. Slik vokser byen

1. **Reguleringsplan:** Godkjenning gir penger. Ved avslag kan planen komme tilbake i revidert form eller havne et annet sted.
2. **Infrastruktur:** Spilleren bygger selv, og ingen kontrollerer arbeidet. Infrastrukturen regnes som ferdig når ledningene når fram til alle tomtene.
3. **Veier:** Maskinen bygger veiene først når infrastrukturen er ferdig.
4. **Tomter og byggesøknader:** Hver søknad oppgir vannbehov, maks avløpsbelastning og om bygget skal ha kjeller. Spilleren kan godkjenne og få penger, godkjenne uten kjeller, eller avslå. Etter et avslag kan tomta få en ny søknad senere.

### Frister

- **Ubesvart sak:** Både planer og søknader har frist. Svarer spilleren ikke i tide, mister bystyret tillit, og tilliten faller videre for hver uke saken blir liggende. Saken godkjennes aldri automatisk.
- **Forsinket infrastruktur:** Er ikke infrastrukturen ferdig innen fristen, utsettes feltet, og spilleren betaler dagmulkt.

## 5. Økonomi

Det skal alltid være mulig å tjene penger.

- **Inntekter:**
  - penger for hver godkjent reguleringsplan og byggesøknad
  - løpende årsgebyr fra alle som er tilknyttet
  - gebyrnivå spilleren kan justere: høyere gebyr gir mer penger, men lavere tillit
  - lån med rente
- **Utgifter:** bygging, oppgradering, renovering, utvikling, drift, dagmulkt, erstatningskrav og renter.
- **Tillit:** Tilliten styrer hvor mange og hvor store planer spilleren får. Det finnes ingen game over, så spilleren kan alltid jobbe seg opp igjen.

## 6. Ledningsnett og anlegg

- **Tegning:** Spilleren tegner ledninger og velger materiale og dimensjon. Kummer kommer automatisk. Selvfallsledninger får automatisk minste overdekning og minste fall.
- **Anlegg:** Høydebasseng, pumpestasjon, renseanlegg og fordrøyningsmagasin bygges i den størrelsen spilleren velger.
- **Lengdeprofil:** Under planlegging kan dybde og fall justeres gratis ved å dra i kummer og strekk. Kapasitet og utnyttelsesgrad oppdateres mens spilleren drar (Manning). Etter at ledningen er bygget, koster en profilendring det samme som å grave opp og legge på nytt der profilet endres.
- **Oppgradering:** Alt kan oppgraderes. Ledninger kan få ny dimensjon eller nytt materiale. Anlegg kan få større volum, større kapasitet eller nyere teknologi. Prisen vises før spilleren bekrefter, og arbeidet tar litt byggetid.
- **Pris:**
  - Ledninger koster rørpris (etter materiale og dimensjon) pluss graving (etter dybde og grøftebredde) pluss kummer.
  - Anlegg prises etter størrelse.
  - For alt som bygges, øker prisen progressivt: jo større, desto dyrere blir hvert ekstra steg.
  - Alt har årlige driftskostnader.

## 7. Terrengredigering

### Verktøy

- **Senk og hev:** En pensel som dras over kartet. Spilleren velger radius og styrke, og kantene får myke overganger.
- **Planering:** Spilleren klikker for å hente en høyde og flater ut et område til den høyden.
- **Linje:** Spilleren tegner en grøft, flomvei, voll eller terskel og velger tverrsnitt: bredde, dybde eller høyde, og skråning. Grøfter og flomveier får sitt eget lengdeprofil med jevnt fall, som redigeres i samme panel som ledningene.
- **Forsenkning:** Spilleren tegner et område, velger bunnhøyde og ser volumet.

### Utkast før betaling

Endringen vises først som et utkast. Nye dreneringslinjer og lavbrekk vises oppå de gamle, sammen med gravd og fylt volum og pris. Spilleren bekrefter eller angrer.

### Regler

- Pris per kubikkmeter som flyttes.
- Det kan ikke graves under bygninger.
- Spilleren får varsel hvis overdekningen over en ledning blir mindre enn minstekravet.
- Kumlokkene følger terrenget. Senkes terrenget ved en kum, går den derfor over tidligere.

### Teknisk

- **Lagring:** Terrenget lagres som et høyderutenett, for eksempel med ruter på 2 × 2 m. Opprinnelig terreng og spillerens endringer ligger i hvert sitt lag. Det gjør det enkelt å angre, lagre og senere vise terrenget i 3D.
- **Ny beregning:** Etter en endring regnes strømningsretning og lavbrekk på nytt bare i det berørte nedbørfeltet, med standardmetoder for å fylle forsenkninger (Priority-Flood) og for å finne retning mot laveste nabocelle (D8). Beregningen kjøres i bakgrunnen.
- **Vannstand i lavbrekk:** Hvert lavbrekk får en kurve for volum mot vannstand, så flomberegningen bare trenger å slå opp vannstanden.
- **Visning:** Skyggerelieff med høydekurver. Dreneringslinjer vises i blått, og lavbrekk fargelegges etter dybde.

## 8. Levetid og renovering

Alt som bygges har levetid: ledninger, kummer, sluk, hydranter, høydebasseng, pumper, renseanlegg, magasiner og terrengtiltak.

### Svikt følger en kurve

Risikoen er lav mesteparten av levetiden, stiger kraftig rundt levetiden og stiger enda mer etterpå.

| Alder i forhold til levetid | Risiko for svikt |
|---|---|
| Halv levetid | Grunnrisiko (1×) |
| 90 % | 3× |
| 100 % | 10× |
| 120 % | 30× |

Ved svikt ryker ledninger, pumper stopper, renseanlegg slipper ut urenset vann, og basseng og magasiner lekker. Grøfter og forsenkninger gror igjen.

### Forslag til levetider

| Objekt | Levetid |
|---|---|
| Trerør | 40 år |
| Murt avløp | 120 år |
| Støpejern, duktilt støpejern og plastrør | 100 år |
| Betongrør og kummer | 80 år |
| Sluk, vannposter og hydranter | 50 år |
| Høydebasseng | 100 år |
| Pumpestasjon | 30 år |
| Vannbehandling og renseanlegg | 40 år |
| Fordrøyningsmagasin og overløp | 60 år |
| Regnbed, grøfter og forsenkninger | 30 år |

### Renovering skal være enkelt

- **Ett objekt:** Klikk på objektet og velg «Renover». Alderen settes til null, prisen vises som en andel av nyprisen, og arbeidet tar litt byggetid.
- **Aldersvisning:** Et eget kartlag farger alt etter hvor mye levetid som er igjen.
- **Mange objekter:** Marker et område eller bruk et filter, for eksempel «alt over 80 % av levetiden», og renover alt med ett klikk. Totalprisen vises først.
- **Sammen med oppgradering:** Renovering og oppgradering kan gjøres i samme operasjon.
- **Fornyelse uten graving:** Når den er utviklet, kan rør renoveres billigere uten graving. Røret får da 50 nye år.

Inspirasjon: RISE i Sverige har laget en gratis prototype, VA SIM, om forvaltning og fornyelse av kommunale VA-nett: https://www.ri.se/en/infrastructure/water/project/data-driven-asset-management-through-gamification-va-spel

## 9. Simulering

- **EPANET** går hele tiden med timessteg og forbruk som følger døgnrytmen.
- **SWMM** regner fullt under regn. I tørrvær regner den et tørrværsdøgn i bakgrunnen når byen har endret seg nok.
- **Flom på terrenget (forenklet):**
  - Avrenning fra flater som ikke er koblet til nettet, og vann som går over fra kummer, følger dreneringslinjene nedover og fyller lavbrekkene. Når et lavbrekk er fullt, renner vannet videre til det neste.
  - Et sluk på en dreneringslinje eller i et lavbrekk tar inn vann til nærmeste kum, så lenge ledningen har kapasitet.
  - Terrengendringer oppdaterer dreneringslinjer og lavbrekk med en gang (se punkt 7).
- **Skader:**
  - Bygg i lavbrekk får skade når vannet når over terskelen.
  - Bygg i en dreneringslinje med stor vannføring får skade.
  - Der mye vann renner over grøntområder, oppstår erosjon.
  - Kjellere kan få vann både fra tilbakeslag i ledningene og fra overvann.
- **Nye og endrede ledninger** settes i drift ved at modellen bygges på nytt. Vannstander og nivåer tas med over.

## 10. Tilfeldige hendelser

- **Regn:** Ekstreme regnskyll kan komme når som helst, og intensiteten øker jevnt med årstallet uten tak. Det regner mer om sommeren.
- **Brann:** Sannsynligheten øker med antall bygg. Er det for lite slokkevann, sprer brannen seg.
- **Svikt:** Følger levetidskurven i punkt 8.
- **Epidemier:** Oppstår når forurenset vann lekker inn ved lavt trykk, eller når inntaket er forurenset. Vannbehandling reduserer risikoen.

All tilfeldighet bygger på en fast startverdi (seed), så samme startverdi gir samme spill.

## 11. Målinger

Tre målere går hele tiden:

- **Vannforsyning:** nok vann, nok trykk og rent vann.
- **Tilbakeslag:** spillvann i kjellere.
- **Overvannsskader:** skader på bygg og terreng.

Skader blir til erstatningskrav og påvirker tilliten.

## 12. Kart, språk, land og grafikk

- **Kart:** En fiktiv by med elv, innsjø oppstrøms, en ås, en fjord og naturlige lavbrekk.
- **Språk:** Spillet lages på norsk først. Koden bruker bare tekstnøkler, så engelsk kan legges til senere.
- **Landprofil:** Hvert land får en egen fil med startår, historiske årstall, levetider, normtall, IVF-kurve, klimautvikling, priser og valuta.
- **Grafikk:** 2D sett ovenfra, med lengdeprofil. Alt lagres med x, y og z, så 3D kan komme senere.

## 13. Teknisk

Se [teknisk.md](teknisk.md).

## 14. Utviklingsplan

- **Steg 0 – tekniske tester (ferdig):** SWMM i WebAssembly med vannutveksling, EPANET, terrenganalyse og en stresstest med et stort nett.
- **Steg 1 – sandkasse (ferdig):**
  - terreng med lavbrekk og dreneringslinjer, og alle terrengverktøyene med utkast
  - tidskontroll
  - tegning av ledninger, lengdeprofil og oppgradering
  - sluk
  - en regnknapp
- **Steg 2 – byen (ferdig):**
  - planer og søknader med godkjenning og avslag, og penger ved godkjenning
  - frister og tillit
  - rekkefølgen infrastruktur, veier og tomter
  - dagmulkt
- **Steg 3 – økonomi, hendelser og målinger:** årsgebyr, gebyrnivå, lån, regn, brann, svikt og de tre målerne.
- **Steg 4 – utviklingstre og levetid:**
  - treet med pris etter årstall, og utbyggere som følger treet
  - levetid på alt, aldersvisning og renovering
  - de første nodene: trerør, rennesteiner, murt avløp, sluk og støpejern

  Dette er den første fullt spillbare versjonen.
- **Steg 5 – resten av treet:** høydebasseng, pumper, vannbehandling, betong, renseanlegg, separatsystem, plast, maskinell graving, fordrøyning, fornyelse uten graving og blågrønne tiltak. Alle anlegg bygges i valgfri størrelse og kan oppgraderes.
- **Senere:** engelsk, flere land, ekte terreng og 3D.

## 15. Navn

**Vannsjefen** (engelsk: *Water Chief*). Organisasjonen spilleren leder heter «Vann- og avløpsetaten i [bynavn]».

Sjekk Steam, App Store og ledige domener før navnet låses.
