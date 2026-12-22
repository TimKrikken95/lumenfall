# Lumenfall: The Resonant Light (working title)

An original, multiplier-based casino game prototype. **Fictional credits only.** No real-money betting, deposits, or payments.

> The name "Lumenfall" is a working title. Other products already use it, so it must be replaced or cleared before release.

The player guides a living light orb, *the Lumen*, across light bridges between floating islands. At every checkpoint the player chooses a **Safe** (blue), **Balanced** (gold), or **Risky** (violet) bridge, or cashes out. The server decides every outcome.

## Status

| Increment | Status |
|---|---|
| Authoritative C# engine with an exact, configurable RTP model | ✅ |
| Exact RTP proof across all deterministic strategies + Monte Carlo simulator | ✅ |
| ASP.NET Core server with SignalR hub, idempotent actions, and fictional balance | ✅ |
| React/Vite frontend: playable prototype (SVG/CSS scene, 5 regions, desktop + mobile) | ✅ |
| Frontend tests: Vitest (state, controller, layout) + Playwright E2E (desktop + mobile) | ✅ |
| SQLite/EF Core persistence (survives restarts), abandoned-round policy (auto cash-out / void) | ✅ |
| Visual polish: particles, region title cards and parallax, impact/landing/cash-out effects, multiplier count-up, win tiers | ✅ |
| Sound design | ✅ |
| Provably fair outcomes (commit/reveal, client seed, in-browser verification) | ✅ |
| CI (GitHub Actions) and deployment to Azure App Service (free F1) | ✅ |
| Static demo on GitHub Pages (rules in the browser, no backend) | ✅ |

## Structure

```text
lumenfall/
├─ src/backend/
│  ├─ Lumenfall.Engine/       Pure domain: rules, RTP math, round state machine, RNG sources
│  ├─ Lumenfall.Simulation/   RTP simulator (console) + strategies
│  └─ Lumenfall.Server/       ASP.NET Core host, SignalR GameHub, GameService, SQLite persistence
├─ src/frontend/              React + TypeScript + Vite client (api/, game/, components/, e2e/)
├─ tests/
│  ├─ Lumenfall.Engine.Tests/ Engine, exact-RTP, and simulation tests (xUnit)
│  └─ Lumenfall.Server.Tests/ GameService, SQLite persistence and SignalR integration tests (xUnit)
└─ docs/                      architecture.md, mathematics.md, fairness.md, deployment.md, simulation/
```

## Commands

Requires the .NET 10 SDK. `nuget.config` pins the public nuget.org feed.

```powershell
dotnet build Lumenfall.slnx
dotnet test Lumenfall.slnx
dotnet run --project src/backend/Lumenfall.Server          # hub at /hubs/game, health at /health, data in ./lumenfall.db
dotnet run -c Release --project src/backend/Lumenfall.Simulation -- --rounds 1000000 [--seed 42] [--crypto | --fair] [--json report.json]
```

### Persistence

The server stores players, rounds, passages and processed actions in SQLite (`ConnectionStrings:Lumenfall`, default `Data Source=lumenfall.db`, relative to the working directory). Migrations are applied at startup. Set `Persistence:Provider=InMemory` for a volatile store. Game settings live under `Game` in `appsettings.json` (starting balance, `AbandonedRoundTimeout`, sweep interval).

```powershell
cd src/backend/Lumenfall.Server
dotnet ef migrations add <Name> --output-dir Persistence/Migrations   # after changing the model
```

### Frontend

Requires Node 22+. Run it from `src/frontend`. `.npmrc` pins the public npm registry. The Vite dev server proxies `/hubs` and `/health` to the backend on port 5150.

```powershell
npm install
npm run dev        # http://localhost:5173 (start the server first)
npm run build      # type-check + production build
npm run lint       # oxlint
npm test           # Vitest unit tests
npx playwright install chromium   # once
npm run e2e        # Playwright; starts the backend and Vite automatically
```

Controls: **1/2/3** choose Safe/Balanced/Risky, **Space/Enter** plays or cashes out, and **M** mutes the sound. Audio starts after your first click or key press.

## Documentation

- [docs/architecture.md](docs/architecture.md): layers, state machine, SignalR contract, and security model.
- [docs/mathematics.md](docs/mathematics.md): the RTP model, its proof, and the simulation results.
- [docs/fairness.md](docs/fairness.md): the provably fair algorithm, reference vectors, and how to verify a round.
- [docs/deployment.md](docs/deployment.md): CI, the static GitHub Pages demo, and hosting the full game for free on Azure App Service.
