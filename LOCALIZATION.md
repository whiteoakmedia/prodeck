# Languages

ProDeck is written in English. Spanish is optional: each device picks it in Settings, App & help, Appearance, or in More on a crew phone. `?lang=es` in the address also turns it on, which is how kiosk and tally links carry it.

## How it works

- Text a person sees goes through `src/lib/i18n.ts`: `tr("Close")`, ``tr`Found ${n} lights` `` or `trn(n, "{0} song", "{0} songs")`.
- `src/locales/es.json` maps the English text to the Spanish. A text with no entry shows in English, so a new feature never breaks.
- Same English word, two meanings: `tr("Next", "crono")` looks for `Next::crono` first.
- Saved or compared values stay in English and are translated only where they are shown.
- Dates and times use `locale()`.

`src/__tests__/locale.test.ts` fails when a text has no Spanish, when an entry is no longer used, or when the blanks don't match.

## Spanish rules

Latin American Spanish with Rioplatense voseo ("Elegí", "Tocá", "Podés"). Plain words, no dashes as punctuation, at most one exclamation mark. A label quoted in Help must match the label on screen.

| English | Spanish |
|---|---|
| Booth | Control |
| Service | Evento |
| Rundown | Crono |
| Now / Next (rundown) | En curso / Próximo |
| Next (slides) | Siguiente |
| Crew, team | Equipo |
| Crew member | Integrante |
| Role | Rol |
| Position | Posición |
| Page | Aviso, Enviar aviso |
| Kiosk | Pantalla pública |
| Confidence screen | Pantalla Retorno |
| Stage message | Mensaje a escenario |
| Stage feed | Señal de escenario |
| Checklist | Lista de tareas |
| Check in | Asistencia |
| Call time | Horario de llegada |
| Sound desk, console | Consola de sonido |
| Routing | Ruteo |
| Mute / Unmute | Mutear / Desmutear |
| Lower third | Zócalo |
| Auto-Follow | Seguimiento automático |
| Hold / Release (Automix) | Pausar / Reanudar automatización |
| Chart | Cifrado de acordes |
| Lighting: Run / Build / Setup | Operar / Crear / Configurar |
| Settings | Configuración |
| Dashboard | Panel de control, Panel |
| Tile | Widget |

Not translated: Props, Clear, Automix, Home, Tally, Setlist, Playlist, Multiview, Macro, Look, Loop, Patch List, Cut, Auto, Blackout, GO, brand and protocol names, and anything the church wrote itself.
